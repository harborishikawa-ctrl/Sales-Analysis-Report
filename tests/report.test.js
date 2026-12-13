// 閉店報告・定時報告の計算を、実際の日の数字で確かめるテスト（データファイル不要）
// 使い方: node tests/report.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../closing-report/Code.gs'), 'utf8'), sandbox);
const G = sandbox.module.exports;
let pass = 0;
const eq = (a, e, label) => { assert.strictEqual(a, e, label); pass++; };
const near = (a, e, label) => { assert.ok(Math.abs(a - e) < 0.5, `${label}: ${a} ≠ ${e}`); pass++; };
const has = (text, s, label) => { assert.ok(text.indexOf(s) >= 0, `${label}：「${s}」がありません\n${text}`); pass++; };
const hasNot = (text, s, label) => { assert.ok(text.indexOf(s) < 0, `${label}：「${s}」が入っています`); pass++; };

// 駄目な隣人の設定（設定シートの初期値と同じ）
const rinjin = {
  store: '駄目な隣人', displayName: '駄目な隣人', salesBasis: '税込',
  places: ['金庫（棒金含む）', '食券機の釣り銭'], pays: ['現金', 'クレジット', '電子マネー', 'Uber Eats', 'Rocket Now'],
  outside: ['Uber Eats', 'Rocket Now'], checks: ['営業分析表'], items: ['ぼっかけまぜそば'], refund: true,
  itemGroups: [{ name: 'ラーメン', parts: ['生姜醤油ラーメン', '特製ラーメン', '味玉ラーメン'] }],
  counts: [], inPosDelivery: [], itemUnit: '個', depositLabel: '今日の銀行入金',
};

// ── 12/4（送り直した後の数字）：払戻あり、売上が予算に届かず、人件費は金額では予算内
const r4 = G.computeReport(rinjin, {
  date: '2026-12-04', staff: 'テスト', sales: 126300, refund: 2050, lunchSales: 77500, lunchCust: 54, dinnerCust: 37,
  rep: 36, newc: 41, labor: 42000, cashOut: 5000, deposit: 44000,
  pays: { 現金: 64800, クレジット: 56100, 電子マネー: 5400, 'Uber Eats': 2470 },
  cashPlaces: { '金庫（棒金含む）': 177740, '食券機の釣り銭': 31400 }, reason: '不明', checks: { 営業分析表: true },
  items: { 生姜醤油ラーメン: 30, 特製ラーメン: 13, 味玉ラーメン: 10 },
}, { budget: 150000, laborBudget: 45000, opening: 193870, cumBefore: 301910 });
near(r4.net, 117105.2, '12/4 純売上');
eq(Math.round(r4.cum), 419015, '12/4 月間累計');
eq(r4.cashSales, 64800, '12/4 現金売上（払戻を二重に引かない）');
near(r4.theory, 209670, '12/4 理論現金');
near(r4.diff, -530, '12/4 現金差異');
near(r4.laborTargetRate, 0.3, '12/4 予算の人件費率');
near(r4.laborTarget, 35131.6, '12/4 売上に合わせた目安');
near(r4.laborDiff, -6868.4, '12/4 目安との差');
has(r4.lineText, '人件費率 35.9%（予算 30.0%）', '12/4 LINE');
has(r4.lineText, '売上に対して 約6,900円多い（売上に合わせた目安 35,100円）', '12/4 LINE');
hasNot(r4.lineText, '予算内', '12/4 LINE（金額だけの「予算内」は出さない）');
has(r4.lineText, 'ラーメン 53個', '12/4 ラーメンは合計の1行');

eq(r4.errors.length, 0, '12/4 正しく入れたときはエラーなし');

// ── 12/4（最初に送った数字）：総売上に払戻前の「販売金額」128,350円を入れた → 送信前に止める
const r4bad = G.computeReport(rinjin, {
  date: '2026-12-04', staff: 'テスト', sales: 128350, refund: 2050, lunchSales: 77500, lunchCust: 54, dinnerCust: 37,
  rep: 36, newc: 41, labor: 42000, cashOut: 5000, deposit: 44000, reason: '不明',
  pays: { 現金: 64800, クレジット: 56100, 電子マネー: 5400, 'Uber Eats': 2470 },
  cashPlaces: { '金庫（棒金含む）': 177740, '食券機の釣り銭': 31400 },
}, { budget: 150000, laborBudget: 45000, opening: 193870, cumBefore: 301910 });
eq(r4bad.errors.some((e) => e.indexOf('「販売金額」（払戻の前）を入れていませんか') >= 0), true, '12/4 販売金額を入れたら止める');
eq(r4bad.warnings.some((e) => e.indexOf('ずれています') >= 0), false, '12/4 同じことを注意で二重に出さない');

// 払戻がない日に内訳がずれているときは、今まで通り注意だけ
const rw = G.computeReport(rinjin, { date: '2026-12-06', staff: 'テスト', sales: 100000, pays: { 現金: 50000, クレジット: 48000 },
  cashPlaces: { '金庫（棒金含む）': 100000 }, reason: '不明' }, { budget: 100000, laborBudget: 30000, opening: 50000 });
eq(rw.errors.some((e) => e.indexOf('販売金額') >= 0), false, '払戻なし 販売金額のエラーは出さない');
eq(rw.warnings.some((e) => e.indexOf('ずれています') >= 0), true, '払戻なし ずれの注意は出す');

// ── 12/5：売上は予算に届かないが、人件費率は予算以下
const r5 = G.computeReport(rinjin, {
  date: '2026-12-05', staff: 'テスト', sales: 188250, lunchSales: 93750, lunchCust: 65, dinnerCust: 64, rep: 27, newc: 100,
  labor: 51100, deposit: 109000, pays: { 現金: 104050, クレジット: 72100, 電子マネー: 12100, 'Uber Eats': 12010 },
  cashPlaces: { '金庫（棒金含む）': 172790, '食券機の釣り銭': 31360 }, reason: '不明',
}, { budget: 200000, laborBudget: 60000, opening: 209140, cumBefore: 419015 });
near(r5.net, 182256.8, '12/5 純売上');
eq(Math.round(r5.cum), 601272, '12/5 月間累計');
near(r5.diff, -40, '12/5 現金差異');
has(r5.lineText, '人件費率 28.0%（予算 30.0%）', '12/5 LINE');
has(r5.lineText, '売上に対して 約3,600円の余裕（売上に合わせた目安 54,700円）', '12/5 LINE');

// ── 鰻川田：入力は税抜（総売上・ランチ・定時報告とも、ダイニーの税抜の数字）、出力も税抜
const kawata = { store: '鰻川田', displayName: '鰻 川田', salesBasis: '税抜', places: ['実現金在高'],
  pays: ['現金', 'クレジットカード', 'PayPay', 'QRコード決済（PayPay以外）', '電子マネー', 'デリバリー（UberEats）', 'Rocket Now'],
  outside: [], inPosDelivery: ['デリバリー（UberEats）', 'Rocket Now'], checks: [], items: [], counts: [], itemGroups: [] };
const rk = G.computeReport(kawata, { date: '2026-12-06', staff: 'テスト', sales: 116779, lunchSales: 62107, lunchCust: 20, dinnerCust: 11, labor: 36400,
  pays: { 現金: 26550, クレジットカード: 68040, PayPay: 9700, 'QRコード決済（PayPay以外）': 10430, 電子マネー: 11160, 'Rocket Now': 2530 },
  cashPlaces: { 実現金在高: 295842 }, cashOut: 91 }, { budget: 200000, laborBudget: 50000, opening: 269383 });
eq(rk.net, 116779, '川田 純売上（税抜の入力のまま）');
eq(rk.lunchNet, 62107, '川田 ランチ（税抜の入力のまま）');
eq(rk.dinnerNet, 54672, '川田 ディナー');
near(rk.diff, 0, '川田 現金差異（現金は税込のまま）');
eq(rk.payOk, true, '川田 内訳（税込）と売上（税抜×1.1）の照合');
has(rk.lineText, '■ランチ・ディナー（税抜）', '出力は税抜と書く');
has(rk.lineText, 'ランチ 62,107円', '川田 LINEのランチ');
hasNot(rk.lineText, '総売上（税込）', '税抜入力の店は税込の行を出さない');
const kt = G.computeTeiji(Object.assign({}, kawata, { teijiBasis: '税抜', teijiCounts: [], resvHours: [15, 17], dinnerUnit: 4200, walkin: 0, wage: 1328,
  shareWeekday: G.parseShares('13:20.5,15:30.2,17:35.8,19:68.1,21:97.6'), shareHoliday: G.parseShares('13:23.2,15:27.6,17:27.6,19:70.3,21:94.5') }),
  { date: '2026-12-06', time: 15, holiday: true, sales: 62107, resv: 10, labor: 15000 }, { budget: 200000, laborBudget: 50000 });
eq(kt.forecast, 104100, '川田 定時（税抜）：62,107＋10人×4,200');

// ── 予算がない日は、予算未設定と出す
const r0 = G.computeReport(rinjin, { date: '2026-12-06', staff: 'テスト', sales: 110000, labor: 30000, pays: { 現金: 110000 },
  cashPlaces: { '金庫（棒金含む）': 100000 } }, { budget: null, laborBudget: null, opening: 0 });
has(r0.lineText, '人件費率 ', '予算なし');
has(r0.lineText, '（予算未設定）', '予算なし');

// ── 定時報告：隣人の13時（土日祝 17.6%）、30分遅れの数字のまま入れる
const cfgT = Object.assign({}, rinjin, { teijiBasis: '税込', teijiCounts: [], wage: 1357, decideFrom: 15, pushLine: 90,
  shareWeekday: G.parseShares('13:20.0,15:42.7,17:52.1,19:65.2,21:84.4'), shareHoliday: G.parseShares('13:17.6,15:46.8,17:59.8,19:71.6,21:87.8'), resvHours: [] });
const t = G.computeTeiji(cfgT, { date: '2026-12-06', time: 13, holiday: true, sales: 33500, labor: 10500, cust: 22, rep: 8, newc: 14 },
  { budget: 200000, laborBudget: 60000 });
eq(t.forecast, 173000, '定時 13時の着地見込み');
eq(t.errors.length, 0, '定時 エラーなし');
has(t.action, '人件費の調整は15時の報告で検討', '定時 13時は判断しない');

// ── 着地見込みを出す時間より前は、金額を出さず「予算まであと」だけ（12/13 隣人13時 73,000円の例）
const cfgH = Object.assign({}, cfgT, { forecastFrom: 19 });
const th = G.computeTeiji(cfgH, { date: '2026-12-13', time: 13, holiday: true, sales: 80300, labor: 11900, cust: 58, rep: 49, newc: 3 },
  { budget: 200000, laborBudget: 60000 });
eq(th.forecast, null, '19時より前は着地見込みを出さない');
eq(th.toBudget, 127000, '予算まであと＝予算−今の純売上');
eq(th.toBudgetCust, 101, '今の客単価（1,258.6円）で約101人');
has(th.lineText, '予算まであと：127,000円（今の客単価で約101人）', 'LINEに予算まであと');
hasNot(th.lineText, '着地見込み：', 'LINEに着地見込みの金額を出さない');
has(th.lineText, '着地見込みは19時の報告から出します', '次の一手に出す時間');
const th2 = G.computeTeiji(cfgH, { date: '2026-12-13', time: 19, holiday: true, sales: 150000, labor: 40000, cust: 110, rep: 80, newc: 10 },
  { budget: 200000, laborBudget: 60000 });
has(th2.lineText, '着地見込み：', '19時からは着地見込みを出す');
has(th2.lineText, '予算まであと：63,636円（今の客単価で約52人）', '着地見込みを出す時間も、予算まであと何円・何人を毎回出す');
hasNot(th2.lineText, '売上で合わせるなら', '見込みベースの「売上で合わせるなら」は出さない');
const th3 = G.computeTeiji(cfgH, { date: '2026-12-13', time: 15, holiday: true, sales: 231000, labor: 20000, cust: 150, rep: 100, newc: 10 },
  { budget: 200000, laborBudget: 60000 });
has(th3.lineText, '予算達成：+10,000円', '予算に届いていれば達成と出す');

console.log(`OK：${pass}件`);
