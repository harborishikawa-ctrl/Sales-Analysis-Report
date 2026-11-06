// 駄目な隣人・鰻川田の営業分析表（2026年11月）で、集計と入力チェックを確かめるテスト。
// 期待値は Code.gs とは別に、Python（openpyxl）で営業分析表から直接計算した値。
// 使い方: node tests/stores.test.js <隣人のJSON> <川田のJSON>
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), sandbox);
const G = sandbox.module.exports;
const DateCtor = vm.runInContext('Date', sandbox);
const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

let pass = 0;
const eq = (a, e, label) => { assert.strictEqual(a, e, label); pass++; };

function load(file, storeName) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const toDates = (rows) => rows.map((r) => r.map((v) => (v && v.__date ? new DateCtor(v.__date + 'T00:00:00') : v)));
  const sheet = (n) => ({ values: toDates(raw[n].values), formulas: raw[n].formulas });
  const { layout } = G.findLayout(storeName);
  const a = sheet('営業分析表');
  const parsed = G.parseAnalysis(a.values, a.formulas, layout, dateKey);
  assert.strictEqual(parsed.errors.length, 0, parsed.errors.join('\n'));
  const purchaseByDate = {};
  for (const n of layout.purchaseSheets) {
    const r = G.parsePurchaseSheet(sheet(n).values, dateKey);
    assert.ok(!r.error, `${storeName} ${n}: ${r.error}`);
    for (const [k, v] of Object.entries(r.byDate)) purchaseByDate[k] = (purchaseByDate[k] || 0) + v;
  }
  const issues = G.checkDays(parsed.days, purchaseByDate, layout, { prevLastRegister: 100000 })
    .concat(G.checkFormulaColumns('営業分析表', a.values, a.formulas, parsed.days.map((d) => d.row), layout.formulaCheckCols));
  return { layout, parsed, purchaseByDate, issues };
}

// ── 駄目な隣人（税込入力 → 税抜換算、テイクアウトはディナーに含める）
let s = load(process.argv[2], '駄目な隣人');
eq(G.findLayout('駄目な 隣人').key, '駄目な隣人', '店舗名の空白は無視');
eq(s.parsed.days.length, 30, '隣人：日数');
eq(s.parsed.prevInventory, 179610, '隣人：前月棚卸');
let g = G.aggregate(s.parsed.days, s.purchaseByDate, '2026-11-01', '2026-11-08', s.layout);
eq(g.values.periodBudget, 910000, '隣人：期間予算');
eq(g.values.periodSales, 507702, '隣人：期間売上（税抜）');
eq(g.values.lunchSales, 246777, '隣人：ランチ（税抜）');
eq(g.values.dinnerSales, 260925, '隣人：ディナー＋テイク（税抜）');
eq(g.values.lunchCust, 227, '隣人：ランチ客数');
eq(g.values.dinnerCust, 205, '隣人：ディナー客数');
eq(g.period.labor, 219800, '隣人：人件費');
eq(g.period.purchase, 94261, '隣人：仕入（小口除く）');
eq(g.values.periodPurchaseRate, Math.round(94261 / 507701.8182 * 10000) / 10000, '隣人：仕入れ率');
eq(s.issues.some((x) => x.cell.startsWith('AG') && x.msg.includes('現金')), false, '隣人：現金管理の列がないので現金チェックはしない');
eq(s.issues.some((x) => x.msg.includes('ランチ・ディナーなどの合計')), false, '隣人：税抜換算した売上が日計(税抜)と一致');
console.log('隣人の確認事項:'); s.issues.forEach((x) => console.log(`  - [${x.cell}] ${x.msg}`));

// ── 鰻川田（四郎吉と同じ列、現金管理なし）
s = load(process.argv[3], '鰻 川田');
eq(s.parsed.prevInventory, 740964, '川田：前月棚卸');
g = G.aggregate(s.parsed.days, s.purchaseByDate, '2026-11-01', '2026-11-08', s.layout);
eq(g.values.periodBudget, 910000, '川田：期間予算');
eq(g.values.periodSales, 341265, '川田：期間売上');
eq(g.values.lunchSales, 171604, '川田：ランチ');
eq(g.values.dinnerSales, 169661, '川田：ディナー');
eq(g.values.lunchCust + g.values.dinnerCust, 83, '川田：客数');
eq(g.period.labor, 255500, '川田：人件費');
eq(g.period.purchase, 210691, '川田：仕入（小口除く）');
console.log('川田の確認事項:'); s.issues.forEach((x) => console.log(`  - [${x.cell}] ${x.msg}`));

console.log(`OK: ${pass}件のテストに合格しました`);

// loadAnalysis と同じ流れ：現金管理の列がない店舗で、月初の現金差異チェックがエラーにならないこと
for (const name of ['駄目な隣人', '鰻川田']) {
  const { layout } = G.findLayout(name);
  eq(G.colIndex(layout.cols.cashDiff), -1, `${name}：現金差異の列なし`);
  eq(G.checkMonthStartCash({ key: '2026-11-01', row: 5, register: 1, cashDiff: 5 }, '', 100, layout).length, 0, `${name}：月初チェックは行わない`);
}
console.log(`OK: 現金列なしの店舗（合計 ${pass}件）`);
