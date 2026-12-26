// 翌月の営業分析表づくり・月別リンクのテスト（スプレッドシートを使わない部分）
// 使い方: TZ=Asia/Tokyo node tests/nextmonth.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), sandbox);
const G = sandbox.module.exports;
// vm の中の Date は別物なので、テストの日付は vm の Date で作る
const VDate = vm.runInContext('Date', sandbox);
global.Date = VDate;

let pass = 0;
const eq = (a, e, label) => { assert.strictEqual(JSON.stringify(a), JSON.stringify(e), label); pass++; }; // vm の中の配列は別物なので JSON で比べる
const ok = (v, label) => { assert.ok(v, label); pass++; };

// ── 月の読み方
eq(G.ymOf('2026/12'), '2026-12', '2026/12');
eq(G.ymOf('2027年1月'), '2027-01', '2027年1月');
eq(G.ymOf(new Date(2027, 0, 1)), '2027-01', '日付');
eq(G.ymOf('（四郎吉）営業分析表2026年12月'), '2026-12', 'ファイル名');
eq(G.ymOf('なし'), '', '読めない');
eq(G.dateSerial(2026, 12, 1), 46357, 'シリアル値（12月の営業分析表の12/1と同じ）');
eq(G.shiftYm('2027-01', -1), '2026-12', '前の月（年またぎ）');
eq(G.shiftYm('2026-12', 1), '2027-01', '次の月（年またぎ）');
eq(G.autoTargetYm('2027-01-04'), '2027-01', '1/4（月）は1月');
eq(G.autoTargetYm('2027-01-01'), '2026-12', '1/1は12月（昨日が12/31）');
eq(G.autoTargetYm('2026-12-28'), '2026-12', '12/28は12月');
eq(G.nextMonthFileName('（四郎吉）営業分析表2026年12月', '2027-01'), '（四郎吉）営業分析表2027年1月', 'ファイル名の年月を変える');
eq(G.nextMonthFileName('営業分析表', '2027-01'), '営業分析表 2027年1月', '年月がない名前');

// ── 月別リンク
const links = G.parseMonthLinks([
  ['月', '店舗', '営業分析表', '本部'],
  ['2026/11', '四郎吉', 'u-shiro-11', ''],
  ['2026/12', '四郎吉', 'u-shiro-12', 'hq-shiro-12'],
  ['2026/12', '駄目な 隣人', 'u-tonari-12', 'hq-tonari-12'],
  ['2027/01', '四郎吉', 'u-shiro-01', ''],
  ['', '鰻川田', 'x', ''],
  ['2027/01', 'ほかの店', 'x', ''],
]);
eq(links.length, 4, '月・店舗が読めない行は飛ばす');
let pick = G.pickMonthLinks(links, '2026-12');
eq(pick[0].cur.analysisUrl, 'u-shiro-12', '12月の四郎吉');
eq(pick[0].prevAnalysisUrl, 'u-shiro-11', '先月（11月）の四郎吉');
eq(pick[1].cur.hqUrl, 'hq-tonari-12', '隣人の本部の報告書');
eq(pick[2].cur, null, '川田はリンクなし');
pick = G.pickMonthLinks(links, '2027-01');
eq(pick[0].cur.hqUrl, '', '1月はOneDrive（本部のリンクが空欄）');
eq(pick[0].prevAnalysisUrl, 'u-shiro-12', '1月の先月は12月');

// ── 営業分析表（12月の形を模したもの：4行目まで見出し、5〜35行目が1日〜31日、36行目が合計）
function analysisSheet(layoutName) {
  const L = G.STORE_LAYOUTS[layoutName];
  const width = 44;
  const values = [], formulas = [];
  for (let r = 0; r < 38; r++) { values.push(new Array(width).fill('')); formulas.push(new Array(width).fill('')); }
  Object.entries(L.headerChecks).forEach(([a1, t]) => { const p = G.parseA1(a1); values[p.row][p.col] = t; });
  const cl = (c) => G.colIndex(c);
  for (let i = 0; i < 31; i++) {
    const r = 4 + i, d = new Date(2026, 11, i + 1), w = d.getDay();
    values[r][0] = d; values[r][1] = '日月火水木金土'[w]; values[r][2] = '土';
    values[r][cl('F')] = w === 5 ? 150000 : (w === 0 || w === 6) ? 200000 : 100000;
    L.clearCols.forEach((c) => { values[r][cl(c)] = c === 'AJ' ? 'メモ' : 1000 + i; });
    formulas[r][cl('G')] = i ? `=F${r + 1}+G${r}` : `=F${r + 1}`;
    values[r][cl('AE')] = values[r][cl('AE')] || 18700; // 隣人・川田の賃料（固定の数字）
  }
  values[35][0] = '合計';
  return { L, values, formulas };
}

for (const name of ['四郎吉', '駄目な隣人', '鰻川田']) {
  const { L, values, formulas } = analysisSheet(name);
  const init = G.buildAnalysisInit(values, formulas, L, '2027-01');
  eq(init.startRow, 4, `${name}：1日は5行目`);
  eq(init.data.length, 31, `${name}：31行`);
  const row1 = init.data[0], row31 = init.data[30];
  eq(row1[0], 46388, `${name}：1行目は2027/1/1（シリアル値。時間帯がずれても前の日にならない）`);
  eq(row1[1], '金', `${name}：1/1は金曜`);
  eq(row1[2], '木', `${name}：前年の1/1（2026）は木曜`);
  eq(row1[G.colIndex('F')], 150000, `${name}：金曜の予算は先月の金曜と同じ`);
  eq(init.data[1][G.colIndex('F')], 200000, `${name}：土曜の予算`);
  eq(init.data[3][G.colIndex('F')], 100000, `${name}：月曜の予算`);
  L.clearCols.forEach((c) => eq(row1[G.colIndex(c)], c === 'AE' && !L.clearCols.includes('AE') ? 18700 : '', `${name}：${c}列を空にする`));
  eq(row1[G.colIndex('G')], '=F5', `${name}：数式はそのまま`);
  eq(init.data[5][G.colIndex('G')], '=F10+G9', `${name}：数式はそのまま（6日）`);
  if (!L.clearCols.includes('AE')) eq(row1[G.colIndex('AE')], 18700, `${name}：固定の数字（賃料）は残す`);
  eq(row31[0], 46418, `${name}：31日`);
  ok(init.notes[0].includes('金150,000'), `${name}：予算の説明`);

  // 2月（28日まで）：29〜31日の行は日付・曜日・予算・入力を空にする
  const feb = G.buildAnalysisInit(values, formulas, L, '2027-02');
  eq(feb.data[27][0], G.dateSerial(2027, 2, 28), `${name}：2/28`);
  eq([feb.data[28][0], feb.data[28][1], feb.data[28][2], feb.data[28][G.colIndex('F')]], ['', '', '', ''], `${name}：2月の29日の行は空`);
}

// 合計の行がずれていたら止める
{
  const { L, values, formulas } = analysisSheet('四郎吉');
  values[35][0] = '';
  assert.throws(() => G.buildAnalysisInit(values, formulas, L, '2027-01'), /合計/); pass++;
}
// 2月のファイル（29〜31日の行の日付が空）から3月を作れる
{
  const { L, values, formulas } = analysisSheet('鰻川田');
  const feb = G.buildAnalysisInit(values, formulas, L, '2027-02');
  // スプレッドシートから読むと、日付の書式のセルは Date になる
  feb.data.forEach((row, i) => { values[4 + i] = row.map((v, c) => (c === 0 && typeof v === 'number' ? new Date(2027, 1, i + 1) : typeof v === 'string' && v.startsWith('=') ? '' : v)); });
  const mar = G.buildAnalysisInit(values, formulas, L, '2027-03');
  eq(mar.data[30][0], G.dateSerial(2027, 3, 31), '2月のファイルから作った3月に31日がある');
  eq(mar.data[30][G.colIndex('F')], 100000, '3/31（水）は水曜の予算');
}

// ── 仕入シート（6行目まで見出し、7〜37行目が日別、38行目が「前月棚」）
{
  const values = [], formulas = [];
  for (let r = 0; r < 40; r++) { values.push(new Array(12).fill('')); formulas.push(new Array(12).fill('')); }
  values[5] = ['取引先', '', '丸食', 'マルモト', '', '', '', '', '', '', '', ''];
  for (let i = 0; i < 31; i++) {
    const r = 6 + i;
    values[r][0] = new Date(2026, 11, i + 1); values[r][1] = '火';
    values[r][2] = 5000; values[r][3] = 'メモ';
    formulas[r][9] = `=SUM(C${r + 1}:H${r + 1})`;
  }
  values[37][0] = '前月棚'; values[37][2] = 99;
  const b = G.buildPurchaseInit(values, formulas, '2027-01');
  eq(b.startRow, 6, '仕入：7行目から');
  eq(b.data[0][0], 46388, '仕入：1/1');
  eq(b.data[0][1], '金', '仕入：曜日');
  eq([b.data[0][2], b.data[0][3]], ['', ''], '仕入：金額・メモを空にする');
  eq(b.data[0][9], '=SUM(C7:H7)', '仕入：数式はそのまま');
  eq(b.data.length, 31, '仕入：「前月棚」の行には触れない');
}

// ── 棚卸：個数（E列）だけ空にする
{
  const values = [['業者', '商品名', '単価', '単位', '個数', '金額', '', '区分'],
    ['A', 'キャベツ', 180, '個', 3, 540, '', '食材'],
    ['', 'レモン', 78, '個', '', 0, '', '食材'],
    ['', 'おしぼり', 10, '袋', 5, 50, '', '消耗品'],
    ['', '合計', '', '', '', 590, '', '']];
  const formulas = values.map(() => new Array(8).fill(''));
  formulas[1][5] = '=C2*E2'; formulas[2][5] = '=C3*E3'; formulas[3][5] = '=C4*E4'; formulas[4][5] = '=SUM(F2:F4)';
  eq(G.buildInventoryClear(values, formulas), [1, 3], '棚卸：個数が入っている行だけ（合計の行より上）');
}

// ── 月初の現金差異の式
eq(G.replaceMonthStartCash('=AE5-(143111 +AD5)+AF5', 152300), '=AE5-(152300 +AD5)+AF5', '前月末のレジ現金を差し替える');
eq(G.replaceMonthStartCash('=AE5-(AE4+AD5)+AF5', 1), null, '形が違う式は直さない');

// ── 予算：曜日ごとにいちばん多い金額
eq(G.budgetByWeekday([[new Date(2026, 11, 7), 100000], [new Date(2026, 11, 14), 100000], [new Date(2026, 11, 21), 120000]], 0, 1), { 1: 100000 }, '月曜は100,000');



// ── 閉店報告：その日の月の営業分析表のリンク
{
  const sb = { module: { exports: {} }, console, Utilities: { formatDate: (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }, Session: { getScriptTimeZone: () => 'Asia/Tokyo' } };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../closing-report/Code.gs'), 'utf8'), sb);
  const C = sb.module.exports;
  const rows = C.parseMonthLinkRows([['月', '店舗', 'リンク'], ['2026/12', '四郎吉', 'u12'], ["2027/01", '四郎吉', 'u01'], ['2027/01', '駄目な 隣人', 't01'], ['2027/01', '鰻川田', '']]);
  eq(rows.length, 3, '閉店報告：リンクが空の行は飛ばす');
  eq(C.pickAnalysisUrl(rows, '四郎吉', '2026-12-31', 'old'), 'u12', '12/31は12月のリンク');
  eq(C.pickAnalysisUrl(rows, '四郎吉', '2027-01-01', 'old'), 'u01', '1/1は1月のリンク');
  eq(C.pickAnalysisUrl(rows, '鰻川田', '2027-01-01', 'old'), 'old', '「月別リンク」にない店舗は「設定」のリンク');
  eq(C.pickAnalysisUrl(rows, '駄目な隣人', '2027-01-05', ''), 't01', '店舗名の空白は無視');
  eq(C.budgetSources(rows, '四郎吉', 'old'), ['old', 'u12', 'u01'], '予算：「設定」＋月別リンクの月すべて');
  eq(C.budgetSources(rows, '四郎吉', 'u12'), ['u12', 'u01'], '予算：同じリンクは1回');
  eq(C.budgetSources(rows, '鰻川田', 'old'), ['old'], '予算：「月別リンク」にない店舗は「設定」のリンク');
  eq(C.budgetSources(rows, '鰻川田', ''), [], '予算：リンクがなければ取り込まない');
}
console.log(`翌月の営業分析表のテスト：${pass}件 すべてOK`);
