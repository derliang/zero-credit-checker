#!/usr/bin/env python3
"""本機 CI 通用 runner（範圍化 pre-push、結果快取、機器鎖、合併前全套關卡）。

規則來源：共同記憶/WORKFLOW.md〈本機 CI：範圍化測試〉。各 repo 把本檔複製成 .ci/ci-runner.py，
再放一份 .ci/scopes.json（宣告式設定，範例見同資料夾 scopes.example.json）；.githooks/pre-push 只轉呼叫本檔。

用法：
  ci-runner.py pre-push   由 git 的 pre-push hook 呼叫（stdin 是 git 給的 ref 清單）
  ci-runner.py gate       合併前／定時的全套關卡：跑 scopes.json 的 gate（沒有就用 full），並記錄通過時間
  ci-runner.py plan       只印會跑什麼（可用 PRE_PUSH_FILES 指定變更檔，換行分隔）

環境變數：PRE_PUSH_FULL=1 強制全套；PRE_PUSH_DRYRUN=1 只印計畫不執行；PRE_PUSH_FILES 指定變更檔。
不提供任何跳過旗標。不確定、動到共用檔、比對不出基準，一律退回全套。範圍化只是少跑，不是少擋。

級別：none 無變更；doc／其他 tiers 的 run 為空＝不跑測試；scoped＝只跑對應測試；full＝全套快速測試。
快取：同一個檔案樹、同一組要跑的指令、同一份設定測過全綠，就直接略過（只存在 .git 底下，不進版控）。
鎖：每個 repo 一把（.git/ci-lock），後來的 push 等前面的跑完；等待逾時 30 分鐘。沒有 info 的空鎖（超過 10 秒）
或超過 60 分鐘的鎖視為殘留；離開時只刪自己的鎖。
"""
import contextlib
import fnmatch
import hashlib
import json
import os
import re
import shlex
import stat
import subprocess
import sys
import time

VERSION = 1
ZERO = '0' * 40
# CI 自己的檔案（hook 與 .ci/）只做自我檢查，不重跑整套產品測試；完整測試留給合併前關卡
INFRA = ['.githooks/*', 'hooks/*', '.husky/*', '.ci/*']
SELFCHECK = '@selfcheck'
DEFAULT_SHARED = ['package.json', 'package-lock.json',
                  'requirements*.txt', 'pyproject.toml', 'pytest.ini', 'conftest.py', '*/conftest.py',
                  'jest.config.*', '.github/*']
LOCK_WAIT = 30 * 60
LOCK_STALE = 60 * 60


def clean_env():
    """LL-013：hook 帶入的 GIT_* 會讓測試裡的 git 指令操作到真正的 repo。"""
    return {k: v for k, v in os.environ.items() if not k.startswith('GIT_')}


def git(*args, check=True):
    r = subprocess.run(['git', '-c', 'core.quotepath=false'] + list(args), capture_output=True, env=clean_env())
    if check and r.returncode:
        raise RuntimeError('git %s 失敗' % ' '.join(args))
    return r.stdout.decode('utf-8', 'replace').strip() if r.returncode == 0 else None


def toplevel():
    return os.path.realpath(git('rev-parse', '--show-toplevel'))


def common_dir():
    p = git('rev-parse', '--git-common-dir')
    return os.path.realpath(p if os.path.isabs(p) else os.path.join(toplevel(), p))


def load_config(root):
    path = os.path.join(root, '.ci', 'scopes.json')
    with open(path, 'r', encoding='utf-8-sig') as f:
        raw = f.read()
    cfg = json.loads(raw)
    cfg['_hash'] = hashlib.sha256(raw.encode('utf-8')).hexdigest()
    if not cfg.get('full'):
        raise ValueError('.ci/scopes.json 必須有 full（全套快速測試指令）')
    return cfg


def matches(path, patterns):
    return any(fnmatch.fnmatch(path, p) for p in patterns)


def changed_files(stdin_text):
    """依 git 給的 ref 清單算出這次 push 的變更檔；比對不出來回傳 None（呼叫端退回全套）。"""
    if 'PRE_PUSH_FILES' in os.environ:
        return [x for x in os.environ['PRE_PUSH_FILES'].splitlines() if x.strip()]
    files = set()
    for line in stdin_text.splitlines():
        parts = line.split()
        if len(parts) < 4:
            continue
        _lref, lsha, _rref, rsha = parts[:4]
        if lsha == ZERO:
            continue
        if rsha == ZERO:
            base = None
            for b in ('origin/main', 'origin/master'):
                base = git('merge-base', b, lsha, check=False)
                if base:
                    break
        else:
            base = rsha
        out = git('diff', '--name-only', base, lsha, check=False) if base else None
        if out is None:
            return None
        files.update(x for x in out.splitlines() if x)
    return sorted(files)


def stem(name):
    """測試與原始檔對應用的主檔名：去掉 test_ 前綴、_test 後綴，取第一個點之前。"""
    base = os.path.basename(name).split('.')[0]
    if base.startswith('test_'):
        base = base[5:]
    if base.endswith('_test'):
        base = base[:-5]
    return base


JS_EXT = ('.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx')
JS_IMPORT = re.compile(r"""(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\(\s*)['"](\.{1,2}/[^'"]+)['"]""")
PY_IMPORT = re.compile(r'^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))', re.M)


def import_graph(tracked, read):
    """檔案 → 它直接匯入的追蹤檔集合（JS／TS 的相對匯入，與 python 的專案內模組匯入）。讀不到的檔當作沒有相依。"""
    tset = set(tracked)
    graph = {}
    for f in tracked:
        ext = os.path.splitext(f)[1]
        if ext not in JS_EXT and ext != '.py':
            continue
        text = read(f) or ''
        deps = set()
        d = os.path.dirname(f)
        if ext == '.py':
            for m in PY_IMPORT.finditer(text):
                mod = (m.group(1) or m.group(2)).replace('.', '/')
                for base in ('', d):
                    for cand in (mod + '.py', mod + '/__init__.py'):
                        p = os.path.normpath(os.path.join(base, cand)).replace('\\', '/')
                        if p in tset and p != f:
                            deps.add(p)
        else:
            for m in JS_IMPORT.finditer(text):
                spec = os.path.normpath(os.path.join(d, m.group(1))).replace('\\', '/')
                for cand in [spec] + [spec + e for e in JS_EXT] + [spec + '/index' + e for e in JS_EXT]:
                    if cand in tset and cand != f:
                        deps.add(cand)
                        break
        graph[f] = deps
    return graph


def impacted_tests(tracked, read, test_glob):
    """檔案 → 會（直接或間接）匯入它的測試檔集合。"""
    graph = import_graph(tracked, read)
    out = {}
    for t in tracked:
        if not fnmatch.fnmatch(t, test_glob):
            continue
        seen, stack = {t}, [t]
        while stack:
            for dep in graph.get(stack.pop(), ()):
                if dep not in seen:
                    seen.add(dep)
                    stack.append(dep)
        for f in seen:
            out.setdefault(f, set()).add(t)
    return out


def plan(files, cfg, tracked, read=None):
    """回傳 (mode, runs, why)：runs 是要跑的 [(名稱, 指令)]。read(path) 讀檔案內容，auto.mode=imports 時用。"""
    if os.environ.get('PRE_PUSH_FULL') == '1':
        return 'full', [], '被要求全套（PRE_PUSH_FULL=1）'
    if files is None:
        return 'full', [], '比對不出變更檔，保守退回全套'
    if not files:
        return 'none', [], '沒有變更檔'
    shared = DEFAULT_SHARED + cfg.get('shared', [])
    tiers = cfg.get('tiers', [])
    auto = cfg.get('auto') or {}
    runs = {}
    auto_tests = []
    impact = None
    if auto.get('mode') == 'imports' and auto.get('test_glob') and read:
        impact = impacted_tests(tracked, read, auto['test_glob'])
    for f in files:
        if matches(f, shared):
            return 'full', [], '動到共用檔：%s' % f
        if matches(f, INFRA):
            runs.setdefault(SELFCHECK, '本機 CI 設定自我檢查')
            continue
        placed = False
        for t in tiers:
            if matches(f, t.get('match', [])):
                for i, cmd in enumerate(t.get('run', [])):
                    runs.setdefault(cmd, '%s' % t.get('name', 'tier'))
                placed = True
                break
        if placed:
            continue
        if auto.get('test_glob') and auto.get('cmd'):
            if fnmatch.fnmatch(f, auto['test_glob']):
                if f not in auto_tests:
                    auto_tests.append(f)
                continue
            if impact is not None:
                cands = sorted(impact.get(f, ()))  # 匯入圖：哪些測試（含間接）會用到這個檔
            else:
                cands = [t for t in tracked if fnmatch.fnmatch(t, auto['test_glob']) and stem(t) == stem(f)]
            if cands:
                for t in cands:
                    if t not in auto_tests:
                        auto_tests.append(t)
                continue
        return 'full', [], '不在範圍表內，視為共用檔：%s' % f
    if auto_tests:
        cmd = auto['cmd'].replace('{tests}', ' '.join(shlex.quote(t) for t in sorted(auto_tests)))
        runs.setdefault(cmd, 'auto（%d 個測試檔）' % len(auto_tests))
    return 'scoped', sorted(runs.items()), '範圍化'


class Lock:
    def __init__(self, path):
        self.path = path
        self.token = None

    def __enter__(self):
        start = time.time()
        warned = False
        while True:
            try:
                os.mkdir(self.path)
                with open(os.path.join(self.path, 'info'), 'w', encoding='utf-8') as f:
                    self.token = 'pid=%d time=%d\n' % (os.getpid(), time.time())
                    f.write(self.token)
                return self
            except FileExistsError:
                pass
            # 逾時檢查一定要在每一輪都跑：清不掉殘留鎖時不能無聲空轉（2026-12-20 Windows 上 rmdir 被拒，
            # 舊版在「空鎖目錄」分支 continue 跳過逾時與睡眠，push 卡了 79 分鐘沒有任何輸出）
            if time.time() - start > LOCK_WAIT:
                raise TimeoutError('等鎖超過 30 分鐘，鎖在 %s；確認沒有別的測試在跑再刪掉它' % self.path)
            try:
                age = time.time() - os.path.getmtime(self.path)
            except OSError:
                time.sleep(0.2)
                continue  # 鎖剛好被放掉，馬上重試
            has_info = os.path.exists(os.path.join(self.path, 'info'))
            if age > LOCK_STALE or (age > 10 and not has_info):
                # 殘留的鎖（超過 60 分鐘），或 Windows 上前一次 rmdir 被暫時拒絕留下的沒有 info 的空鎖目錄
                if self.release(drop_info=has_info):
                    continue
                if not warned:
                    print('[ci] 殘留的鎖清不掉（%s），繼續等；逾時會停下並告訴你路徑' % self.path, flush=True)
                    warned = True
                time.sleep(1)
                continue
            if not warned:
                try:
                    info = open(os.path.join(self.path, 'info'), encoding='utf-8').read().strip()
                except OSError:
                    info = '未知'
                print('[ci] 別的測試正在跑（%s），排隊等待…' % info, flush=True)
                warned = True
            time.sleep(3)

    def release(self, drop_info=True):
        """移除鎖目錄；回傳是否已不存在。Windows 上 rmdir 可能被暫時拒絕（防毒／索引器握著目錄），重試約 5 秒。
        drop_info=False 用在清「沒有 info 的空鎖」：判定後別人剛好拿到鎖、寫了 info，目錄非空就刪不掉。"""
        if drop_info:
            try:
                os.remove(os.path.join(self.path, 'info'))
            except OSError:
                pass
        for _ in range(20):
            try:
                os.rmdir(self.path)
                return True
            except FileNotFoundError:
                return True
            except OSError:
                # 2026-12-20 實測：鎖目錄帶「唯讀」屬性時 Windows 的 os.rmdir 一律 PermissionError，
                # 清不掉就永遠卡住。先拿掉唯讀再重試；其餘情況（防毒／索引器握著）等一下再試
                try:
                    os.chmod(self.path, stat.S_IWRITE | stat.S_IREAD | stat.S_IEXEC)
                except OSError:
                    pass
                time.sleep(0.25)
        return not os.path.exists(self.path)

    def __exit__(self, *a):
        try:
            with open(os.path.join(self.path, 'info'), encoding='utf-8') as f:
                owner = f.read()
        except OSError:
            owner = self.token
        if owner == self.token:  # 跑超過 60 分鐘時鎖可能已被當殘留清掉、換人持有，不可刪別人的
            self.release()


def cache_dir(cd):
    d = os.path.join(cd, 'ci-cache')
    os.makedirs(d, exist_ok=True)
    return d


def prune_cache(d):
    try:
        items = sorted((os.path.getmtime(os.path.join(d, x)), x) for x in os.listdir(d))
        for _t, x in items[:-200]:
            os.remove(os.path.join(d, x))
    except OSError:
        pass


def selfcheck(root):
    """改到 hook 或 .ci/ 時的快速檢查（幾秒）：runner 能編譯、設定能載入且分級合法、hook 有呼叫 runner。
    回傳 0＝通過。不跑產品測試；設定寫錯導致漏跑的風險，由合併前關卡（gate）補。"""
    import py_compile
    bad = []
    try:
        py_compile.compile(os.path.join(root, '.ci', 'ci-runner.py'), doraise=True)
    except (py_compile.PyCompileError, OSError) as e:
        bad.append('ci-runner.py 無法編譯：%s' % e)
    cfg = None
    try:
        cfg = load_config(root)
    except (ValueError, OSError) as e:
        bad.append('.ci/scopes.json 無法載入：%s' % e)
    if cfg:
        for t in cfg.get('tiers', []):
            if not isinstance(t.get('match'), list) or not isinstance(t.get('run'), list):
                bad.append('tier「%s」的 match／run 必須是清單' % t.get('name', '?'))
        if not (cfg.get('gate') or cfg.get('full')):
            bad.append('缺少 gate／full')
        try:
            plan(['__selfcheck__.txt'], cfg, [], None)
        except Exception as e:  # 試跑計畫，任何例外都算設定有問題
            bad.append('plan 試跑失敗：%s' % e)
    hook_ok = False
    for d in ('.githooks', 'hooks', '.husky'):
        hp = os.path.join(root, d, 'pre-push')
        if os.path.isfile(hp):
            with open(hp, encoding='utf-8', errors='replace') as fh:
                hook_ok = hook_ok or ('ci-runner.py' in fh.read())
    if not hook_ok:
        bad.append('pre-push hook 沒有呼叫 .ci/ci-runner.py')
    for b in bad:
        print('[ci] 自我檢查失敗：%s' % b, file=sys.stderr)
    if not bad:
        print('[ci] 自我檢查通過（runner 編譯、設定載入、分級、hook 呼叫）')
    return 1 if bad else 0


def run_cmds(cmds, root, shell=None):
    """shell=sh 時用 sh -c（Windows 的 git-bash 也有；指令可寫 POSIX 語法），否則用系統預設 shell。"""
    for cmd in cmds:
        print('[ci] $ %s' % cmd, flush=True)
        if cmd == SELFCHECK:
            if selfcheck(root):
                return cmd
            continue
        argv = ['sh', '-c', cmd] if shell == 'sh' else cmd
        if subprocess.run(argv, shell=(shell != 'sh'), cwd=root, env=clean_env()).returncode:
            return cmd
    return None


def cmd_pre_push():
    root = toplevel()
    cfg = load_config(root)
    stdin_text = '' if 'PRE_PUSH_FILES' in os.environ else sys.stdin.read()
    files = changed_files(stdin_text)
    tracked = (git('ls-files') or '').splitlines()
    def read(p):
        try:
            with open(os.path.join(root, p), encoding='utf-8', errors='replace') as fh:
                return fh.read()
        except OSError:
            return ''
    mode, runs, why = plan(files, cfg, tracked, read)
    full = cfg['full'] if isinstance(cfg['full'], list) else [cfg['full']]
    cmds = full if mode == 'full' else [c for c, _n in runs]
    names = [n for _c, n in runs]
    if os.environ.get('PRE_PUSH_DRYRUN') == '1' or (len(sys.argv) > 1 and sys.argv[1] == 'plan'):
        print('[ci] DRYRUN mode=%s why=%s' % (mode, why))
        for c in cmds:
            print('[ci]   跑：%s' % c)
        return 0
    if mode == 'none' or not cmds:
        print('[ci] %s：不跑測試（%s）' % (mode, why))
        return 0
    # 快取：同檔案樹、同指令、同設定、同 runner 版本測過全綠就略過
    lsha = None
    for line in stdin_text.splitlines():
        p = line.split()
        if len(p) >= 4 and p[1] != ZERO:
            lsha = p[1]
    tree = (git('rev-parse', '%s^{tree}' % lsha, check=False) if lsha else None) or git('rev-parse', 'HEAD^{tree}', check=False)
    cd = common_dir()
    key = hashlib.sha256(json.dumps([VERSION, tree, cmds, cfg['_hash']], ensure_ascii=False).encode('utf-8')).hexdigest()[:40]
    cdir = cache_dir(cd)
    if tree and os.path.isfile(os.path.join(cdir, key)):
        print('[ci] 命中快取：這個檔案樹與指令已測過全綠，略過（%s）' % why)
        return 0
    start = time.time()
    # 只有真的要跑產品測試才排隊；自我檢查（幾秒）不必等別人的整套測試跑完
    heavy = [c for c in cmds if c != SELFCHECK]
    with (Lock(os.path.join(cd, 'ci-lock')) if heavy else contextlib.nullcontext()):
        bad = run_cmds(cmds, root, cfg.get('shell'))
    secs = int(time.time() - start)
    if bad:
        print('[ci] %s 沒過，push 已擋下。讀輸出、分類處理，不要繞過（WORKFLOW.md〈測試／本機 CI 紅燈處理〉）。' % bad, file=sys.stderr)
        return 1
    if tree:
        open(os.path.join(cdir, key), 'w').write(time.strftime('%Y-%m-%d %H:%M:%S\n'))
        prune_cache(cdir)
    label = '全套快速測試' if mode == 'full' else '範圍化：%s' % '、'.join(sorted(set(names)))
    print('[ci] 通過｜%s｜跑 %d 項指令｜%d 秒（提醒：全套與 E2E 在合併前跑 ci-runner.py gate，範圍化不等於全綠）' % (label, len(cmds), secs))
    return 0


def cmd_gate():
    root = toplevel()
    cfg = load_config(root)
    cmd = cfg.get('gate') or cfg['full']
    cmds = cmd if isinstance(cmd, list) else [cmd]
    start = time.time()
    with Lock(os.path.join(common_dir(), 'ci-lock')):
        bad = run_cmds(cmds, root, cfg.get('shell'))
    if bad:
        print('[ci] 關卡沒過：%s' % bad, file=sys.stderr)
        return 1
    rec = {'time': time.strftime('%Y-%m-%dT%H:%M:%S'), 'head': git('rev-parse', 'HEAD', check=False),
           'tree': git('rev-parse', 'HEAD^{tree}', check=False), 'seconds': int(time.time() - start)}
    with open(os.path.join(common_dir(), 'ci-last-full.json'), 'w', encoding='utf-8') as f:
        json.dump(rec, f)
    print('[ci] 全套關卡通過｜%d 秒｜已記錄（ci-audit 會檢查多久沒跑）' % rec['seconds'])
    return 0


def main():
    sub = sys.argv[1] if len(sys.argv) > 1 else 'pre-push'
    try:
        if sub == 'gate':
            return cmd_gate()
        if sub == 'selfcheck':
            return selfcheck(toplevel())
        if sub in ('pre-push', 'plan'):
            return cmd_pre_push()
        print('用法：ci-runner.py pre-push|gate|plan|selfcheck', file=sys.stderr)
        return 2
    except (ValueError, OSError, RuntimeError, TimeoutError) as e:
        # 設定壞掉或環境錯誤：寧可擋下也不靜默放行（不提供跳過旗標）
        print('[ci] 無法執行：%s' % e, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
