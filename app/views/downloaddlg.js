// 自訂下載視窗（清單第 22 項，設計稿「下載報表」2026-12-28 核准）。
// 五區：報表（可複選，含格式）、學生、科目、條項（逐份收合，#260）、檔案怎麼分；底下先說清楚會產生幾份再下載。
// 每個勾選清單都有一顆「全選」（全部勾了變「全不選」，全站原則 2026-12-28）；
// 學生區改用兩排可複選的快速鈕（範圍、狀態）和「全部清除」，開啟時不預選（#502）。
// 只畫畫面：名單與規劃由 main.js 用 app/download.js 算好傳進來。
import { fileLabel, fmtClass } from '../filebtn.js';
import { html, raw } from '../ui.js';
import { pickAll, pickToggle } from '../pickall.js';
import { REPORT_KINDS, FORMATS, SPLITS, LEVELS, VERSIONS, EXTRAS, byClassOf } from '../download.js';
import { ITEMS, itemKeys } from '../../src/report/items.js';

const PILL = { reached: ['danger', '✕ 已達'], near: ['warn', '! 預警'], remind: ['info', '提醒'], pending: ['warn', '! 待驗算'] };

/** 各種資料固定印出、不能取消的部分（條項區每一份底下寫明） */
const FIXED = {
  slip: '抬頭（班級、座號、姓名、導師、日期）、參考試算標示；科目、日期欄',
  evidence: '抬頭、參考試算標示、產生時間與資料指紋；週次欄。其他附表跟著所屬段落整段勾選',
  summary: '抬頭、參考試算標示；科目欄；「尚未能判定」清單',
  class: '抬頭；座號、姓名、科目欄；「尚未能判定」清單；「本表含全班資料，不可提供給家長」',
  school: '抬頭、個資警語、參考試算標示、資料狀態提醒框；班級、座號、姓名、科目欄',
  todo: '抬頭；事項欄。沒有 Word 版（Excel、PDF）',
};

/** 一份資料的條項：收合時看得到少了幾項。locked＝這次不能勾的（項目代碼 → 原因） */
function itemBox(kind, label, omit, open, locked) {
  const off = new Set(omit ?? []);
  const keys = itemKeys(kind).filter((k) => !locked[k]);
  const cut = keys.filter((k) => off.has(k)).length;
  const it = ITEMS[kind];
  const chip = (key, text) => html`<label class="dl-chk${locked[key] ? ' off' : ''}" ${locked[key] ? html`title="${locked[key]}"` : ''}><input type="checkbox" data-action="dl-item" data-kind="${kind}" data-key="${key}" ${locked[key] ? 'disabled' : off.has(key) ? '' : 'checked'}> ${text}</label>`;
  const group = (name, chips) => html`<div role="group" aria-label="${label}${name}"><div class="small muted">${name}</div><div class="dl-line">${chips}</div></div>`;
  return html`<details class="dl-items" ${open ? 'open' : ''}><summary data-action="dl-itembox" data-kind="${kind}"><b>${label}</b><span class="dl-sp"></span><span class="pill${cut ? ' warn' : ''}">${cut ? `少了 ${cut} 項` : `全部 ${keys.length} 項`}</span></summary>
    <div class="dl-items-body">
      ${it.sections.length ? group('段落', it.sections.map((x) => chip(x.key, x.label))) : ''}
      ${it.tables.map((t) => group(it.sections.length ? `${t.label}欄位` : t.label, t.items.map((c) => chip(`${t.key}.${c.key}`, c.label))))}
      <div class="dl-line">${pickToggle('dl-items', keys.length - cut, keys.length, { unit: '項', what: `${label}的條項`, data: { kind } })}</div>
      ${Object.values(locked).map((why) => html`<p class="small muted">${why}</p>`)}
      <p class="small muted">固定：${FIXED[kind]}</p>
    </div></details>`;
}

/** 搜尋：姓名、學號或座號（座號可寫「3」或「3 號」） */
export function matchStudent(st, q) {
  const s = String(q ?? '').trim();
  if (!s) return true;
  const seat = s.replace(/\s*號$/, '');
  return (st.student.name ?? '').includes(s) || String(st.student.studentNo ?? '').includes(s)
    || (/^\d+$/.test(seat) && String(st.student.seat ?? '') === String(Number(seat)));
}

/** 這一班要列出的學生（其餘收在「顯示其他」）。回傳 { shown, hidden } */
// 照設計稿：超標的學生排前面，依嚴重程度（已達 → 預警 → 提醒 → 待驗算），同級依座號；其他學生依座號
const LEVEL_ORDER = { reached: 0, near: 1, remind: 2, pending: 3 };
const rowRank = (s) => (s.over.length || s.level === 'pending' ? LEVEL_ORDER[s.level] ?? 4 : 5);
const bySeverity = (list) => list.map((s, i) => [s, i]).sort((a, b) => rowRank(a[0]) - rowRank(b[0]) || a[1] - b[1]).map(([s]) => s);

export function shownStudents(g, dl, sel) {
  const r = pickStudents(g, dl, sel);
  return { ...r, shown: bySeverity(r.shown) };
}

function pickStudents(g, dl, sel) {
  if (dl.q?.trim()) return { shown: g.students.filter((s) => matchStudent(s.st, dl.q)), hidden: 0, search: true };
  // 從學生頁打開：只列勾選的人，其他學生收合，要加人再展開
  if (dl.scope === 'student' && !dl.others) {
    const shown = g.students.filter((s) => sel.has(s.key));
    return { shown, hidden: g.students.length - shown.length, collapsedAll: true };
  }
  if ((dl.open ?? []).includes(g.cls.id)) return { shown: g.students, hidden: 0, opened: g.students.some((s) => !s.over.length && !sel.has(s.key)) };
  const shown = g.students.filter((s) => s.over.length || sel.has(s.key));
  return { shown, hidden: g.students.length - shown.length };
}

/** 科目要列哪些：學生頁先列這位學生超標的科目，其餘收在「＋ 其他 N 科」 */
export function shownSubjects(stats, dl, roster, sel) {
  if (dl.scope !== 'student' || dl.moreSubj) return { shown: stats, hidden: 0 };
  const mine = new Set(roster.flatMap((g) => g.students.filter((s) => sel.has(s.key)).flatMap((s) => s.over)));
  const picked = new Set(dl.prefs.subjects);
  const first = [...stats.filter((x) => mine.has(x.subject)), ...stats.filter((x) => !mine.has(x.subject) && picked.has(x.subject))];
  return { shown: first, hidden: stats.length - first.length };
}

/** 下載鈕寫明會拿到什麼：一個檔寫它的格式，多個檔是 zip，PDF 走列印 */
function goKind(files) {
  const saved = files.filter((f) => f.format !== 'pdf');
  if (!saved.length) return files.length ? 'pdf' : 'files';
  return saved.length === 1 ? saved[0].format : 'zip';
}

const groupText = (g, sel) => {
  const picked = g.students.filter((s) => sel.has(s.key)).length;
  return picked ? `（已選 ${picked}／${g.students.length}）` : `（${g.students.filter((s) => s.over.length).length} 位達提醒・${g.students.length} 人）`;
};

const QUICK = {
  range: ['範圍', [['all', '全部'], ['1', '高一'], ['2', '高二'], ['3', '高三']]],
  status: ['狀態', [['reached', '達 0 分'], ['near', '預警'], ['remind', '提醒']]],
};

function quickRows(dl, roster) {
  const grades = new Set(roster.map((g) => String(g.grade)));
  return Object.entries(QUICK).map(([row, [label, list]]) => html`<div class="dl-line" role="group" aria-label="快速選學生：${label}"><span class="small muted dl-key">${label}</span>${list.filter(([k]) => row !== 'range' || k === 'all' || grades.has(k)).map(([k, text]) => {
    const on = (dl.quick?.[row] ?? []).includes(k);
    return html`<button type="button" class="btn sm${on ? ' on' : ''}" data-action="dl-quick" data-row="${row}" data-key="${k}" aria-pressed="${on ? 'true' : 'false'}">${text}</button>`;
  })}</div>`);
}

/**
 * @param {object} dl app.ui.dl
 * @param {{ roster, stats, plan, prefs, summary, title, trial, signOff, staleNote }} m signOff＝設定頁有沒有開全校總表的簽核欄；
 *   staleNote＝有舊版規則讀的資料時的提示（#310），這時只能下載待處理清單
 */
export function downloadDialog(dl, m) {
  if (!dl || !m) return '';
  const { prefs } = dl;
  const sel = new Set(dl.selected);
  const pick = prefs.subjectMode === 'pick';
  const subj = shownSubjects(m.stats, dl, m.roster, sel);
  const on = (list, k) => (list.includes(k) ? 'checked' : '');
  const shownKinds = REPORT_KINDS.filter(([k]) => (m.prefs ?? prefs).reports.includes(k));
  const openItems = new Set(dl.openItems ?? (shownKinds.length ? [shownKinds[0][0]] : []));
  const lockedOf = (k) => (k === 'school' && !m.signOff ? { sign: '簽核欄要先在設定頁開啟「全校總表印簽核欄」' } : {});
  const radio = (name, value, text, checked) => html`<label class="dl-chk"><input type="radio" name="${name}" data-action="${name}" value="${value}" ${checked ? 'checked' : ''}> ${text}</label>`;
  const student = (s) => {
    const p = PILL[s.level];
    return html`<label class="dl-row"><input type="checkbox" data-action="dl-st" data-key="${s.key}" ${sel.has(s.key) ? 'checked' : ''}><span>${s.st.student.seat ?? ''} 號 ${s.st.student.name ?? ''}</span><span class="dl-sp"></span><span class="small muted">${s.over.join('、')}</span>${p ? html`<span class="pill ${p[0]}">${p[1]}</span>` : ''}</label>`;
  };
  const groups = m.roster.map((g, i) => {
    const v = shownStudents(g, dl, sel);
    if (v.search && !v.shown.length) return '';
    const all = g.students.length && g.students.every((s) => sel.has(s.key));
    const some = !all && g.students.some((s) => sel.has(s.key));
    return html`<div class="dl-grp"><label class="dl-grp-lab"><input type="checkbox" data-action="dl-cls" data-cls="${g.cls.id}" ${all ? 'checked' : ''} ${some ? raw('class="dl-mixed"') : ''} aria-label="${g.cls.name}全選">${g.cls.name}</label><span class="small">${groupText(g, sel)}</span>
        ${i === 0 && !v.collapsedAll ? html`<span class="dl-sp"></span><span class="small muted dl-hint">勾班名＝本班全選</span>` : ''}</div>
      ${v.shown.map(student)}
      ${v.collapsedAll && v.hidden ? html`<button type="button" class="link dl-more" data-action="dl-others">其他學生收合，要加人再展開</button>`
        : v.hidden ? html`<button type="button" class="link dl-more" data-action="dl-open" data-cls="${g.cls.id}">＋ 顯示其他 ${v.hidden} 位未達提醒的學生</button>`
          : v.opened ? html`<button type="button" class="link dl-more" data-action="dl-open" data-cls="${g.cls.id}">－ 收起未達提醒的學生</button>` : ''}`;
  });
  const noMatch = dl.q?.trim() && !m.roster.some((g) => g.students.some((s) => matchStudent(s.st, dl.q)));
  const brief = prefs.version !== 'full';
  const hasEvi = shownKinds.some(([k]) => k === 'evidence');
  const check = (action, key, text, checked) => html`<label class="dl-chk"><input type="checkbox" data-action="${action}" data-key="${key}" ${checked ? 'checked' : ''}> ${text}</label>`;
  const extras = prefs.extra ?? [];
  const allFiles = [...m.plan.files, ...(m.plan.extras ?? []).map(([, , format]) => ({ format }))];
  const nothing = !allFiles.length;
  /** 簡要版只有一個可勾的條項：簽收欄（預設不印，#517） */
  const briefItems = () => html`<details class="dl-items" ${openItems.has('evidence') ? 'open' : ''}><summary data-action="dl-itembox" data-kind="evidence"><b>缺課明細表（簡要）</b><span class="dl-sp"></span><span class="pill">${prefs.sign ? '含簽收欄' : '不含簽收欄'}</span></summary>
    <div class="dl-items-body"><div class="dl-line">${check('dl-sign', 'sign', '簽收欄', prefs.sign)}</div><p class="small muted">固定：抬頭、判定結果、各科節數與達到 1/3 日期、資料指紋。</p></div></details>`;
  return html`<div class="dialog-back no-print" data-action="dl-backdrop">
  <section class="dialog dl-dialog" role="dialog" aria-modal="true" aria-labelledby="dl-title">
    <header><div class="row"><h2 id="dl-title" tabindex="-1">${m.title}</h2><button type="button" class="btn ghost sm" data-action="dl-close">關閉</button></div></header>
    <div class="body">
      ${m.staleNote ?? ''}
      <div class="dl-sec"><div class="dl-lab">1 報表<small>可複選</small></div><div class="dl-body">
        <div class="dl-line" role="group" aria-label="報表" data-pick="dl-rep">${pickAll('dl-rep', { what: '報表', unit: '種' })}${REPORT_KINDS.map(([k, l]) => {
          const off = k === 'evidence' && m.trial;
          return html`<label class="dl-chk${off ? ' off' : ''}" ${off ? raw('title="參考試算不能下載缺課明細表"') : ''}><input type="checkbox" data-action="dl-rep" data-key="${k}" ${off ? 'disabled' : on(prefs.reports, k)}> ${l}</label>`;
        })}${m.trial ? html`<span class="small muted">參考試算不能下載缺課明細表</span>` : ''}</div>
        <div class="dl-line" role="group" aria-label="其他清單"><span class="small muted dl-key">其他清單</span>${EXTRAS.map(([k, l, f]) => check('dl-extra', k, `${l}（${f === 'xlsx' ? 'Excel' : 'CSV'}）`, extras.includes(k)))}</div>
        <div class="dl-line" role="group" aria-label="格式" data-pick="dl-fmt"><span class="small muted dl-key">格式</span>${pickAll('dl-fmt', { what: '格式', unit: '種' })}${FORMATS.map(([k, l]) => html`<label class="dl-chk"><input type="checkbox" data-action="dl-fmt" data-key="${k}" ${on(prefs.formats, k)}> ${l}</label>`)}</div>
      </div></div>
      <div class="dl-sec"><div class="dl-lab">2 版本<small>缺課明細表</small></div><div class="dl-body">
        <div class="dl-line" role="radiogroup" aria-label="版本">${VERSIONS.map(([k, l]) => radio('dl-version', k, l, (prefs.version ?? 'brief') === k))}</div>
        <p class="small muted">只管缺課明細表。簡要版是一位學生一頁；預警單不分版本。</p>
      </div></div>
      <div class="dl-sec"><div class="dl-lab">3 學生<small>已選 ${sel.size} 位</small></div><div class="dl-body">
        <div class="dl-line"><input type="search" class="dl-q" data-action="dl-q" value="${dl.q ?? ''}" placeholder="找學生：姓名、學號或座號" aria-label="找學生：姓名、學號或座號">
          <button type="button" class="btn sm" data-action="dl-clear" ${sel.size || dl.quick ? '' : 'disabled'}>全部清除</button></div>
        ${quickRows(dl, m.roster)}
        <div class="dl-list">${noMatch ? html`<p class="small muted dl-empty">找不到「${dl.q.trim()}」</p>` : groups}${m.roster.length ? '' : html`<p class="small muted dl-empty">這個範圍還沒有可以計算的班級</p>`}</div>
      </div></div>
      <div class="dl-sec"><div class="dl-lab">4 科目${pick ? html`<small>已選 ${prefs.subjects.length} 科</small>` : ''}</div><div class="dl-body">
        <div class="dl-line" role="radiogroup" aria-label="科目"><label class="dl-chk"><input type="radio" name="dl-smode" data-action="dl-smode" value="all" ${pick ? '' : 'checked'}> 達提醒門檻的所有科目</label><label class="dl-chk"><input type="radio" name="dl-smode" data-action="dl-smode" value="pick" ${pick ? 'checked' : ''}> 指定科目</label></div>
        ${hasEvi && !pick ? html`<div class="dl-line" role="group" aria-label="缺課明細表的範圍"><span class="small muted dl-key">缺課明細表出</span>${LEVELS.map(([k, l]) => check('dl-level', k, l, (prefs.levels ?? ['reached']).includes(k)))}</div>` : ''}
        <p class="small muted">達提醒門檻包含提醒、預警與已達 1/3。${pick ? '各科總表另外列出指定科目中有缺課、但還沒達提醒門檻的。' : ''}</p>
        ${pick ? html`<div class="dl-line">${pickToggle('dl-sall', prefs.subjects.length, m.stats.length, { unit: '科', what: '要下載的科目' })}</div>
        <div class="dl-list dl-2">${subj.shown.map((x) => html`<label class="dl-row${x.over ? '' : ' quiet'}"><input type="checkbox" data-action="dl-subj" data-subj="${x.subject}" ${on(prefs.subjects, x.subject)}><span>${x.subject}</span><span class="dl-sp"></span><span class="small muted">${x.over ? `${x.over} 位達提醒` : '無人達提醒'}</span></label>`)}
          ${subj.hidden ? html`<button type="button" class="link dl-more" data-action="dl-moresubj">＋ 其他 ${subj.hidden} 科</button>` : ''}</div>` : ''}
      </div></div>
      <div class="dl-sec"><div class="dl-lab">5 條項<small>預設全部輸出</small></div><div class="dl-body">
        ${shownKinds.map(([k, l]) => (k === 'evidence' && brief ? briefItems() : itemBox(k, l, prefs.omit?.[k], openItems.has(k), lockedOf(k))))}
        <p class="small muted">${shownKinds.length ? '抬頭、「參考試算」標示、個資與「不得給家長」的警語固定印出。' : '先在第 1 區勾報表。'}</p>
      </div></div>
      <div class="dl-sec"><div class="dl-lab">6 檔案怎麼分</div><div class="dl-body">
        <div class="dl-line" role="radiogroup" aria-label="依班分開"><span class="small muted dl-key">班級</span>${radio('dl-byclass', '1', '依班分開（每班一個資料夾）', byClassOf(prefs))}${radio('dl-byclass', '0', '不分班', !byClassOf(prefs))}</div>
        <div class="dl-line" role="radiogroup" aria-label="依學生分檔"><span class="small muted dl-key">學生</span>${SPLITS.map(([k, l]) => radio('dl-split', k, l, prefs.split === k))}</div>
        <div class="dl-line" role="radiogroup" aria-label="PDF 分檔"><span class="small muted dl-key">PDF</span>${radio('dl-pdfsplit', '1', '依報表種類分開', prefs.pdfSplit !== false)}${radio('dl-pdfsplit', '0', '全部併成一個檔', prefs.pdfSplit === false)}</div>
        <p class="small muted">班級總表本來就是一班一份；全校總表、待處理清單本來就一份，不受這一區影響。</p>
      </div></div>
    </div>
    <footer class="dl-foot"><div class="dl-sum" aria-live="polite"><b>${m.summary.line}</b>${m.summary.note ? html`<br><span class="small muted">${m.summary.note}</span>` : ''}</div>
      <div class="dl-btns"><button type="button" class="btn" data-action="dl-close">取消</button><button type="button" class="btn ${fmtClass(goKind(allFiles)) || 'primary'}" data-action="dl-go" ${!nothing && !(String(m.staleNote ?? '') && !(m.prefs ?? prefs).reports.every((k) => k === 'todo')) ? '' : 'disabled'}>${fileLabel(goKind(allFiles))}</button></div></footer>
  </section></div>`;
}
