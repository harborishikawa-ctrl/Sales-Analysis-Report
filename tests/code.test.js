// Code.gs の計算ロジックを、実際の営業分析表（JSONに書き出したもの）で確かめるテスト。
// 使い方: node tests/code.test.js <営業分析表のJSON>
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const code = fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8');
const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
vm.runInContext(code, sandbox);
const G = sandbox.module.exports;

const raw = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const DateCtor = vm.runInContext('Date', sandbox); // Code.gs 側と同じ Date で作る
const toDates = (rows) => rows.map((r) => r.map((v) => (v && v.__date ? new DateCtor(v.__date + 'T00:00:00') : v)));
const sheet = (n) => ({ values: toDates(raw[n].values), formulas: raw[n].formulas });
const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const layout = G.STORE_LAYOUTS['四郎吉'];
const a = sheet('営業分析表');
const parsed = G.parseAnalysis(a.values, a.formulas, layout, dateKey);
assert.strictEqual(parsed.errors.length, 0, parsed.errors.join("\n"));
assert.strictEqual(parsed.days.length, 31);
assert.strictEqual(parsed.prevInventory, 296552);

const purchaseByDate = {};
let purchaseTotal = 0;
for (const n of layout.purchaseSheets) {
  const r = G.parsePurchaseSheet(sheet(n).values, dateKey);
  assert.ok(!r.error, n + ': ' + r.error);
  for (const [k, v] of Object.entries(r.byDate)) { purchaseByDate[k] = (purchaseByDate[k] || 0) + v; purchaseTotal += v; }
}
assert.strictEqual(purchaseTotal, 1303566); // 消耗品 203,428 + FOOD 1,072,851 + DRINK 27,287

let pass = 0;
const eq = (actual, expected, label) => { assert.strictEqual(actual, expected, label); pass++; };

// 1週目（10/1〜10/4）
let g = G.aggregate(parsed.days, purchaseByDate, '2026-10-01', '2026-10-04');
eq(g.period.days, 4, '日数');
eq(g.values.periodBudget, 650000, '期間予算');
eq(g.values.periodSales, 597346, '期間売上');
eq(g.values.periodPurchaseRate, Math.round(116555 / 597346 * 10000) / 10000, '期間仕入れ率');
eq(g.values.periodLaborRate, Math.round(165450 / 597346 * 10000) / 10000, '期間人件費率');
eq(g.values.lunchSales, 334990, 'ランチ売上'); eq(g.values.lunchCust, 172, 'ランチ客数');
eq(g.values.dinnerSales, 262356, 'ディナー売上'); eq(g.values.dinnerCust, 126, 'ディナー客数');

// 4週目（10/19〜10/25）と累計
g = G.aggregate(parsed.days, purchaseByDate, '2026-10-19', '2026-10-25');
eq(g.values.periodSales, 1003776, '4週目 売上');
eq(g.values.periodPurchaseRate, Math.round(227072 / 1003776 * 10000) / 10000, '4週目 仕入れ率');
eq(g.cumulative.sales, 3495761, '累計売上');
eq(g.cumulative.purchase, 938070, '累計仕入');
eq(g.values.cumPurchaseRate, Math.round(938070 / 3495761 * 10000) / 10000, '累計仕入れ率');

// 期間を自由に指定（5日間）
g = G.aggregate(parsed.days, purchaseByDate, '2026-10-27', '2026-10-31');
eq(g.period.days, 5, '5日間の指定');
eq(g.values.periodSales, 104567 + 118864 + 92297 + 50946 + 154956, '5日間の売上');

// 月全体
g = G.aggregate(parsed.days, purchaseByDate, '2026-10-01', '2026-10-31');
eq(g.values.periodSales, 4139210, '月の売上');
eq(g.period.labor, 1172800, '月の人件費');
eq(g.values.periodPurchaseRate, 0.3149, '月の仕入れ率');

// 1週目用
const m = G.monthFigures(parsed.days);
eq(m.monthBudget, 4250000, '今月予算');
eq(m.prevYearMonthSales, null, '前年同月（空欄）');

// 先月分として使う場合（10月を「先月」とみなす）
const inv = G.parseInventory(sheet('棚卸').values, sheet('棚卸').formulas);
eq(Math.round(inv.total), 264511, '棚卸（単価×個数で再計算）');
eq(Math.round(inv.sheetTotal), 266891, '棚卸（シート上の合計）');
const pm = G.prevMonthFigures(parsed.days, purchaseByDate, parsed.prevInventory, inv.total);
eq(pm.prevMonthCostRate, Math.round((296552 + 1303566 - inv.total) / 4139210 * 10000) / 10000, '先月の実際原価率');
eq(pm.prevMonthLunchUnit, 1912, '先月客単価ランチ');
eq(pm.prevMonthDinnerUnit, 2040, '先月客単価ディナー');
eq(pm.prevMonthAvgUnit, 1974, '先月客単価平均');

// 期間のチェック
eq(G.validatePeriod('2026-10-26', '2026-11-01', parsed.days).length > 0, true, '月またぎは止める');
eq(G.validatePeriod('2026-10-05', '2026-10-01', parsed.days).length > 0, true, '開始日＞終了日は止める');
eq(G.validatePeriod('2026-11-02', '2026-11-08', parsed.days).length > 0, true, '別の月のファイルは止める');
eq(G.validatePeriod('2026-10-26', '2026-10-31', parsed.days).length, 0, '正しい期間は通る');

// 入力チェック：これまでに見つけた誤りをすべて検出できるか
const rows = parsed.days.map((d) => d.row);
const issues = []
  .concat(G.checkFormulaColumns('営業分析表', a.values, a.formulas, rows, layout.formulaCheckCols))
  .concat(G.checkDays(parsed.days, purchaseByDate, layout));
const s = sheet('仕入管理表');
const sRows = []; s.values.forEach((r, i) => { if (r[0] instanceof DateCtor) sRows.push(i + 1); });
issues.push(...G.checkFormulaColumns('仕入管理表', s.values, s.formulas, sRows, layout.purchaseSummaryCheckCols));
issues.push(...G.findErrorCells('仕入管理表', s.values, sRows[0], sRows[sRows.length - 1] + 1));
issues.push(...inv.issues);
const has = (sheetName, cell, text) => issues.some((x) => x.sheet === sheetName && x.cell === cell && (!text || x.msg.includes(text)));
const expectFound = [
  ['営業分析表', 'Z5', '数式が入っていません'], ['営業分析表', 'Z11', '数式が入っていません'], ['営業分析表', 'Z28', '数式が入っていません'],
  ['営業分析表', 'W5', '別の行を参照'], ['営業分析表', 'AG16', '数式が入っていません'],
  ['営業分析表', 'AG19', '−117,000'], ['営業分析表', 'AG27', '+290,000'], ['営業分析表', 'AG28', '−290,000'],
  ['営業分析表', 'AJ12', '理由'], ['営業分析表', 'U列', '時間数'],
  ['仕入管理表', 'D13', '数式が入っていません'], ['仕入管理表', 'D29', '数式が入っていません'], ['仕入管理表', 'E30', '他の行と違う数式'],
  ['棚卸', 'F57'], ['棚卸', 'F66'], ['棚卸', 'F67'], ['棚卸', 'C45', '仮の単価'],
];
for (const [sh, cell, text] of expectFound) eq(has(sh, cell, text), true, `検出：${sh} ${cell} ${text || ''}`);
// 仕入（Z列）とシート合計のずれ：10/1, 10/7, 10/23, 10/24 の4日
const zMismatch = issues.filter((x) => x.cell.startsWith('Z') && x.msg.includes('FOOD・DRINK・消耗品シートの合計')).map((x) => x.cell);
eq(JSON.stringify(zMismatch), JSON.stringify(['Z5', 'Z11', 'Z27', 'Z28']), '仕入のずれの日');

console.log(`OK: ${pass}件のテストに合格しました（確認事項 ${issues.length}件を検出）`);
issues.forEach((x) => console.log(`  - [${x.sheet} ${x.cell}] ${x.msg}`));

// 月初の現金差異：前月末のレジ現金の更新忘れを検出できるか
// 10月の式は 326926 を使っている。先月末が 326,926 なら問題なし、別の金額なら知らせる
const first = parsed.days[0];
const firstFormula = a.formulas[first.row - 1][G.colIndex(layout.cols.cashDiff)];
eq(G.checkMonthStartCash(first, firstFormula, 326926, layout).length, 0, '月初：正しい前月末なら知らせない');
const ms = G.checkMonthStartCash(first, firstFormula, 143111, layout);
eq(ms.length, 1, '月初：前月末が違えば知らせる');
eq(ms[0].msg.includes('326,926円') && ms[0].msg.includes('143,111円'), true, '月初：使っている数字と正しい数字を表示');
// 前月末が分かるとき、1日の差異は計算し直す（326,926 なら差異0 → 大きな差異は出ない）
const withPrev = G.checkDays(parsed.days, purchaseByDate, layout, { prevLastRegister: 326926 });
eq(withPrev.some((x) => x.cell === 'AG5'), false, '月初：正しい前月末なら1日の差異は出ない');
console.log(`OK: 月初の現金差異チェック（合計 ${pass}件）`);
