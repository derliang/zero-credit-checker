// 請假與缺曠的「缺曠組成」卡（DESIGN §53.3、模擬頁 ui-第二輪/V7-leave-mix.html）：假別組成三段橫條＋1/2 適性輔導刻度。
// 一班＝一人一條；全校、年級＝一班一條（全班平均），點班級進入。
import { html } from '../ui.js';
import { compute, canCompute } from '../model.js';
import { hasAbsenceData } from '../flow.js';
import { halfAbsences, mixBar, typeText } from '../half.js';
import { seatName } from './overview.js';
import { chartCard } from './chartcard.js';

const pct = (n, total) => (total > 0 ? Math.round((n / total) * 100) : 0);
const ratio = (h) => (h.total > 0 ? h.missed / h.total : 0);

/** 一班有缺曠資料時，回 [{ student, h }]（只含 0 學分檢核對象）；沒有資料回 null */
function classRows(app, cls) {
  const real = app.data.classes.find((c) => c.id === cls.id) ?? cls;
  if (!canCompute(app.data, real) || !hasAbsenceData(app.data, [real])) return null;
  const result = compute(app.data, real, app.rev);
  if (!result || result.error) return null;
  const byId = new Map(real.students.map((s) => [s.id, s]));
  return [...halfAbsences(app.data, real, result)].filter(([id]) => byId.has(id)).map(([id, h]) => ({ student: byId.get(id), h }));
}

/** 全班平均成一條 */
function average(rows) {
  const mean = (pick) => rows.reduce((n, r) => n + pick(r.h), 0) / (rows.length || 1);
  return { missed: mean((h) => h.missed), hard: mean((h) => h.hard), official: mean((h) => h.official), total: mean((h) => h.total) };
}
const one = (n) => (Number.isInteger(n) ? n : n.toFixed(1));

export function mixCard(app, classes, cross, title) {
  const groups = classes.map((cls) => ({ cls, rows: classRows(app, cls) })).filter((g) => g.rows?.length);
  if (!groups.length) return '';
  const everyone = groups.flatMap((g) => g.rows.map((r) => ({ ...r, cls: g.cls })));
  const reached = everyone.filter((r) => r.h.reached);
  const link = (r) => `#/student/${encodeURIComponent(r.student.id)}?class=${encodeURIComponent(r.cls.id)}&tab=leave`;
  const who = (r) => `${cross ? `${r.cls.name} ` : ''}${seatName(r.student)}`;

  const items = cross
    ? groups.map((g) => ({ name: g.cls.name, href: `#/leave?class=${encodeURIComponent(g.cls.id)}`, h: average(g.rows), note: g.rows.filter((r) => r.h.reached).length }))
    : everyone.filter((r) => r.h.missed || r.h.official).map((r) => ({ name: seatName(r.student), href: link(r), h: r.h }));
  items.sort((a, b) => ratio(b.h) - ratio(a.h));
  // 整條的刻度：至少看得到 1/2 那條線
  const scale = Math.max(0.6, ...items.map((x) => (x.h.total > 0 ? (x.h.missed + x.h.official) / x.h.total : 0)));
  const totals = new Set(items.map((x) => x.h.total));
  const halfText = totals.size === 1 && !cross ? `1/2＝${Math.ceil([...totals][0] / 2)} 節` : '1/2';
  const count = (h) => `${one(h.missed)} 節（${pct(h.missed, h.total)}%）`;
  const others = cross ? 0 : everyone.length - items.length;

  const body = html`${reached.length ? html`<div class="note warn">! ${reached.length} 位學生缺課（公假除外）已達應出席節數二分之一：${reached.map((r, i) => html`${i ? '、' : ''}<a href="${link(r)}">${who(r)}</a>`)}</div>` : ''}
    <p class="small muted">黃色刻度＝${halfText}（適性輔導，評量辦法第26條）。深色＝曠課・事假・缺（也算 1/3）、淺色＝其他假別、虛線框＝公假（不算 1/2）。${cross ? '每班一條是全班平均，點班級看個人。' : '點一列看各假別幾節。'}</p>
    ${items.length ? html`<ul class="mix-rows">${items.map((x) => (cross
      ? html`<li><div class="mix-line"><a class="strong" href="${x.href}">${x.name} ›</a>${mixBar(x.h, scale)}<span class="small">平均 ${count(x.h)}${x.note ? `・${x.note} 人達 1/2` : ''}</span></div></li>`
      : html`<li><details><summary><span class="strong">${x.name}</span>${mixBar(x.h, scale)}<span class="small">${count(x.h)}</span></summary><p class="small">${typeText(x.h.types)}　<a href="${x.href}">缺曠紀錄 ›</a></p></details></li>`))}</ul>` : html`<p class="muted">目前沒有缺課。</p>`}
    ${others ? html`<p class="small muted">另外 ${others} 人沒有缺課。</p>` : ''}`;

  const table = html`<div class="scroll"><table class="t"><thead><tr><th>${cross ? '班級（全班平均）' : '學生'}</th><th class="num">曠課・事假・缺</th><th class="num">其他假別</th><th class="num">公假</th><th class="num">缺課（公假除外）</th><th class="num">應出席節數</th><th class="num">缺課比例</th></tr></thead>
    <tbody>${items.map((x) => html`<tr><td><a href="${x.href}">${x.name}</a></td><td class="num">${one(x.h.hard)}</td><td class="num">${one(x.h.missed - x.h.hard)}</td><td class="num">${one(x.h.official)}</td><td class="num">${one(x.h.missed)}</td><td class="num">${one(x.h.total)}</td><td class="num">${pct(x.h.missed, x.h.total)}%</td></tr>`)}</tbody></table></div>`;

  const top = items[0];
  const point = reached.length ? `${reached.length} 位學生缺課已達二分之一，要適性輔導。`
    : top?.h.missed ? `沒有人達 1/2；${top.name}${cross ? '平均' : ''}缺課最多（${one(top.h.missed)} 節，${pct(top.h.missed, top.h.total)}%），其中曠課・事假・缺 ${one(top.h.hard)} 節。`
      : '目前沒有缺課。';
  return chartCard({ id: 'mix', ui: app.ui, title: `${title}・缺曠組成`, tabs: [{ key: 'mix', label: '假別組成', body, table, point }] });
}
