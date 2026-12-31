// 設定頁「本頁還原預設值」與這次開放的四個設定（使用者 2026-12-30）。全部用虛構資料。
import { aliasesOf, codesOf, saveRule } from '../app/rules.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { emptyData, compute, engineInput, syncCalendar } from '../app/model.js';
import { SECTION_KEYS, resetPlan, applyReset, isChanged } from '../app/settings-reset.js';
import { settingsView, SETTINGS_TABS } from '../app/views/settings.js';
import { addFixedItem, removeFixedItem, syncFixed } from '../app/fixed.js';
import { creditStats, setSemesterCredits, semesterCreditsOf } from '../app/credits.js';
import { FolderStore, BACKUP_DIR, retentionOf } from '../app/storage.js';
import { subjectAliases } from '../src/subject-names.js';
import { buildWarningSlip, SCHOOL_NOTE_MAX } from '../src/report/warning.js';
import { REPORT_SECTIONS } from '../src/report/model.js';

const DEFAULTS = emptyData().settings;
const TABS = SETTINGS_TABS.map(([k]) => k);

const base = () => { const d = demoData(); syncCalendar(d); syncFixed(d); return d; };
/** 匯入的資料與手動登記：還原設定不可以動到（subjectSettings 是自填內容、fixedMarks 是算出來的，另外比） */
const imported = (d) => structuredClone({
  semester: d.semester, fixed: d.fixed, attendance: d.attendance,
  school: { classes: d.school.classes, calendar: d.school.calendar, sources: d.school.sources },
  classes: d.classes.map(({ subjectSettings, ...c }) => c),
});

/** 每一頁：把本頁所有設定都改掉 */
const CHANGE = {
  rules: (d) => {
    Object.assign(d.settings, {
      officialMode: 'loose', calRules: { activity: false }, weekRule: 'count', weekCount: 18, amLast: 3,
      countedPeriods: [1, 2, 3, 4, 5, 6, 7, 9], creditRules: { keywords: ['班會'] }, semesterCredits: { '3-2': 28 },
      modeRules: { broad: ['holiday'], loose: [] },
    });
    syncCalendar(d);
  },
  remind: (d) => Object.assign(d.settings, { near: { numerator: 1, denominator: 5 }, absentAlert: 30, defaultScope: 'last', defaultPage: 'todo', defaultSort: 'near', listSize: 100, homeroomClass: '高一甲班' }),
  school: (d) => Object.assign(d.settings, { schoolSummarySign: true, reportSections: [REPORT_SECTIONS[0].key], finalWait: { n: 1, unit: 'month' } }),
  import: (d) => Object.assign(d.settings, { autoSeat: false, deliveryMarkers: ['英語授課'] }),
  data: (d) => Object.assign(d.settings, { backupKeep: 30, backupDays: 60 }),
};
/** 每一頁：使用者自己填的內容 */
const FILL = {
  rules: (d) => {
    d.settings.markTypes = { custom_a: '校外教學' };
    addFixedItem(d, { name: '虛構運動會', deduct: 'day', term: [1, 2] }, () => 'fx_test');
    removeFixedItem(d, 'h-teacher');
    d.classes[0].subjectSettings = { 國文: { credits: 3, credited: true } };
  },
  school: (d) => Object.assign(d.settings, { schoolName: '虛構高中', signers: '製表人、導師', warningNote: '有疑問請洽註冊組' }),
  import: (d) => {
    saveRule(d, { kind: 'code', scope: { file: 'attendance' }, match: '遲', to: 'absent' });
    saveRule(d, { kind: 'subject', scope: { file: 'moves', classKey: d.classes[0].classKey }, match: '體', to: '體育' });
  },
};
const userValues = (d) => structuredClone({
  markTypes: d.settings.markTypes, fixedItems: d.settings.fixedItems, subjects: d.classes.map((c) => c.subjectSettings),
  schoolName: d.settings.schoolName, signers: d.settings.signers, warningNote: d.settings.warningNote,
  codes: codesOf(d), aliases: aliasesOf(d),
});

test('設定分頁都有自己的還原清單，清單裡的設定都有預設值', () => {
  assert.deepEqual(Object.keys(SECTION_KEYS), TABS);
  for (const k of Object.values(SECTION_KEYS).flat()) assert.ok(k in DEFAULTS, k);
});

for (const tab of TABS) {
  test(`${tab}：改掉→本頁還原→回到預設；匯入的資料、自填內容、別頁的設定都不動`, () => {
    const d = base();
    for (const k of TABS) { CHANGE[k](d); FILL[k]?.(d); }
    const before = imported(d);
    const mine = userValues(d);
    const theme = tab === 'remind' ? 'dark' : 'system';
    const plan = resetPlan(d, tab, theme);
    assert.deepEqual(plan.changes.map((c) => c.key), [...SECTION_KEYS[tab], ...(tab === 'remind' ? ['theme'] : [])]);
    for (const c of plan.changes) assert.ok(c.label && c.from && c.to && c.from !== c.to, `${c.key}：${c.from} → ${c.to}`);
    applyReset(d, tab);
    for (const k of SECTION_KEYS[tab]) assert.deepEqual(d.settings[k], DEFAULTS[k], k);
    assert.equal(resetPlan(d, tab).changes.length, 0);
    for (const other of TABS.filter((k) => k !== tab)) for (const k of SECTION_KEYS[other]) assert.equal(isChanged(d.settings, k), true, `別頁的 ${k} 不該動`);
    assert.deepEqual(userValues(d), mine, '沒勾的自填內容要保留');
    // 判讀規則、上午節數改回預設時，行事曆清單照預設規則重整；匯入的其他資料原樣
    if (tab === 'rules') assert.deepEqual(imported(d).school.classes, before.school.classes);
    else assert.deepEqual(imported(d), before);
    for (const key of ['attendance', 'fixed', 'semester', 'classes']) assert.deepEqual(imported(d)[key], before[key], key);
  });
}

test('改了判讀規則再還原：行事曆清單回到原本的樣子', () => {
  const d = base();
  const before = imported(d);
  CHANGE.rules(d);
  applyReset(d, 'rules');
  assert.deepEqual(imported(d), before);
});

test('自填內容：預設保留；勾了才清，而且只清勾的那幾項', () => {
  for (const [tab, ids] of [['rules', ['marktypes', 'fixed', 'subjects']], ['school', ['schoolName', 'signers', 'warningNote']], ['import', ['codes', 'aliases']]]) {
    const d = base();
    FILL[tab](d);
    assert.deepEqual(resetPlan(d, tab).extras.map((x) => x.id), ids);
    const before = imported(d);
    const mine = userValues(d);
    applyReset(d, tab, []);
    assert.deepEqual(userValues(d), mine);
    applyReset(d, tab, [ids[0]]);
    assert.deepEqual(resetPlan(d, tab).extras.map((x) => x.id), ids.slice(1));
    applyReset(d, tab, ids);
    assert.deepEqual(resetPlan(d, tab).extras, []);
    assert.deepEqual(imported(d), before);
  }
  const d = base();
  FILL.rules(d);
  applyReset(d, 'rules', ['fixed']);
  assert.deepEqual(d.settings.fixedItems, { removed: [], custom: [] });
});

test('勾選順序不同不算改過', () => {
  const s = structuredClone(DEFAULTS);
  s.modeRules.broad.reverse();
  assert.equal(isChanged(s, 'modeRules'), false);
});

const page = (d, tab, ui = {}) => String(settingsView({ data: d, rev: Math.random(), ui: { setTab: tab, ...ui }, theme: 'system' }, d.classes[0], compute(d, d.classes[0], Math.random())));

test('每一頁最上方都有「本頁還原預設值」；都是預設又沒有自填內容時按鈕停用', () => {
  const d = base();
  for (const tab of TABS) {
    const out = page(d, tab);
    assert.match(out, new RegExp(`data-action="reset-open" data-value="${tab}" disabled>本頁還原預設值`), tab);
    assert.ok(out.indexOf('reset-bar') < out.indexOf('<section'), `${tab} 的還原列要在最上面`);
    CHANGE[tab](d);
    assert.match(page(d, tab), new RegExp(`data-action="reset-open" data-value="${tab}" >本頁還原預設值`), tab);
    assert.match(page(d, tab), /這頁有 \d+ 項不是預設值/);
    applyReset(d, tab);
  }
});

test('確認視窗：列出目前→改回、自填內容不預先打勾、資料頁警告舊備份', () => {
  const d = base();
  CHANGE.rules(d);
  FILL.rules(d);
  assert.doesNotMatch(page(d, 'rules'), /reset-dialog/);
  const out = page(d, 'rules', { resetDlg: 'rules' });
  assert.match(out, /把「計算規則」頁還原預設值？/);
  assert.match(out, /data-label="目前">照學分算<\/td><td class="l strong" data-label="改回">到校都算/);
  assert.match(out, /data-action="reset-pick" data-id="subjects" >/);
  assert.match(out, /匯入的名冊、課表、缺曠、調課單和手動登記都不會動到/);
  CHANGE.data(d);
  assert.match(page(d, 'data', { resetDlg: 'data' }), /超過的舊備份會刪掉/);
});

test('應有學分分學期設定：只有這學期那一格影響核對；清空回預設', () => {
  const d = base();
  const cls = d.classes[0];
  cls.grade = 11;
  d.semester = { ...d.semester, year: 115, term: 1 };
  setSemesterCredits(d.settings, '2-2', '28');
  assert.equal(creditStats(d, cls).expected, 30, '上學期不受下學期那格影響');
  d.semester.term = 2;
  assert.equal(creditStats(d, cls).expected, 28);
  assert.match(page(d, 'rules'), /三年合計 180/);
  assert.equal(page(d, 'rules').match(/data-action="sem-credit"/g).length, 6);
  setSemesterCredits(d.settings, '2-2', '');
  assert.equal(d.settings.semesterCredits, null);
  assert.equal(Object.values(semesterCreditsOf(d.settings)).reduce((a, b) => a + b, 0), 182);
});

test('授課標記字樣可改：預設把「(雙語)」併成同一科，改掉後照設定的字', () => {
  const versions = [{ cells: { 1: { 1: { subject: '體育' }, 2: { subject: '體育(雙語)' }, 3: { subject: '音樂(英語授課)' }, 4: { subject: '音樂' } } } }];
  assert.deepEqual([...subjectAliases(versions).keys()], ['體育(雙語)']);
  assert.deepEqual([...subjectAliases(versions, ['英語授課']).keys()], ['音樂(英語授課)']);
  assert.equal(subjectAliases(versions, []).size, 0);
  const d = base();
  assert.equal('deliveryMarkers' in engineInput(d, d.classes[0]), false, '沒改過不帶，報告指紋不變');
  d.settings.deliveryMarkers = ['英語授課'];
  assert.deepEqual(engineInput(d, d.classes[0]).deliveryMarkers, ['英語授課']);
});

test('預警單本校附註：有填才印在說明最後，超過字數截掉', () => {
  const d = base();
  const result = compute(d, d.classes[0], 1);
  const opts = { studentId: result.students.find((s) => !s.pendingVerify).student.id, skipHeld: true };
  const plain = buildWarningSlip(result, opts);
  assert.equal('schoolNote' in plain, false);
  const noted = buildWarningSlip(result, { ...opts, schoolNote: `  有疑問\n請洽註冊組  ` });
  assert.equal(noted.notes.at(-1), '本校附註：有疑問 請洽註冊組');
  assert.equal(noted.notes.length, plain.notes.length + 1);
  assert.equal(buildWarningSlip(result, { ...opts, schoolNote: '字'.repeat(500) }).schoolNote.length, SCHOOL_NOTE_MAX);
});

class Dir {
  constructor() { this.files = new Map(); this.dirs = new Map(); }
  async getFileHandle(name, { create = false } = {}) {
    if (!this.files.has(name) && !create) { const e = new Error('not found'); e.name = 'NotFoundError'; throw e; }
    const files = this.files;
    return { getFile: async () => ({ text: async () => files.get(name) }), createWritable: async () => ({ write: async (s) => files.set(name, s), close: async () => {} }) };
  }
  async getDirectoryHandle(name, { create = false } = {}) {
    if (!this.dirs.has(name)) { if (!create) throw new Error('not found'); this.dirs.set(name, new Dir()); }
    return this.dirs.get(name);
  }
  async *entries() { for (const n of this.files.keys()) yield [n, { kind: 'file' }]; }
  async removeEntry(name) { this.files.delete(name); }
}

test('備份保留份數：只能比預設多；調小的那次存檔還不刪', async () => {
  assert.deepEqual(retentionOf({ settings: { backupKeep: 3, backupDays: 1 } }), { keep: 10, days: 14 });
  const dir = new Dir();
  let t = new Date(2026, 11, 5, 8, 0, 0).getTime();
  const store = new FolderStore(dir, { now: () => new Date(t), backupIntervalMs: 0 });
  const count = () => dir.dirs.get(BACKUP_DIR)?.files.size ?? 0;
  const save = async (settings) => { t += 60000; await store.save({ settings, n: t }); };
  for (let i = 0; i < 30; i++) await save({ backupKeep: 20 });
  assert.equal(count(), 21);   // 最近 20 份＋當天第一份
  await save({});
  assert.equal(count(), 21, '剛改回預設的那一次存檔不刪');
  await save({});
  assert.equal(count(), 11);
});
