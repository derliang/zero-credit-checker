// 正式判定算法可選（使用者 2026-12-26）：三種算法各自切換、文字跟著扣除勾選、二分之一與預警單跟著走
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass, deductionText, MARK_TYPES, DEFAULT_MODE_RULES, MODES, MODE_LABELS } from '../src/index.js';
import { buildWarningSlip } from '../src/report/warning.js';
import { buildSubjectReport } from '../src/report/model.js';
import { demoData } from '../app/demo.js';
import { compute, engineInput, normalizeData, emptyData } from '../app/model.js';
import { dashboardData } from '../app/dashboard.js';
import { subjectView } from '../app/views/subject.js';
import { settingsView } from '../app/views/settings.js';
import { studentView } from '../app/views/student.js';
import { overviewView } from '../app/views/overview.js';
import { baseInput, studentSubject, subjectOf } from './fixtures.js';

// 與 verdict.test.js 同一組數字：數學 只算授課 17、到校都算 19、照學分算 24
const marks = [
  { date: '2026-09-28', type: 'holiday', label: '虛構紀念日' },
  { date: '2026-10-05', type: 'holiday', label: '虛構補假' },
  { date: '2026-10-14', type: 'exam', label: '期中考' },
  { date: '2026-10-19', type: 'mock', label: '模擬考' },
];
const slots = [['2026-09-07', 1], ['2026-09-07', 2], ['2026-09-09', 3], ['2026-09-14', 1], ['2026-09-14', 2], ['2026-09-16', 3], ['2026-09-21', 1]];
const run = (n, officialMode) => {
  const x = baseInput({ dayMarks: marks, absences: slots.slice(0, n).map(([date, period], i) => ({ id: `v${i + 1}`, studentId: 's1', date, period, type: '曠課' })) });
  delete x.totalBasis;
  if (officialMode) x.officialMode = officialMode;
  // 預設扣除規則在 2026-12-26 起模擬考列為上課；這裡沿用舊版扣法好對到 17 節
  x.modeRules = { ...DEFAULT_MODE_RULES, narrow: [...DEFAULT_MODE_RULES.narrow, 'mock'] };
  return computeClass(x);
};

test('同樣缺 7 節：三種正式算法給出各自的判定', () => {
  const statusOf = (mode) => studentSubject(run(7, mode), '數學').verdict.noExclusion;
  assert.equal(statusOf().mode, 'broad');
  assert.equal(statusOf('narrow').status, 'reached');   // 21 ≥ 17
  assert.equal(statusOf('broad').status, 'reached');    // 21 ≥ 19
  assert.equal(statusOf('loose').status, 'none');       // 21 < 24
  assert.equal(statusOf('loose').mode, 'loose');
  assert.deepEqual(statusOf('loose').reachedModes, ['narrow', 'broad']);
});

test('認不得的正式算法直接報錯，不默默改用預設', () => {
  assert.throws(() => run(0, 'abc'), /officialMode/);
});

test('第26條修習總節數跟著正式算法', () => {
  const totals = Object.fromEntries(MODES.map((m) => [m, run(0, m).enrolled.total]));
  assert.ok(totals.narrow < totals.broad && totals.broad < totals.loose, JSON.stringify(totals));
  const loose = run(0, 'loose');
  assert.equal(subjectOf(loose, '數學').totals.loose, 24);
});

test('扣除說明照實際勾選寫，不寫死', () => {
  assert.equal(deductionText({ narrow: ['holiday', 'exam'] }, MARK_TYPES, 'narrow'), '扣 假日、考試');
  assert.equal(deductionText({ loose: [] }, MARK_TYPES, 'loose'), '不扣任何節次');
  assert.equal(deductionText({ broad: ['fieldtrip'] }, { ...MARK_TYPES, fieldtrip: '校外教學' }, 'broad'), '扣 校外教學');
});

test('沒有 officialMode＝到校都算；預設值不寫進計算輸入（報告指紋）', () => {
  const old = emptyData();
  delete old.settings.officialMode;
  assert.equal(normalizeData(old).settings.officialMode, 'broad');
  const data = demoData();
  assert.equal('officialMode' in engineInput(data, data.classes[0]), false);
  data.settings.officialMode = 'loose';
  assert.equal(engineInput(data, data.classes[0]).officialMode, 'loose');
});

const page = (officialMode) => {
  const data = demoData();
  data.settings.officialMode = officialMode;
  const cls = data.classes[0];
  const app = { data, rev: 1, ui: { variant: 'noExclusion', selAbs: null, mode: 'combined', overviewView: 'list' } };
  const result = compute(data, cls, 1);
  const st = result.students[0];
  return { data, cls, app, result, st };
};

test('各頁文字與判定跟著正式算法：單科明細、學生頁、總覽、計算設定、儀表板', () => {
  for (const mode of MODES) {
    const s = page(mode);
    const name = `「${MODE_LABELS[mode]}」`;
    const subject = String(subjectView(s.app, s.cls, s.result, s.st.student.id, '數學'));
    assert.ok(subject.includes(`累計以正式判定的${name}計`), `${mode} 單科明細`);
    assert.ok(subject.includes(`正式判定依${name}`), `${mode} 扣除規則列`);
    assert.ok(subject.includes(`「${MODE_LABELS[mode === 'loose' ? 'narrow' : mode]}」的總節數怎麼算`), `${mode} 扣除清單卡跟著正式算法`);
    assert.equal(subject.includes('下面清單的「不列上課／列為上課」不影響正式判定'), mode === 'loose', `${mode} 扣除清單提示`);
    assert.ok(String(studentView(s.app, s.cls, s.result, s.st.student.id)).includes(`${MODE_LABELS[mode]}（正式）`), `${mode} 學生頁`);
    assert.ok(String(overviewView(s.app, s.cls, s.result)).includes(`還能再缺（${MODE_LABELS[mode]}）`), `${mode} 總覽`);
    s.app.ui.setTab = 'rules';
    assert.match(String(settingsView(s.app, s.cls, s.result)), new RegExp(`value="${mode}" checked`), `${mode} 計算設定`);
    assert.equal(dashboardData(s.data, 1).classes[0].students[0].slip?.mode ?? mode, mode, `${mode} 儀表板`);
  }
});

test('改扣除勾選，各頁說明跟著變', () => {
  const s = page('narrow');
  s.data.settings.modeRules = { ...s.data.settings.modeRules, narrow: ['holiday'] };
  s.result = compute(s.data, s.cls, 2);
  const subject = String(subjectView(s.app, s.cls, s.result, s.st.student.id, '數學'));
  assert.ok(subject.includes('只算授課（扣 假日）'));
  assert.ok(!subject.includes('扣考試'));
  s.app.ui.setTab = 'rules';
  assert.match(String(settingsView(s.app, s.cls, s.result)), /<b>只算授課<\/b><br><span class="small muted">扣 假日<\/span>/);
});

test('預警單：預設用正式算法；用別的算法標「參考試算」', () => {
  const s = page('loose');
  const studentId = s.st.student.id;
  const official = buildWarningSlip(s.result, { studentId });
  assert.equal(official.mode, 'loose');
  assert.equal(official.trial, false);
  assert.ok(!official.headline.includes('參考試算'));
  const trial = buildWarningSlip(s.result, { studentId, mode: 'narrow' });
  assert.equal(trial.trial, true);
  assert.ok(trial.headline.startsWith('【參考試算，非正式判定】'));
  assert.ok(trial.notes[0].includes('本校正式判定依「照學分算」'));
});

test('證據報告的正式判定跟著所選算法', () => {
  const s = page('loose');
  const model = buildSubjectReport(s.result, { studentId: s.st.student.id, subject: '數學', input: engineInput(s.data, s.cls) });
  assert.equal(model.officialMode, 'loose');
  assert.equal(model.conclusion[0].verdict.mode, 'loose');
  assert.match(model.conclusion[0].verdict.explain, /「照學分算」/);
  assert.equal(model.checksOk, true);
});
