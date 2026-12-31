// 麵包屑（DESIGN.md §38，#298）：只表示「這頁在第幾層」，只看路由與目前範圍，和從哪裡點進來無關。
// 「剛才從哪裡來」交給另一顆返回鈕（app/trail.js）。
import { STEPS } from './flow.js';
import { GRADE_NAMES, gradeOfClass } from './dashboard.js';
import { SCHOOL_HREF, gradeHref, classHref } from './views/crosspanel.js';
import { rangeName } from './views/rangecard.js';
import { seatName } from './views/overview.js';
import { SETTINGS_TABS, TAB_ALIAS } from './views/settings.js';

export const STUDENT_TABS = { subjects: '各科判定', att: '缺曠檢核', leave: '缺曠紀錄' };

const step = (key) => { const s = STEPS.find((x) => x.key === key); return { label: `第 ${s.num} 步 ${s.label}` }; };
const gradeCrumb = (g) => (g ? [{ label: GRADE_NAMES[g], href: gradeHref(g) }] : []);

/**
 * @param {object} data
 * @param {{ route: string, args?: string[], ui?: object }} where
 * @returns {{ label: string, href?: string, action?: string }[]} 最後一層是本頁（沒有 href）
 */
export function crumbsFor(data, where) {
  const HOME = { label: '首頁', href: '#/home' };
  if (where.route === 'home') return homeCrumbs(data, where);
  return [HOME, ...pageCrumbs(data, where)];
}

/** 首頁：「首頁」「首頁 › 高一甲」「首頁 › 高一甲 › 1 號 林一帆」 */
function homeCrumbs(data, { args = [], ui = {} }) {
  const owner = args[0] ? data.classes.find((c) => c.students.some((s) => s.id === args[0])) : null;
  const cls = owner ?? (ui.cross ? null : data.classes.find((c) => c.id === data.currentClassId));
  const home = { label: '首頁', href: '#/home?range=school' };
  if (owner) return [home, { label: owner.name, href: `#/home?class=${encodeURIComponent(owner.id)}` }, { label: seatName(owner.students.find((s) => s.id === args[0])) }];
  if (ui.cross && ui.range) return [home, { label: rangeName(data, ui) }];
  return cls ? [home, { label: cls.name }] : [{ label: '首頁' }];
}

function pageCrumbs(data, { route, args = [], ui = {} }) {
  const cur = data.classes.find((c) => c.id === data.currentClassId);
  const result = { label: step('overview').label, href: SCHOOL_HREF };
  const last = (list) => list.map((x, i) => (i === list.length - 1 ? { label: x.label } : x));
  if (route === 'overview') {
    if (ui.cross) return last(ui.range ? [result, { label: rangeName(data, ui) }] : [result]);
    return last(cur ? [result, ...gradeCrumb(gradeOfClass(data, cur)), { label: cur.name }] : [result]);
  }
  if (route === 'student' || route === 'subject') {
    const cls = data.classes.find((c) => c.students.some((s) => s.id === args[0])) ?? cur;
    const st = cls?.students.find((s) => s.id === args[0]);
    const up = [result, ...(cls ? [...gradeCrumb(gradeOfClass(data, cls)), { label: cls.name, href: classHref(cls.id) }] : [])];
    const who = st ? seatName(st) : '學生';
    if (route === 'student') return [...up, { label: `${who}・${STUDENT_TABS[ui.stuTab] ?? STUDENT_TABS.subjects}` }];
    return [...up, { label: who, href: `#/student/${encodeURIComponent(args[0] ?? '')}?tab=subjects` }, { label: args[1] ?? '' }];
  }
  if (route === 'timetable' && !ui.cross && cur && Object.values(data.school?.classes ?? {}).some((x) => x.timetableVersions?.length)) {
    return [{ label: step('timetable').label, href: '#/timetable', action: 'tt-home' }, { label: cur.name }];
  }
  if (route === 'roll') return [{ label: step('leave').label, href: '#/leave' }, { label: '週課表補登' }];
  if (STEPS.some((s) => s.key === route)) return [step(route)];
  if (route === 'todo') return [{ label: '待處理' }];
  if (route === 'copyright') return [{ label: '版權聲明' }];
  if (route === 'settings') {
    const want = TAB_ALIAS[ui.setTab] ?? ui.setTab;
    const tab = SETTINGS_TABS.find(([k]) => k === want) ?? SETTINGS_TABS[0];
    return [{ label: '設定', href: '#/settings', action: 'crumb-settings' }, { label: tab[1] }];
  }
  return [{ label: '找不到這個頁面' }];
}
