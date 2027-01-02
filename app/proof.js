// 重現報表（#329）：下載正式報表時記下當時的資料與算出的數字，日後用目前版本重算比對。
// 這裡只做純計算，不碰畫面與檔案；資料夾讀寫在 proofstore.js。
import { dataFingerprint } from '../src/report/index.js';
import { sha256Hex } from '../src/report/sha256.js';
import { engineInput, compute } from './model.js';
import { loadData } from './school.js';
import { subjectReport } from './report.js';

export const PROOF_FORMAT = 'zero-credit-proof';

const LEVELS = { reached: '已達 1/3', near: '預警', remind: '提醒', safe: '低風險', no_sessions: '無課', held: '暫停判定' };

/**
 * 一班要比對的數字：[學生 id, 座號, 姓名, 科目, 應出席節數, 缺課節數, 判定]。
 * scope：{ classId, students?: [id], pairs?: [[id, 科目]] }；都沒給＝整班。缺曠待驗算的學生不出報表，也不記。
 */
export function figuresOf(result, scope, mode, variant) {
  if (!result || result.error) return [];
  const students = scope.students ? new Set(scope.students) : null;
  const pairs = scope.pairs ? new Set(scope.pairs.map(([id, subject]) => `${id}\u0001${subject}`)) : null;
  const rows = [];
  for (const st of result.students ?? []) {
    const id = st.student.id;
    if (st.pendingVerify) continue;
    if (students && !students.has(id)) continue;
    for (const sr of st.subjects) {
      if (pairs && !pairs.has(`${id}\u0001${sr.subject}`)) continue;
      const r = sr.modes[mode][variant];
      rows.push([id, st.student.seat ?? '', st.student.name ?? '', sr.subject, r.total, r.numerator, sr.hold?.length ? 'held' : r.level]);
    }
  }
  return rows;
}

const fingerprintOf = (inputs, variant, school) => (school ? dataFingerprint({ classes: inputs, variant }) : dataFingerprint(inputs[0]));

/** 逐班算出數字與指紋。computeClassOf(data, cls) → 計算結果 */
function measure(data, { scopes, mode, variant, school }, today, computeOf) {
  const figures = [];
  const prints = [];
  const inputs = [];
  for (const scope of scopes) {
    const cls = data.classes.find((c) => c.id === scope.classId);
    const result = cls ? computeOf(data, cls) : null;
    if (!result) { figures.push({ classId: scope.classId, className: cls?.name ?? '', rows: [], missing: true }); continue; }
    figures.push({ classId: cls.id, className: cls.name, rows: figuresOf(result, scope, mode, variant), ...(result.error ? { error: result.error.message } : {}) });
    const input = engineInput(data, cls, { today });
    inputs.push(input);
    if (!school) prints.push({ classId: cls.id, sha256: fingerprintOf([input], variant, false) });
  }
  if (school && inputs.length) prints.push({ classId: 'school', sha256: fingerprintOf(inputs, variant, true) });
  return { figures, prints };
}

/**
 * 做一筆存證。同步算完（下載當下的資料，之後再改不影響）。
 * spec：{ kind, label, mode, variant, scopes, school?, today, sources? }
 * 回傳 { record, dataText }：dataText 是當時整份資料的 JSON，record.dataHash 由呼叫端存檔時算。
 */
export function buildProof(data, spec, { now = new Date(), version = '', term = '', rev = 'proof' } = {}) {
  const computeOf = (d, cls) => compute(d, cls, rev);
  const { figures, prints } = measure(data, spec, spec.today, computeOf);
  const record = {
    format: PROOF_FORMAT, v: 1,
    kind: spec.kind, label: spec.label, at: now.toISOString(), day: spec.today, version, term,
    mode: spec.mode, variant: spec.variant, school: !!spec.school, scopes: spec.scopes,
    prints, figures,
  };
  return { record, dataText: JSON.stringify(data) };
}

export const hashText = (text) => sha256Hex(text);

/** 存證裡記到的原始檔（匯入時的 SHA-256） */
export function sourcesOf(data) {
  const out = new Map();
  const add = (kind, parser, fileName) => { if (parser?.sha256 && !out.has(parser.sha256)) out.set(parser.sha256, { sha256: parser.sha256, kind, fileName: fileName ?? '' }); };
  for (const sc of Object.values(data.school?.classes ?? {})) {
    for (const v of sc.timetableVersions ?? []) add('tt', v.parser, v.source);
    for (const m of sc.moves ?? []) add('mv', m.parser, m.source);
  }
  for (const imp of data.attendance?.imports ?? []) add('att', imp.parser, imp.fileName);
  return [...out.values()];
}

const percent = (total, n) => (total > 0 ? `${(n * 100 / total).toFixed(1)}%` : '—');
const FIELDS = [
  ['應出席節數', (r) => String(r[4])],
  ['缺課節數', (r) => String(r[5])],
  ['缺課比例', (r) => percent(r[4], r[5])],
  ['判定', (r) => LEVELS[r[6]] ?? r[6]],
];

/** 逐格比對。回傳 { fields: 比了幾格, diffs: [{who, field, then, now}], verdictChanged } */
export function diffFigures(then, now) {
  const key = (classId, r) => `${classId}\u0001${r[0]}\u0001${r[3]}`;
  const index = (figures) => new Map(figures.flatMap((g) => g.rows.map((r) => [key(g.classId, r), { g, r }])));
  const a = index(then);
  const b = index(now);
  const who = ({ g, r }) => `${g.className} ${r[1]} 號 ${r[2]}・${r[3]}`.replace(/ +/g, ' ');
  const diffs = [];
  let fields = 0;
  let verdictChanged = false;
  for (const [k, was] of a) {
    const is = b.get(k);
    fields += FIELDS.length;
    if (!is) { diffs.push({ who: who(was), field: '整筆', then: '報表上有', now: '重算沒有' }); verdictChanged = true; continue; }
    for (const [label, get] of FIELDS) {
      const x = get(was.r);
      const y = get(is.r);
      if (x === y) continue;
      diffs.push({ who: who(was), field: label, then: x, now: y });
      if (label === '判定') verdictChanged = true;
    }
  }
  for (const [k, is] of b) if (!a.has(k)) { fields += FIELDS.length; diffs.push({ who: who(is), field: '整筆', then: '報表上沒有', now: '重算多出' }); verdictChanged = true; }
  return { fields, diffs, verdictChanged };
}

let replays = 0;

/**
 * 用存下的資料、目前版本重算。snapshot：存下的資料（JSON 物件，不會被改動）。
 * 今天的日期沿用產生報表那天（預排請假要和當時一樣算），所以幾個月後、換時區重算結果相同。
 */
export function replayProof(record, snapshot) {
  const data = loadData(structuredClone(snapshot));
  const rev = `replay-${++replays}`;
  const now = measure(data, record, record.day, (d, cls) => compute(d, cls, rev, { today: record.day }));
  const failed = now.figures.filter((g) => g.missing || g.error);
  const prints = record.prints.map((p) => ({ ...p, same: now.prints.find((q) => q.classId === p.classId)?.sha256 === p.sha256 }));
  return { ...diffFigures(record.figures, now.figures), prints, sameFingerprint: prints.every((p) => p.same), failed: failed.map((g) => g.error ?? `${g.className || g.classId} 不能計算`) };
}

/** 這筆存證能不能印出當時的缺課明細表（有記到學生×科目） */
export const hasEvidence = (record) => /缺課明細表/.test(record.label ?? '') && (record.figures ?? []).some((g) => g.rows?.length);

/**
 * 用存下的資料產生當時的詳細版缺課明細表（#517，申訴時用）。回傳 { files: [{name, data}], failed: [文字] }
 * 產生時間沿用當時；程式版本不同時數字可能和紙本不同（先用「重現」比對）。
 */
export function detailReports(record, snapshot) {
  const data = loadData(structuredClone(snapshot));
  const rev = `detail-${++replays}`;
  const files = [];
  const failed = [];
  for (const g of record.figures) {
    const cls = data.classes.find((c) => c.id === g.classId);
    if (!cls) { failed.push(`${g.className || g.classId} 不在存下的資料裡`); continue; }
    const result = compute(data, cls, rev, { today: record.day });
    for (const [studentId, , name, subject] of g.rows) {
      try {
        const out = subjectReport(data, cls, result, studentId, subject, undefined, { mode: record.mode, generatedAt: record.at });
        files.push({ name: out.docx.fileName, data: out.docx.bytes });
      } catch (err) { failed.push(`${name} ${subject}：${err.message}`); }
    }
  }
  return { files, failed };
}

/** 照紙本上的指紋找（至少 8 碼，空白與大小寫不計） */
export function findByPrint(records, text) {
  const q = String(text ?? '').replace(/[^0-9a-f]/gi, '').toLowerCase();
  return q.length < 8 ? [] : records.filter((r) => r.prints.some((p) => p.sha256.startsWith(q)));
}

/** 清單上的名稱 */
export function proofLabel(data, kindName, scopes, { school = false } = {}) {
  if (school) return kindName;
  if (scopes.length !== 1) return `${kindName}・${scopes.length} 班`;
  const [scope] = scopes;
  const cls = data.classes.find((c) => c.id === scope.classId);
  const ids = scope.students ?? (scope.pairs ? [...new Set(scope.pairs.map(([id]) => id))] : null);
  if (!ids) return `${kindName}・${cls?.name ?? ''}`;
  if (ids.length !== 1) return `${kindName}・${cls?.name ?? ''}（${ids.length} 人）`;
  const st = cls?.students.find((s) => s.id === ids[0]);
  const subjects = scope.pairs?.map(([, s]) => s) ?? [];
  return `${kindName}・${cls?.name ?? ''} ${st?.seat ?? ''} 號 ${st?.name ?? ''}${subjects.length === 1 ? `・${subjects[0]}` : ''}`;
}
