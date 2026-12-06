// 閉店報告ツールの計算を確かめるテスト。
// ① 旧「現金管理表」（10月）を取り込んで計算し直すと、元の表の理論現金合計・現金差異と一致するか
// ② 11/6の3店舗の閉店報告の数字で、純売上・達成率・現金差異・LINE文章が正しいか
// 使い方: node tests/closing.test.js <現金管理表のJSON>
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../closing-report/Code.gs'), 'utf8'), sandbox);
const G = sandbox.module.exports;
const DateCtor = vm.runInContext('Date', sandbox);
const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let pass = 0;
const eq = (a, e, label) => { assert.strictEqual(a, e, label); pass++; };
const near = (a, e, label) => { assert.ok(Math.abs(a - e) < 0.5, `${label}: ${a} ≠ ${e}`); pass++; };

// ① 旧現金管理表の取り込み
const raw = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const toDates = (rows) => rows.map((r) => r.map((v) => (v && v.__date ? new DateCtor(v.__date + 'T00:00:00') : v)));
const sheetOf = { '四郎吉': 'とんかつ四郎吉', '駄目な隣人': '駄目な隣人', '鰻川田': '鰻川田' };
for (const st of G.STORES) {
  const s = raw[sheetOf[st]];
  const values = toDates(s.values);
  const conv = G.convertOldCashSheet(values, s.formulas, st, dateKey);
  const recs = G.recomputeCashChain(conv.records, conv.initialOpening);
  let checked = 0;
  for (const r of recs) {
    const row = values.find((v) => v[0] instanceof DateCtor && dateKey(v[0]) === r.date);
    const K = row[10], M = row[12];
    if (typeof K === 'number') { near(r.theory, K, `${st} ${r.date} 理論現金`); checked++; }
    if (typeof M === 'number') near(r.diff, M, `${st} ${r.date} 現金差異`);
  }
  console.log(`  ${st}：${recs.length}日分を取り込み、${checked}日分の理論現金・差異が元の表と一致`);
}

// ② 11/6の閉店報告
const cfg = (o) => Object.assign({ pays: [], outside: [], places: [], checks: [], items: [], weather: 'なし', salesBasis: '税抜' }, o);
// 四郎吉
let c = cfg({ store: '四郎吉', displayName: 'とんかつ四郎吉', pays: ['現金', 'クレジット', 'PayPay', 'Uber Eats', 'Rocket Now'], places: ['レジ', '金庫'], checks: ['Square', 'PayPay', '営業分析表'], items: ['サーモンひつまぶし'], lunchTime: '11:00〜15:00', dinnerTime: '15:00〜22:00' });
let r = G.computeReport(c, { date: '2026-11-06', staff: 'テスト', sales: 92741, lunchSales: 54426, lunchCust: 27, dinnerCust: 21, rep: 6, newc: 26, labor: 33600,
  pays: { 現金: 27590, クレジット: 55130, PayPay: 17800, 'Rocket Now': 1480 }, cashPlaces: { レジ: 30000, 金庫: 132559 }, checks: { Square: true, PayPay: true, 営業分析表: true }, items: { サーモンひつまぶし: 1 } },
  { budget: 180000, laborBudget: 40500, cumBefore: 645228, monthBudget: 4120000, opening: 134969 });
eq(Math.round(r.net), 92741, '四郎吉 純売上'); eq(Math.round(r.dinnerNet), 38315, '四郎吉 ディナー'); eq(r.unknown, 16, '四郎吉 不明');
eq(Math.round(r.cum), 737969, '四郎吉 月間累計'); eq(r.counted, 162559, '四郎吉 数えた現金'); eq(Math.round(r.diff), 0, '四郎吉 差異');
eq(r.payOk, true, '四郎吉 内訳と売上'); eq(r.errors.length, 0, '四郎吉 エラーなし');
eq(r.lineText.includes('達成率51.5%') && r.lineText.includes('人件費率 36.2%（予算 22.5%）') && r.lineText.includes('売上に対して 約12,700円多い'), true, '四郎吉 LINE文章（人件費は売上に合わせた目安と比べる）');
eq(r.lineText.split('\n')[1].startsWith('担当：'), true, 'LINE文章の2行目は担当者');
eq(r.lineText.includes('\n\n■売上\n'), true, 'LINE文章は項目ごとに空行で区切る');
// 駄目な隣人（税込入力）
c = cfg({ store: '駄目な隣人', salesBasis: '税込', pays: ['現金', 'クレジット', '電子マネー', 'Uber Eats', 'Rocket Now'], places: ['金庫（棒金含む）', '食券機の釣り銭'] });
r = G.computeReport(c, { date: '2026-11-06', staff: 'テスト', sales: 136300, lunchSales: 76700, lunchCust: 63, dinnerCust: 49, rep: 24, newc: 42, labor: 42700,
  pays: { 現金: 56000, クレジット: 75850, 電子マネー: 4450 }, cashPlaces: { '金庫（棒金含む）': 177786, '食券機の釣り銭': 31110 } },
  { budget: 120000, laborBudget: 37800, cumBefore: 507702, monthBudget: 3380000, opening: 152896 });
near(r.net, 123909.09, '隣人 純売上（税抜）'); eq(Math.round(r.ach * 1000) / 10, 103.3, '隣人 達成率（税抜）');
eq(Math.round(r.laborRate * 1000) / 10, 34.5, '隣人 人件費率（税抜）'); eq(r.unknown, 46, '隣人 不明（自動）');
eq(r.counted, 208896, '隣人 現金合計'); eq(r.payOk, true, '隣人 内訳と売上');
// レジを通らないデリバリーを売上に足す計算（設定6行目に入れた場合。店舗名はテスト用）
c = cfg({ store: '鰻川田', displayName: '鰻 川田', pays: ['現金', 'クレジット', 'PayPay', '電子マネー', 'QRコード決済', 'Uber Eats', 'Rocket Now'], outside: ['Uber Eats'], places: ['レジ', '金庫'], weather: 'あり' });
r = G.computeReport(c, { date: '2026-11-06', staff: 'テスト', sales: 163986, lunchSales: 14182, lunchCust: 4, dinnerCust: 28, rep: 3, newc: 29, labor: 36400,
  pays: { 現金: 43670, クレジット: 108340, PayPay: 28370, 'Uber Eats': 14260 }, cashPlaces: { レジ: 50000, 金庫: 50000 }, weather: '晴れ', event: 'なし' },
  { budget: 120000, laborBudget: 32400, cumBefore: 399690, monthBudget: 3380000, opening: 56330 });
eq(Math.round(r.net), 177190, '川田 純売上（Uber込み）'); eq(Math.round(r.dinnerNet), 163008, '川田 ディナー（Uber込み）');
eq(r.payOk, true, '川田 内訳（レジ分）と売上'); eq(Math.round(r.laborDiff), 11441, '川田 人件費（売上に合わせた目安との差）');
eq(r.lineText.includes('うちデリバリー（税抜） Uber Eats 13,204円') && r.lineText.includes('天気：晴れ'), true, '川田 LINE文章');
// 差異があって理由がないと送信できない
r = G.computeReport(c, { date: '2026-11-06', staff: 'テスト', sales: 163986, lunchSales: 14182, lunchCust: 4, dinnerCust: 28, pays: { 現金: 43670 }, cashPlaces: { レジ: 50000, 金庫: 49000 } },
  { budget: 120000, laborBudget: 32400, cumBefore: 0, opening: 56330 });
eq(r.errors.some((e) => e.includes('理由')), true, '差異があれば理由が必須');
// 前日の現金がないときは差異を出さず、警告だけ
r = G.computeReport(c, { date: '2026-11-06', staff: 'テスト', sales: 1000, pays: { 現金: 1100 }, cashPlaces: { レジ: 1000 } }, { budget: 1000, opening: null });
eq(r.hasOpening, false, '前日なし'); eq(r.warnings.some((w) => w.includes('前日')), true, '前日なしの警告');

// 未入力の日・月間累計
const recs = [{ date: '2026-11-01', net: 100 }, { date: '2026-11-02', net: 200 }, { date: '2026-11-04', net: 300 }, { date: '2026-10-31', net: 999 }];
eq(G.missingDays(recs, '2026-11-05').join(','), '2026-11-03', '未入力の日');
eq(G.monthCumBefore(recs, '2026-11-04'), 300, '月間累計（前月は含めない）');

// 社長共有用の月の表
const mrecs = G.recomputeCashChain([
  { date: '2026-11-01', staff: 'A', grossInput: 1000, cashSales: 400, counted: 10400, memo: 'm' },
  { date: '2026-11-03', staff: 'B', grossInput: 2000, cashSales: 500, deposit: 5000, counted: 5800, reason: '数え間違い' },
], 10000);
const mt = G.buildMonthlyRows(mrecs, '2026-11');
eq(mt.rows.length, 30, '11月は30行');
eq(mt.rows[0][0], '2026-11-01', '1行目は1日'); eq(mt.rows[1][1], '', '記録のない日は空欄');
eq(mt.rows[2][6], 10400, '3日の開店現金＝1日の実際現金'); eq(mt.rows[2][12], -100, '3日の差異'); eq(mt.rows[2][13], '数え間違い', '差異の理由');
eq(mt.total[0], '月間合計', '合計の見出し'); eq(mt.total[2], 3000, '総売上の合計'); eq(mt.total[3], 900, '現金売上の合計');
eq(mt.total[4], 2100, '現金以外の合計'); eq(mt.total[8], 5000, '銀行入金の合計'); eq(mt.total[12], -100, '差異の合計'); eq(mt.total[11], '', '実際現金は合計しない');
eq(G.buildMonthlyRows([], '2027-02').rows.length, 28, '2月は28行');

// 営業分析表のリンク・大きな差異の警告
c = cfg({ store: '鰻川田', displayName: '鰻 川田', pays: ['現金'], places: ['レジ', '金庫'], analysisUrl: 'https://example.com/x' });
r = G.computeReport(c, { date: '2026-11-08', staff: 'テスト', sales: 40000, pays: { 現金: 40090 }, cashOut: 810, cashPlaces: { レジ: 259340 } }, { budget: 1000, opening: 260908 });
eq(r.lineText.split('\n').pop(), '営業分析表：https://example.com/x', 'LINE文章の最後に営業分析表のリンク');
eq(r.bigDiff, true, '差異が1万円以上なら警告'); eq(r.warnings.some((w) => w.includes('開店時の現金')), true, '警告の文章');
r = G.computeReport(c, { date: '2026-11-08', staff: 'テスト', sales: 40000, pays: { 現金: 40090 }, cashOut: 810, cashPlaces: { レジ: 298620 } }, { budget: 1000, opening: 259340 });
eq(r.bigDiff, false, '差異0なら警告なし'); eq(Math.round(r.diff), 0, '11/8の川田は差異0');
c = cfg({ pays: ['現金'], places: ['レジ', '金庫'] });
eq(G.computeReport(c, { sales: 1, pays: {}, cashPlaces: { レジ: 1 } }, { opening: 1 }).lineText.includes('営業分析表'), false, 'リンクがなければ行を出さない');

// シートで直した記録を入力画面に反映
let mg = G.mergeRecordIntoInput({ pays: { 現金: 45500 }, cashOut: '', deposit: 200000, cashPlaces: { レジ: 50000, 金庫: 210908 }, staff: 'A' },
  { cashSales: 45500, cashOut: 568, deposit: 200000, otherIn: '', counted: 259340, place1: 50000, place2: 210908 }, ['レジ', '金庫']);
eq(mg.edited, true, 'シートで直した日は edited'); eq(mg.input.cashOut, 568, '現金支出をシートの値に');
eq(mg.input.cashPlaces['レジ'] + mg.input.cashPlaces['金庫'], 259340, '数えた現金の合計をシートの値に'); eq(mg.input.cashPlaces['レジ'], 48432, '内訳が合わなければ最初の場所（レジ）で調整');
eq(mg.input.staff, 'A', 'ほかの入力はそのまま');
mg = G.mergeRecordIntoInput({ pays: { 現金: 100 }, cashPlaces: { レジ: 60, 金庫: 40 } }, { cashSales: 100, counted: 100, place1: 60, place2: 40 }, ['レジ', '金庫']);
eq(mg.edited, false, '直していなければ edited=false');

// 払戻（駄目な隣人 11/13 の数字）：売上は払戻後、売上内訳は払戻前、現金売上は払戻を引く
c = cfg({ store: '駄目な隣人', salesBasis: '税込', refund: true, pays: ['現金', 'クレジット', '電子マネー', 'Uber Eats', 'Rocket Now'], outside: ['Uber Eats', 'Rocket Now'], places: ['金庫（棒金含む）', '食券機の釣り銭'] });
r = G.computeReport(c, { date: '2026-11-13', staff: '駒田', sales: 118100, refund: 1200, cashOut: 3163, pays: { 現金: 68700, クレジット: 50600, 'Uber Eats': 2336 },
  cashPlaces: { '金庫（棒金含む）': 495481, '食券機の釣り銭': 21340 }, reason: '原因確認中' }, { budget: 120000, opening: 454384 });
eq(r.cashSales, 67500, '払戻を引いた現金売上'); eq(Math.round(r.diff), -1900, '11/13の差異（払戻・買い物を直した後）');
eq(r.payOk, true, '払戻を引くと売上内訳と売上が合う'); near(r.net, 109527, '11/13 純売上（食券機÷1.1＋Uber÷1.08）');
eq(r.lineText.includes('払戻 −1,200円（現金売上は 67,500円）'), true, 'LINE文章に払戻');
r = G.computeReport(Object.assign({}, c, { refund: false }), { sales: 118100, refund: 1200, pays: { 現金: 68700, クレジット: 50600 }, cashPlaces: { '金庫（棒金含む）': 1 } }, { opening: 1 });
eq(r.cashSales, 68700, '払戻の欄がない店舗は払戻を使わない');
eq(G.computeReport(c, { sales: 100, refund: 500, pays: { 現金: 100 }, cashPlaces: { '金庫（棒金含む）': 1 } }, { opening: 1 }).errors.some((e) => e.includes('払戻')), true, '払戻が現金より多ければエラー');
mg = G.mergeRecordIntoInput({ pays: { 現金: 68700 }, refund: 1200, cashPlaces: { '金庫（棒金含む）': 495481, '食券機の釣り銭': 21340 } },
  { cashSales: 67500, counted: 516821, place1: 495481, place2: 21340 }, ['金庫（棒金含む）', '食券機の釣り銭']);
eq(mg.edited, false, '払戻がある日も、記録の現金売上（払戻後）と入力が合えば edited=false'); eq(mg.input.pays['現金'], 68700, '現金は払戻前のまま');
mg = G.mergeRecordIntoInput({ pays: { 現金: 68700 }, refund: 1200, cashPlaces: {} }, { cashSales: 67000 }, []);
eq(mg.input.pays['現金'], 68200, 'シートで現金売上を直したら、払戻前の現金に戻して反映');

console.log(`OK: ${pass}件のテストに合格しました`);
