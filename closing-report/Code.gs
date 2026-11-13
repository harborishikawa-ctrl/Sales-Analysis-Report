/**
 * 閉店報告ツール（3店舗共通）
 *
 * スタッフがスマホの入力画面で閉店時の数字を入れると、
 *  ① 記録用スプレッドシート（現金管理表と同じ列＋閉店報告の項目）に1日1行で保存し、
 *  ② LINEに貼る文章を作る。
 *
 * 現金の計算は「現金管理表」と同じ：
 *   理論現金合計 = 開店現金合計 + 現金売上 + その他現金入金 − 現金支出 − 銀行入金
 *   現金差異     = 実際現金合計 − 理論現金合計
 *   開店現金合計 = 前の記録日の実際現金合計（手入力で上書きした日はその値）
 *
 * 暗証番号・リンクなどはコードに書かず、「設定」シートで管理する。
 */

const STORES = ['四郎吉', '駄目な隣人', '鰻川田'];
const SHEET_SETTINGS = '設定';
const SHEET_BUDGET = '予算';
const REC_PREFIX = '記録_';
const TAX_STORE = 1.1;     // 店内の税率
const TAX_DELIVERY = 1.08; // デリバリー（軽減税率）

// 記録シートの列（左側は現金管理表と同じ並び）
const REC_COLS = [
  ['date', '日付'], ['staff', '担当者'], ['grossInput', '総売上'], ['cashSales', '現金売上'], ['nonCash', '現金以外'],
  ['salesCheck', '売上判定'], ['opening', '開店現金合計'], ['cashOut', '現金支出'], ['deposit', '銀行入金'],
  ['otherIn', 'その他現金入金'], ['theory', '理論現金合計'], ['counted', '実際現金合計'], ['diff', '現金差異'],
  ['memo', '備考・両替メモ'], ['place1', '実際現金の内訳1'], ['place2', '実際現金の内訳2'],
  ['openingOverride', '開店現金（手入力）'],
  ['net', '純売上（税抜）'], ['budget', '売上予算'], ['ach', '達成率'], ['cum', '月間累計（税抜）'],
  ['lunchNet', 'ランチ売上（税抜）'], ['lunchCust', 'ランチ客数'], ['dinnerNet', 'ディナー売上（税抜）'], ['dinnerCust', 'ディナー客数'],
  ['rep', 'リピーター'], ['newc', '新規'], ['unknown', '不明'],
  ['labor', '人件費'], ['laborBudget', '人件費予算'], ['laborRate', '人件費率'],
  ['pays', '売上内訳（税込）'], ['delivery', '外部デリバリー（税込）'], ['reason', '差異の理由'], ['items', '注力商品'],
  ['checks', '確認'], ['weather', '天気'], ['event', '近隣イベント'], ['inputJson', '入力内容'], ['submittedAt', '送信日時'],
];

// 「設定」シートの行（店舗ごとに列）。初期値は初期設定のときに入る。
const SETTING_ROWS = [
  ['pin', '暗証番号（4桁以上。スタッフに伝える）', ['', '', '']],
  ['salesBasis', '売上の入力（税抜／税込）', ['税抜', '税込', '税抜']],
  ['places', '現金を数える場所（カンマ区切り）', ['レジ,金庫', '金庫（棒金含む）,食券機の釣り銭', 'レジ,金庫']],
  ['pays', '決済の種類（カンマ区切り。最初は現金）', ['現金,クレジット,PayPay,Uber Eats,Rocket Now', '現金,クレジット,電子マネー,Uber Eats,Rocket Now', '現金,クレジット,PayPay,電子マネー,QRコード決済,Uber Eats,Rocket Now']],
  ['outside', 'レジを通らないデリバリー（売上に足す。カンマ区切り）', ['', 'Uber Eats,Rocket Now', '']],
  ['checks', '確認項目（カンマ区切り）', ['Square,PayPay,営業分析表', '営業分析表', '楽天ペイ,PayPay,営業分析表']],
  ['items', '注力商品（カンマ区切り）', ['サーモンひつまぶし', 'ぼっかけまぜそば,酸辣湯麺', 'ひつまぶし']],
  ['weather', '天気・近隣イベントの欄（あり／なし）', ['なし', 'なし', 'あり']],
  ['lunchTime', 'ランチの時間', ['11:00〜15:00', '', '']],
  ['dinnerTime', 'ディナーの時間', ['15:00〜22:00', '', '']],
  ['analysisUrl', '営業分析表（今月）のリンク（予算の取り込みに使う）', ['', '', '']],
  ['budgetCol', '営業分析表の売上予算の列', ['F', 'F', 'F']],
  ['laborBudgetCol', '営業分析表の人件費予算の列', ['T', 'V', 'T']],
  ['monthBudget', '今月の売上予算（空欄なら予算シートの合計）', ['', '', '']],
  // ↓後から追加した行。「設定」シートにこの行がなければ、ここの初期値を使う
  ['salesLabel', '売上の欄の名前（空欄なら標準の名前）', ['', 'SalesViewの「税込対象売上」をそのまま（払戻を引いた後。Uber Eats・Rocket Nowは足さない）', '']],
  ['refund', '払戻の欄（あり／なし）', ['なし', 'あり', 'なし']],
];

// ═══════════════════════════════════════════
// 計算（スプレッドシートに依存しない部分。入力画面でも同じ関数を使う）
// ═══════════════════════════════════════════

/**
 * 閉店報告の計算とLINE文章の作成。
 * cfg：店舗の設定、input：スタッフの入力、ctx：予算・開店現金・月間累計など
 */
function computeReport(cfg, input, ctx) {
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
  const yen = (n) => Math.round(n).toLocaleString('ja-JP');
  const pct = (n) => (isFinite(n) ? (Math.round(n * 1000) / 10).toFixed(1) + '%' : '—');
  const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(Math.round(n)).toLocaleString('ja-JP');
  const taxIn = cfg.salesBasis === '税込';
  const pays = cfg.pays || [];
  const outside = cfg.outside || [];
  const p = input.pays || {};

  // 売上
  const outsideGross = outside.reduce((a, k) => a + num(p[k]), 0);
  const outsideNet = outsideGross / 1.08;
  const posNet = taxIn ? num(input.sales) / 1.1 : num(input.sales);
  const net = posNet + outsideNet;
  const grossInput = num(input.sales) + (taxIn ? outsideGross : outsideNet); // 記録の「総売上」は店舗の入力の基準のまま
  const lunchNet = taxIn ? num(input.lunchSales) / 1.1 : num(input.lunchSales);
  const dinnerNet = net - lunchNet;
  const lc = num(input.lunchCust), dc = num(input.dinnerCust), cust = lc + dc;
  const rep = num(input.rep), newc = num(input.newc), unknown = cust - rep - newc;
  const budget = num(ctx.budget), laborBudget = num(ctx.laborBudget);
  const ach = budget > 0 ? net / budget : NaN;
  const cum = num(ctx.cumBefore) + net;
  const monthBudget = num(ctx.monthBudget);
  const labor = num(input.labor);
  const laborRate = net > 0 ? labor / net : NaN;
  const laborDiff = laborBudget - labor;

  // 売上内訳（税込）と売上の照合
  const payTotal = pays.reduce((a, k) => a + num(p[k]), 0);
  const inPos = pays.filter((k) => outside.indexOf(k) < 0).reduce((a, k) => a + num(p[k]), 0);
  const posGross = taxIn ? num(input.sales) : num(input.sales) * 1.1;
  // 払戻（食券機で現金で返した分）：売上内訳は払戻前、売上は払戻後の数字なので、払戻を引いて照合する
  const refund = cfg.refund ? num(input.refund) : 0;
  const payDiff = inPos - refund - posGross;
  const payOk = Math.abs(payDiff) <= Math.max(50, posGross * 0.005);

  // 現金
  const places = cfg.places || [];
  const counted = places.reduce((a, k) => a + num((input.cashPlaces || {})[k]), 0);
  const cashSales = num(p['現金']) - refund;
  const hasOpening = typeof ctx.opening === 'number' && isFinite(ctx.opening);
  const theory = hasOpening ? ctx.opening + cashSales + num(input.otherIn) - num(input.cashOut) - num(input.deposit) : NaN;
  const diff = hasOpening ? counted - theory : NaN;
  const cashOk = hasOpening && Math.abs(diff) < 1;

  // 入力チェック（errors があると送信できない）
  const errors = [], warnings = [];
  if (!input.staff) errors.push('担当者を入れてください。');
  if (num(input.sales) <= 0) errors.push(taxIn ? '総売上（税込）を入れてください。' : '純売上（税抜）を入れてください。');
  if (dinnerNet < 0) errors.push('ランチの売上が、1日の売上より多くなっています。');
  if (unknown < 0) errors.push(`リピーター＋新規（${rep + newc}人）が、総客数（${cust}人）より多くなっています。`);
  if (counted <= 0) errors.push('数えた現金を入れてください。');
  if (!hasOpening) warnings.push('前日の実際現金が記録されていないため、現金差異を計算できません。前日の報告を先に入れてください。');
  if (hasOpening && !cashOk && !String(input.reason || '').trim()) errors.push(`現金差異が${signed(diff)}円あります。理由を入れてください。`);
  if (hasOpening && Math.abs(diff) >= 10000) warnings.push(`現金差異が${signed(diff)}円と大きくなっています。開店時の現金（${yen(ctx.opening)}円）を閉店時の現金として入れていないか、入金する分まで数えていないか、確認してください。`);
  if (!payOk) warnings.push(`売上内訳の合計（レジ分 ${yen(inPos - refund)}円${refund ? '・払戻を引いた後' : ''}）が、売上（税込 ${yen(posGross)}円）と${signed(payDiff)}円ずれています。入力を確認してください。`);
  if (refund > num(p['現金'])) errors.push('払戻金額が、現金の売上より多くなっています。');
  if (budget <= 0) warnings.push('この日の予算が「予算」シートにありません。');

  // LINEの文章
  const d = String(input.date || '');
  const dt = d ? new Date(d + 'T00:00:00') : null;
  const wd = dt ? '日月火水木金土'.charAt(dt.getDay()) : '';
  const dateLabel = dt ? `${dt.getMonth() + 1}/${dt.getDate()}(${wd})` : '';
  // 項目（■）ごとに空行を入れ、1行に1つずつ並べる（LINEで読みやすくするため）
  const L = [];
  const block = (lines) => { if (L.length) L.push(''); lines.forEach((x) => L.push(x)); };
  const head = [`【閉店報告】${dateLabel} ${cfg.displayName || cfg.store}`, `担当：${input.staff || '—'}`];
  if (cfg.weather === 'あり') head.push(`天気：${input.weather || '—'}／近隣イベント：${input.event || '—'}`);
  block(head);
  const sales = ['■売上', `売上（税抜） ${yen(net)}円`];
  sales.push(budget > 0 ? `予算 ${yen(budget)}円（達成率${pct(ach)}）` : '予算 未設定');
  if (taxIn) sales.push(`総売上（税込） ${yen(num(input.sales) + outsideGross)}円`);
  if (outsideGross > 0) sales.push(`うちデリバリー（税抜） ${outside.filter((k) => num(p[k]) > 0).map((k) => `${k} ${yen(num(p[k]) / 1.08)}円`).join('／')}`);
  sales.push(monthBudget > 0 ? `月間累計 ${yen(cum)}円（月予算の${pct(cum / monthBudget)}）` : `月間累計 ${yen(cum)}円`);
  block(sales);
  block([
    `■客数 ${cust}人`,
    `ランチ ${lc}人／ディナー ${dc}人`,
    `リピーター ${rep}人／新規 ${newc}人／不明 ${Math.max(unknown, 0)}人`,
    `リピーター率 ${pct(cust > 0 ? rep / cust : NaN)}`,
  ]);
  block([
    '■ランチ・ディナー',
    `ランチ${cfg.lunchTime ? '（' + cfg.lunchTime + '）' : ''} ${yen(lunchNet)}円（客単価${lc ? yen(lunchNet / lc) : '—'}円）`,
    `ディナー${cfg.dinnerTime ? '（' + cfg.dinnerTime + '）' : ''} ${yen(dinnerNet)}円（客単価${dc ? yen(dinnerNet / dc) : '—'}円）`,
  ]);
  block(laborBudget > 0
    ? [`■人件費 ${yen(labor)}円`, `予算 ${yen(laborBudget)}円`, `人件費率 ${pct(laborRate)}（${laborDiff >= 0 ? `予算内・残り${yen(laborDiff)}円` : `予算より${yen(-laborDiff)}円オーバー`}）`]
    : [`■人件費 ${yen(labor)}円`, `人件費率 ${pct(laborRate)}（予算未設定）`]);
  const payLines = pays.filter((k) => num(p[k]) > 0).map((k) => `${k} ${yen(num(p[k]))}円`);
  if (refund > 0) payLines.push(`払戻 −${yen(refund)}円（現金売上は ${yen(cashSales)}円）`);
  block(['■売上内訳'].concat(payLines.length ? payLines : ['—']));
  const cash = ['■現金'].concat(places.map((k) => `${k} ${yen(num((input.cashPlaces || {})[k]))}円`));
  cash.push(`合計 ${yen(counted)}円`);
  cash.push(`差異 ${hasOpening ? signed(diff) + '円' : '計算できません'}`);
  if (hasOpening && !cashOk) cash.push(`理由：${input.reason || '未記入'}`);
  if (num(input.deposit) > 0 || num(input.cashOut) > 0 || num(input.otherIn) > 0) {
    cash.push(`入金 ${yen(num(input.deposit))}円／現金支出 ${yen(num(input.cashOut))}円／その他入金 ${yen(num(input.otherIn))}円`);
  }
  block(cash);
  if ((cfg.checks || []).length) block(['■確認'].concat((cfg.checks || []).map((c) => `${c} ${(input.checks || {})[c] ? 'OK' : '未'}`)));
  if ((cfg.items || []).length) block(['■注力商品'].concat((cfg.items || []).map((it) => `${it} ${num((input.items || {})[it])}個`)));
  if (cfg.analysisUrl) block([`営業分析表：${cfg.analysisUrl}`]);

  return {
    net, grossInput, posNet, outsideGross, lunchNet, dinnerNet, cust, unknown, ach, cum, labor, laborRate, laborDiff,
    payTotal, inPos, posGross, payDiff, payOk, refund, counted, cashSales, nonCash: grossInput - cashSales,
    theory, diff, cashOk, hasOpening, bigDiff: hasOpening && Math.abs(diff) >= 10000, errors, warnings, lineText: L.join('\n'),
  };
}

/**
 * 現金の連鎖を計算し直す（現金管理表と同じ式）。records は日付順。
 * 開店現金合計 = 手入力があればその値、なければ前の記録の実際現金合計（最初の行は initialOpening）
 */
function recomputeCashChain(records, initialOpening) {
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const n = (v) => (isNum(v) ? v : 0);
  let prevCounted = isNum(initialOpening) ? initialOpening : null;
  records.forEach((r, i) => {
    let opening;
    if (isNum(r.openingOverride)) opening = r.openingOverride;
    else opening = i === 0 ? prevCounted : (isNum(records[i - 1].counted) ? records[i - 1].counted : null);
    r.opening = isNum(opening) ? opening : '前日未入力';
    if (isNum(opening)) {
      r.theory = opening + n(r.cashSales) + n(r.otherIn) - n(r.cashOut) - n(r.deposit);
      r.diff = isNum(r.counted) ? r.counted - r.theory : '';
    } else {
      r.theory = '前日未入力';
      r.diff = '';
    }
    r.nonCash = isNum(r.grossInput) ? r.grossInput - n(r.cashSales) : '';
    r.salesCheck = isNum(r.grossInput) ? 'OK' : '';
  });
  return records;
}

/**
 * シートで直した記録を、入力画面の内容（入力内容のJSON）に反映する。
 * 現金売上・現金支出・銀行入金・その他現金入金・実際現金は、シートの値を正とする。
 * 戻り値：{ input, edited }（edited=true ならシートの値で書き換えた）
 */
function mergeRecordIntoInput(input, rec, places) {
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const n = (v) => (isNum(v) ? v : 0);
  const out = JSON.parse(JSON.stringify(input || {}));
  out.pays = out.pays || {};
  out.cashPlaces = out.cashPlaces || {};
  let edited = false;
  const setIf = (cur, val, apply) => { if (n(cur) !== n(val)) { apply(isNum(val) ? val : ''); edited = true; } };
  // 記録の現金売上は払戻を引いた後の数字なので、入力の「現金−払戻」と比べる
  const refund = n(out.refund);
  setIf(n(out.pays['現金']) - refund, rec.cashSales, (v) => { out.pays['現金'] = v === '' ? '' : v + refund; });
  setIf(out.cashOut, rec.cashOut, (v) => { out.cashOut = v; });
  setIf(out.deposit, rec.deposit, (v) => { out.deposit = v; });
  setIf(out.otherIn, rec.otherIn, (v) => { out.otherIn = v; });
  if (isNum(rec.counted) && places.length) {
    const cur = places.reduce((a, k) => a + n(out.cashPlaces[k]), 0);
    if (cur !== rec.counted) {
      edited = true;
      const p1 = rec.place1, p2 = rec.place2;
      if (isNum(p1) && places.length > 1 && n(p1) + n(p2) === rec.counted) {
        out.cashPlaces[places[0]] = p1; out.cashPlaces[places[1]] = isNum(p2) ? p2 : 0;
      } else {
        const rest = places.slice(1).reduce((a, k) => a + n(out.cashPlaces[k]), 0);
        if (rest <= rec.counted) out.cashPlaces[places[0]] = rec.counted - rest;
        else { places.forEach((k) => { out.cashPlaces[k] = 0; }); out.cashPlaces[places[0]] = rec.counted; }
      }
    }
  }
  return { input: out, edited };
}

/** 月間累計（税抜）：同じ月で、その日より前の純売上の合計 */
function monthCumBefore(records, dateKey) {
  const ym = dateKey.slice(0, 7);
  return records.filter((r) => r.date && r.date.slice(0, 7) === ym && r.date < dateKey)
    .reduce((a, r) => a + (typeof r.net === 'number' ? r.net : 0), 0);
}

/** その月で、指定日より前に記録がない日（店休日も含まれる） */
function missingDays(records, dateKey) {
  const have = {};
  records.forEach((r) => { have[r.date] = true; });
  const out = [];
  const [y, m, d] = dateKey.split('-').map(Number);
  for (let i = 1; i < d; i++) {
    const k = `${y}-${String(m).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
    if (!have[k]) out.push(k);
  }
  return out;
}

/** 旧「現金管理表」の1店舗分のシートを、記録の形に変換する（10月分の取り込み用） */
function convertOldCashSheet(values, formulas, store, dateKey) {
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const out = [];
  let initialOpening = null;
  for (let r = 5; r < values.length; r++) {
    const row = values[r];
    if (!(row[0] instanceof Date)) continue;
    const rec = {
      date: dateKey(row[0]), staff: row[1] || '', grossInput: isNum(row[2]) ? row[2] : '', cashSales: isNum(row[3]) ? row[3] : '',
      cashOut: isNum(row[7]) ? row[7] : '', deposit: isNum(row[8]) ? row[8] : '', otherIn: isNum(row[9]) ? row[9] : '',
      counted: isNum(row[11]) ? row[11] : '', memo: row[13] || '',
    };
    if (store === '駄目な隣人') {
      if (isNum(row[14])) rec.place1 = row[14];          // 金庫
      if (isNum(row[16])) rec.place2 = row[16];          // 食券機の釣銭機
      if (isNum(row[15]) && row[15] !== 0) rec.memo = `${rec.memo}${rec.memo ? '／' : ''}（旧レジ欄 ${row[15]}円）`;
    }
    const gFormula = String((formulas[r] || [])[6] || '');
    if (isNum(row[6]) && gFormula.charAt(0) !== '=') {
      if (out.length === 0) initialOpening = row[6];
      else rec.openingOverride = row[6];
    }
    if (rec.grossInput === '' && rec.counted === '' && rec.cashSales === '') continue; // 空の日は取り込まない
    out.push(rec);
  }
  return { records: out, initialOpening };
}

/**
 * 社長共有用：1店舗・1か月分の表（旧「現金管理表」と同じ並び）を作る。
 * 記録がない日も1日1行で出す。合計は 総売上・現金売上・現金以外・現金支出・銀行入金・その他現金入金・現金差異。
 */
const MONTHLY_HEADERS = ['日付', '担当者', '総売上', '現金売上', '現金以外', '売上判定', '開店現金合計', '現金支出', '銀行入金',
  'その他現金入金', '理論現金合計', '実際現金合計', '現金差異', '差異の理由', '備考・両替メモ', '内訳1', '内訳2'];
const MONTHLY_KEYS = ['date', 'staff', 'grossInput', 'cashSales', 'nonCash', 'salesCheck', 'opening', 'cashOut', 'deposit',
  'otherIn', 'theory', 'counted', 'diff', 'reason', 'memo', 'place1', 'place2'];
const MONTHLY_SUM_KEYS = ['grossInput', 'cashSales', 'nonCash', 'cashOut', 'deposit', 'otherIn', 'diff'];

function buildMonthlyRows(records, ym) {
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const byDate = {};
  records.forEach((r) => { byDate[r.date] = r; });
  const rows = [];
  for (let d = 1; d <= lastDay; d++) {
    const key = `${ym}-${String(d).padStart(2, '0')}`;
    const r = byDate[key];
    rows.push(MONTHLY_KEYS.map((k) => (k === 'date' ? key : r && r[k] != null ? r[k] : '')));
  }
  const total = MONTHLY_KEYS.map((k, j) => {
    if (k === 'date') return '月間合計';
    if (MONTHLY_SUM_KEYS.indexOf(k) < 0) return '';
    return rows.reduce((a, row) => a + (typeof row[j] === 'number' && isFinite(row[j]) ? row[j] : 0), 0);
  });
  return { rows, total };
}

// ═══════════════════════════════════════════
// ここから下は Googleスプレッドシート・入力画面を操作する部分
// ═══════════════════════════════════════════

function tz() { return Session.getScriptTimeZone() || 'Asia/Tokyo'; }
function dateKey(d) { return Utilities.formatDate(d, tz(), 'yyyy-MM-dd'); }
function ss() { return SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID')); }
function splitList(s) { return String(s || '').split(/[,，、]/).map((x) => x.trim()).filter(Boolean); }

function onOpen() {
  SpreadsheetApp.getUi().createMenu('閉店報告')
    .addItem('初期設定（シートを作る）', 'setup')
    .addItem('予算を営業分析表から取り込む', 'importBudgetsMenu')
    .addItem('10月の現金管理表を取り込む', 'importOldCashMenu')
    .addItem('現金の計算をやり直す', 'recomputeAllMenu')
    .addSeparator()
    .addItem('社長共有用の現金管理表を作る・更新する', 'updateShareMenu')
    .addToUi();
}

/** 初期設定：必要なシートを作る（既にあるシートの内容は消さない） */
function setup() {
  const book = ss();
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', book.getId());
  let s = book.getSheetByName(SHEET_SETTINGS);
  if (!s) {
    s = book.insertSheet(SHEET_SETTINGS);
    s.getRange(1, 1, 1, 4).setValues([['項目'].concat(STORES)]).setFontWeight('bold');
    s.getRange(2, 1, SETTING_ROWS.length, 4).setValues(SETTING_ROWS.map((r) => [r[1]].concat(r[2])));
    s.getRange(2, 2, SETTING_ROWS.length, 3).setBackground('#fff4c2');
    s.setColumnWidth(1, 360); s.setColumnWidths(2, 3, 260);
  }
  let b = book.getSheetByName(SHEET_BUDGET);
  if (!b) {
    b = book.insertSheet(SHEET_BUDGET);
    b.getRange(1, 1, 1, 4).setValues([['日付', '店舗', '売上予算', '人件費予算']]).setFontWeight('bold');
  }
  STORES.forEach((st) => {
    let r = book.getSheetByName(REC_PREFIX + st);
    if (!r) {
      r = book.insertSheet(REC_PREFIX + st);
      r.getRange(1, 1, 1, REC_COLS.length).setValues([REC_COLS.map((c) => c[1])]).setFontWeight('bold');
      r.setFrozenRows(1); r.setFrozenColumns(2);
    }
  });
  try { SpreadsheetApp.getUi().alert('初期設定が終わりました。「設定」シートで、店舗ごとの暗証番号を入れてください。'); } catch (e) { /* 画面がないときは無視 */ }
}

/** 「設定」シートを読む。includePin=false のときは暗証番号を含めない */
function readConfigs(includePin) {
  const s = ss().getSheetByName(SHEET_SETTINGS);
  if (!s) throw new Error('「設定」シートがありません。初期設定をしてください。');
  const v = s.getDataRange().getValues();
  const header = v[0].map(String);
  const out = {};
  STORES.forEach((st) => {
    const ci = header.indexOf(st);
    if (ci < 0) return;
    const raw = {};
    const si = STORES.indexOf(st);
    // シートに行がない設定（後から追加した行）は、SETTING_ROWS の初期値を使う
    SETTING_ROWS.forEach((row, i) => { raw[row[0]] = v[i + 1] ? v[i + 1][ci] : row[2][si]; });
    out[st] = {
      store: st, displayName: st === '鰻川田' ? '鰻 川田' : st === '四郎吉' ? 'とんかつ四郎吉' : st,
      salesBasis: String(raw.salesBasis || '税抜').trim(),
      places: splitList(raw.places), pays: splitList(raw.pays), outside: splitList(raw.outside),
      checks: splitList(raw.checks), items: splitList(raw.items), weather: String(raw.weather || 'なし').trim(),
      lunchTime: String(raw.lunchTime || ''), dinnerTime: String(raw.dinnerTime || ''),
      analysisUrl: String(raw.analysisUrl || '').trim(), budgetCol: String(raw.budgetCol || 'F').trim(),
      laborBudgetCol: String(raw.laborBudgetCol || '').trim(),
      monthBudget: typeof raw.monthBudget === 'number' ? raw.monthBudget : null,
      salesLabel: String(raw.salesLabel || '').trim(), refund: String(raw.refund || 'なし').trim() === 'あり',
    };
    if (includePin) out[st].pin = String(raw.pin == null ? '' : raw.pin).trim();
  });
  return out;
}

function recSheet(store) {
  const sh = ss().getSheetByName(REC_PREFIX + store);
  if (!sh) throw new Error(`「${REC_PREFIX + store}」シートがありません。初期設定をしてください。`);
  return sh;
}

function readRecords(store) {
  const sh = recSheet(store);
  const v = sh.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < v.length; i++) {
    if (v[i][0] === '' || v[i][0] == null) continue;
    const r = {};
    REC_COLS.forEach((c, j) => { r[c[0]] = v[i][j]; });
    r.date = r.date instanceof Date ? dateKey(r.date) : String(r.date);
    out.push(r);
  }
  out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return out;
}

function writeRecords(store, records) {
  const sh = recSheet(store);
  const last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, REC_COLS.length).clearContent();
  if (!records.length) return;
  const rows = records.map((r) => REC_COLS.map((c) => {
    const v = r[c[0]];
    if (c[0] === 'date') return new Date(r.date + 'T00:00:00');
    return v == null ? '' : v;
  }));
  sh.getRange(2, 1, rows.length, REC_COLS.length).setValues(rows);
  sh.getRange(2, 1, rows.length, 1).setNumberFormat('yyyy/mm/dd');
  ['ach', 'laborRate'].forEach((k) => {
    const ci = REC_COLS.findIndex((c) => c[0] === k) + 1;
    sh.getRange(2, ci, rows.length, 1).setNumberFormat('0.0%');
  });
}

function initialOpening(store) {
  const v = PropertiesService.getScriptProperties().getProperty('INITIAL_OPENING_' + store);
  return v === null ? null : Number(v);
}

function budgetFor(store, key) {
  const b = ss().getSheetByName(SHEET_BUDGET);
  const res = { budget: null, laborBudget: null, monthBudget: 0 };
  if (!b) return res;
  const v = b.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) {
    const d = v[i][0] instanceof Date ? dateKey(v[i][0]) : String(v[i][0]);
    if (String(v[i][1]) !== store) continue;
    if (d.slice(0, 7) === key.slice(0, 7) && typeof v[i][2] === 'number') res.monthBudget += v[i][2];
    if (d === key) { res.budget = v[i][2]; res.laborBudget = v[i][3]; }
  }
  return res;
}

function checkPin(cfgs, store, pin) {
  const c = cfgs[store];
  if (!c) throw new Error('店舗が見つかりません。');
  if (!c.pin) throw new Error('この店舗の暗証番号が設定されていません。石川さんに連絡してください。');
  if (String(pin || '').trim() !== c.pin) throw new Error('暗証番号が違います。');
  return c;
}

// ── 入力画面 ──────────────────────────────

function doGet() {
  const t = HtmlService.createTemplateFromFile('index');
  t.computeSrc = computeReport.toString();
  return t.evaluate().setTitle('閉店報告').addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

/** 画面の最初の表示：店舗の一覧（暗証番号は渡さない） */
function apiInit() {
  return { stores: STORES, today: dateKey(new Date()) };
}

/** 店舗・日付を選んだとき：その店舗の設定・予算・開店現金・月間累計・未入力の日・既存の記録 */
function apiContext(store, pin, key) {
  const cfgs = readConfigs(true);
  const c = checkPin(cfgs, store, pin);
  delete c.pin;
  const recs = recomputeCashChain(readRecords(store), initialOpening(store));
  const before = recs.filter((r) => r.date < key);
  const prev = before.length ? before[before.length - 1] : null;
  const existing = recs.find((r) => r.date === key) || null;
  const b = budgetFor(store, key);
  let opening = null;
  if (existing && typeof existing.openingOverride === 'number') opening = existing.openingOverride;
  else if (prev && typeof prev.counted === 'number') opening = prev.counted;
  else if (!prev) opening = initialOpening(store);
  let existingInput = null, editedInSheet = false;
  if (existing && existing.inputJson) { try { existingInput = JSON.parse(existing.inputJson); } catch (e) { existingInput = null; } }
  if (existing && existingInput) {
    const m = mergeRecordIntoInput(existingInput, existing, c.places || []);
    existingInput = m.input; editedInSheet = m.edited;
  }
  return {
    cfg: c, budget: b.budget, laborBudget: b.laborBudget, monthBudget: c.monthBudget || b.monthBudget,
    opening, prevDate: prev ? prev.date : null, cumBefore: monthCumBefore(recs, key),
    missing: missingDays(recs, key), existing: !!existing, existingInput, editedInSheet,
  };
}

/** 送信：計算をサーバー側でやり直してから保存する */
function apiSubmit(store, pin, input, overwrite) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const cfgs = readConfigs(true);
    const cfg = checkPin(cfgs, store, pin);
    const key = String(input.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) throw new Error('日付が正しくありません。');
    const recs = recomputeCashChain(readRecords(store), initialOpening(store));
    const existing = recs.find((r) => r.date === key);
    if (existing && !overwrite) return { ok: false, needOverwrite: true };
    const ctx = apiContext(store, pin, key);
    const res = computeReport(cfg, input, ctx);
    if (res.errors.length) return { ok: false, errors: res.errors };

    const rec = existing || { date: key };
    Object.assign(rec, {
      staff: input.staff, grossInput: Math.round(res.grossInput), cashSales: res.cashSales,
      cashOut: Number(input.cashOut) || '', deposit: Number(input.deposit) || '', otherIn: Number(input.otherIn) || '',
      counted: res.counted, memo: [input.cashOutMemo, input.memo].filter(Boolean).join('／'),
      place1: (input.cashPlaces || {})[cfg.places[0]] || '', place2: (input.cashPlaces || {})[cfg.places[1]] || '',
      net: Math.round(res.net), budget: ctx.budget || '', ach: isFinite(res.ach) ? res.ach : '', cum: Math.round(res.cum),
      lunchNet: Math.round(res.lunchNet), lunchCust: Number(input.lunchCust) || 0,
      dinnerNet: Math.round(res.dinnerNet), dinnerCust: Number(input.dinnerCust) || 0,
      rep: Number(input.rep) || 0, newc: Number(input.newc) || 0, unknown: res.unknown,
      labor: Number(input.labor) || 0, laborBudget: ctx.laborBudget || '', laborRate: isFinite(res.laborRate) ? res.laborRate : '',
      pays: cfg.pays.map((k) => `${k}:${Number((input.pays || {})[k]) || 0}`).join(' ') + (cfg.refund ? ` 払戻:${Number(input.refund) || 0}` : ''),
      delivery: Math.round(res.outsideGross) || '', reason: input.reason || '',
      items: cfg.items.map((k) => `${k}:${Number((input.items || {})[k]) || 0}`).join(' '),
      checks: cfg.checks.map((k) => `${k}:${(input.checks || {})[k] ? 'OK' : '未'}`).join(' '),
      weather: input.weather || '', event: input.event || '',
      inputJson: JSON.stringify(input), submittedAt: Utilities.formatDate(new Date(), tz(), 'yyyy/MM/dd HH:mm'),
    });
    if (!existing) recs.push(rec);
    recs.sort((a, b) => (a.date < b.date ? -1 : 1));
    recomputeCashChain(recs, initialOpening(store));
    // 月間累計は、さかのぼって入れた日があると後ろの日が変わるので入れ直す
    recs.forEach((r) => { if (typeof r.net === 'number') r.cum = Math.round(monthCumBefore(recs, r.date) + r.net); });
    writeRecords(store, recs);
    // 社長共有用の表も更新（失敗しても送信は成功のままにする）
    try { const book = shareBook(false); if (book) writeShareMonths(book, store, cfg, recs, key.slice(0, 7)); } catch (e) { console.warn(e); }
    return { ok: true, lineText: res.lineText, warnings: res.warnings };
  } finally {
    lock.releaseLock();
  }
}

// ── 予算の取り込み・旧現金管理表の取り込み ────────────

function fileIdFromUrl(url) {
  const m = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(url) || /[?&]id=([a-zA-Z0-9_-]{20,})/.exec(url);
  if (!m) throw new Error(`リンクからファイルを特定できません：${url}`);
  return m[1];
}

/** リンク先を読む。Excel（.xlsx）は一時的にGoogleスプレッドシートのコピーを作って読み、すぐにゴミ箱へ移す */
function withSpreadsheet(url, fn) {
  const id = fileIdFromUrl(url);
  const file = DriveApp.getFileById(id);
  if (file.getMimeType() === MimeType.GOOGLE_SHEETS) return fn(SpreadsheetApp.openById(id));
  const copy = Drive.Files.copy({ name: `[一時・自動削除] ${file.getName()}`, mimeType: MimeType.GOOGLE_SHEETS }, id, { supportsAllDrives: true });
  try { return fn(SpreadsheetApp.openById(copy.id)); } finally { DriveApp.getFileById(copy.id).setTrashed(true); }
}

function colIndex(letter) { let n = 0; for (const ch of letter) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }

/** 営業分析表から日別の売上予算・人件費予算を取り込み、「予算」シートを上書きする（その店舗・その月の分） */
function importBudgets() {
  const cfgs = readConfigs(false);
  const b = ss().getSheetByName(SHEET_BUDGET);
  const v = b.getDataRange().getValues();
  let rows = v.slice(1).filter((r) => r[0] !== '');
  const done = [];
  STORES.forEach((st) => {
    const c = cfgs[st];
    if (!c || !c.analysisUrl) return;
    const got = withSpreadsheet(c.analysisUrl, (book) => {
      const sh = book.getSheetByName('営業分析表');
      if (!sh) throw new Error(`${st}：営業分析表シートがありません。`);
      const vals = sh.getDataRange().getValues();
      const bi = colIndex(c.budgetCol), li = c.laborBudgetCol ? colIndex(c.laborBudgetCol) : -1;
      return vals.filter((r) => r[0] instanceof Date).map((r) => [r[0], st, r[bi], li >= 0 ? r[li] : '']);
    });
    if (!got.length) return;
    const ym = dateKey(got[0][0]).slice(0, 7);
    rows = rows.filter((r) => !(String(r[1]) === st && (r[0] instanceof Date ? dateKey(r[0]) : String(r[0])).slice(0, 7) === ym));
    rows = rows.concat(got);
    done.push(`${st}（${ym}・${got.length}日分）`);
  });
  if (b.getLastRow() > 1) b.getRange(2, 1, b.getLastRow() - 1, 4).clearContent();
  if (rows.length) b.getRange(2, 1, rows.length, 4).setValues(rows);
  return done;
}

function importBudgetsMenu() {
  const ui = SpreadsheetApp.getUi();
  try {
    const done = importBudgets();
    ui.alert(done.length ? `取り込みました：${done.join('、')}` : '取り込める店舗がありません。「設定」シートに営業分析表のリンクを入れてください。');
  } catch (e) { ui.alert(`取り込めませんでした。\n${e.message}`); }
}

/** 旧「現金管理表」（3店舗のシート）を取り込む。既にある記録の日付は上書きしない */
function importOldCash(url) {
  const sheetNames = { '四郎吉': 'とんかつ四郎吉', '駄目な隣人': '駄目な隣人', '鰻川田': '鰻川田' };
  const msgs = [];
  withSpreadsheet(url, (book) => {
    STORES.forEach((st) => {
      const sh = book.getSheetByName(sheetNames[st]);
      if (!sh) { msgs.push(`${st}：シートがありません`); return; }
      const rg = sh.getDataRange();
      const conv = convertOldCashSheet(rg.getValues(), rg.getFormulas(), st, dateKey);
      const recs = readRecords(st);
      const have = {};
      recs.forEach((r) => { have[r.date] = true; });
      let added = 0;
      conv.records.forEach((r) => { if (!have[r.date]) { recs.push(r); added++; } });
      recs.sort((a, b) => (a.date < b.date ? -1 : 1));
      if (conv.initialOpening !== null && initialOpening(st) === null) {
        PropertiesService.getScriptProperties().setProperty('INITIAL_OPENING_' + st, String(conv.initialOpening));
      }
      recomputeCashChain(recs, initialOpening(st));
      writeRecords(st, recs);
      msgs.push(`${st}：${added}日分`);
    });
  });
  return msgs;
}

function importOldCashMenu() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.prompt('10月の現金管理表のリンクを貼ってください', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  try { ui.alert(`取り込みました。\n${importOldCash(res.getResponseText().trim()).join('\n')}`); } catch (e) { ui.alert(`取り込めませんでした。\n${e.message}`); }
}

function recomputeAllMenu() {
  STORES.forEach((st) => { const recs = readRecords(st); recomputeCashChain(recs, initialOpening(st)); writeRecords(st, recs); });
  const book = shareBook(false);
  if (book) updateShareAll(book);
  SpreadsheetApp.getUi().alert('3店舗の現金の計算をやり直しました。');
}

// ── 社長共有用の現金管理表（別ファイル。見るだけで共有する） ────────────

const SHARE_PROP = 'SHARE_SPREADSHEET_ID';
const SHARE_NAME = '現金管理表（社長共有用）';

/** 社長共有用のファイルを開く。create=true でまだなければ作る（このファイルと同じフォルダに置く） */
function shareBook(create) {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(SHARE_PROP);
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (e) { if (!create) return null; }
  }
  if (!create) return null;
  const book = SpreadsheetApp.create(SHARE_NAME);
  props.setProperty(SHARE_PROP, book.getId());
  try {
    const parents = DriveApp.getFileById(ss().getId()).getParents();
    if (parents.hasNext()) DriveApp.getFileById(book.getId()).moveTo(parents.next());
  } catch (e) { /* マイドライブ直下のままでも使える */ }
  return book;
}

function shareSheetName(store, ym) { return `${Number(ym.slice(0, 4))}年${Number(ym.slice(5, 7))}月_${store}`; }

/** fromYm の月から、記録がある最後の月まで書き直す（さかのぼって入れると翌月の開店現金も変わるため） */
function writeShareMonths(book, store, cfg, recs, fromYm) {
  const months = {};
  recs.forEach((r) => { const ym = String(r.date).slice(0, 7); if (ym >= fromYm) months[ym] = true; });
  Object.keys(months).sort().forEach((ym) => writeShareSheet(book, store, cfg, recs, ym));
}

/** 1店舗・1か月分のシートを、旧「現金管理表」と同じ見た目で書く */
function writeShareSheet(book, store, cfg, recs, ym) {
  const name = shareSheetName(store, ym);
  let sh = book.getSheetByName(name);
  if (!sh) {
    // 月の順・店舗の順に並べる
    const order = (n) => { const i = STORES.findIndex((st) => n.endsWith('_' + st)); const mm = /^(\d+)年(\d+)月_/.exec(n); return mm ? Number(mm[1]) * 1000 + Number(mm[2]) * 10 + i : -1; };
    const me = order(name);
    const pos = book.getSheets().filter((s2) => order(s2.getName()) >= 0 && order(s2.getName()) < me).length;
    sh = book.insertSheet(name, pos);
  }
  sh.clear();
  sh.setFrozenRows(0);
  sh.setFrozenColumns(0);
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).breakApart();

  const { rows, total } = buildMonthlyRows(recs, ym);
  const W = MONTHLY_HEADERS.length;
  const N = rows.length;
  const displayName = cfg && cfg.displayName ? cfg.displayName : store;
  const places = (cfg && cfg.places) || [];

  sh.getRange('A1').setValue(`現金管理表｜${displayName}`).setFontSize(14).setFontWeight('bold');
  sh.getRange('C1:D1').setValues([['対象年月：', `${Number(ym.slice(0, 4))}年${Number(ym.slice(5, 7))}月`]]).setFontWeight('bold');
  sh.getRange('F1:G1').setValues([['最終更新：', Utilities.formatDate(new Date(), tz(), 'yyyy/MM/dd HH:mm')]]);
  sh.getRange('A2').setValue('閉店報告の送信で自動更新されます（このファイルでは入力しません）／オレンジ=前日の実際現金合計が未入力／赤=現金差異あり')
    .setFontColor('#555555');

  // 見出し（4行目：グループ、5行目：項目）
  const groups = [['A4:B4', '基本情報'], ['C4:F4', '売上（POS日報より）'], ['G4:M4', '現金管理（レジ＋金庫の合計）'], ['N4:O4', '連絡・記録'], ['P4:Q4', '実際現金の内訳']];
  groups.forEach(([a1, label]) => sh.getRange(a1).merge().setValue(label));
  sh.getRange(4, 1, 1, W).setBackground('#2e6b6c').setFontColor('#ffffff').setFontWeight('bold').setHorizontalAlignment('center');
  const headers = MONTHLY_HEADERS.slice();
  headers[15] = places[0] || '内訳1';
  headers[16] = places[1] || '内訳2';
  sh.getRange(5, 1, 1, W).setValues([headers]).setBackground('#1f4e4f').setFontColor('#ffffff').setFontWeight('bold')
    .setHorizontalAlignment('center').setWrap(true);

  // 日別の行
  const data = rows.map((r) => [new Date(r[0] + 'T00:00:00')].concat(r.slice(1)));
  sh.getRange(6, 1, N, W).setValues(data);
  sh.getRange(6, 1, N, 1).setNumberFormat('m/d（ddd）');
  ['C', 'D', 'E', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'P', 'Q'].forEach((c) => sh.getRange(`${c}6:${c}${6 + N}`).setNumberFormat('#,##0'));

  // 色：差異ありは赤、前日未入力はオレンジ
  const bg = rows.map((r) => r.map((v, j) => {
    if (j === 12 && typeof v === 'number' && v !== 0) return '#f4cccc';
    if ((j === 6 || j === 10) && v === '前日未入力') return '#fce5cd';
    return null;
  }));
  sh.getRange(6, 1, N, W).setBackgrounds(bg);
  const fc = rows.map((r) => r.map((v, j) => (j === 12 && typeof v === 'number' && v !== 0 ? '#c00000' : null)));
  sh.getRange(6, 1, N, W).setFontColors(fc);

  // 月間合計
  const tr = sh.getRange(6 + N, 1, 1, W);
  tr.setValues([total]).setBackground('#dfe8e8').setFontWeight('bold');
  if (typeof total[12] === 'number' && total[12] !== 0) sh.getRange(6 + N, 13).setFontColor('#c00000');

  sh.getRange(4, 1, N + 3, W).setBorder(true, true, true, true, true, true, '#b7c4c4', SpreadsheetApp.BorderStyle.SOLID);
  sh.setFrozenRows(5);
  sh.setFrozenColumns(2); // 「基本情報」（A:B）が結合されているので、日付・担当者の2列を固定
  sh.setColumnWidth(1, 90); sh.setColumnWidth(2, 80);
  sh.setColumnWidths(3, 11, 95);
  sh.setColumnWidth(14, 200); sh.setColumnWidth(15, 220);
  sh.setColumnWidths(16, 2, 110);
}

/** 3店舗・記録がある全部の月を書き直す */
function updateShareAll(book) {
  const cfgs = readConfigs(false);
  STORES.forEach((st) => {
    const recs = readRecords(st);
    if (recs.length) writeShareMonths(book, st, cfgs[st], recs, '0000-00');
  });
  // 新しく作ったときの空のシートを消す
  book.getSheets().forEach((s2) => {
    if (book.getSheets().length > 1 && /^(シート1|Sheet1)$/.test(s2.getName())) book.deleteSheet(s2);
  });
}

function updateShareMenu() {
  const ui = SpreadsheetApp.getUi();
  try {
    const book = shareBook(true);
    updateShareAll(book);
    ui.alert(`「${SHARE_NAME}」を更新しました。\n\n社長には、このファイルを「閲覧者」で共有してください。\n${book.getUrl()}\n\n（今後は、閉店報告が送信されるたびに自動で更新されます）`);
  } catch (e) { ui.alert(`作れませんでした。\n${e.message}`); }
}

// Node.js でのテスト用（Apps Script では使われない）
if (typeof module !== 'undefined') {
  module.exports = { computeReport, recomputeCashChain, monthCumBefore, missingDays, convertOldCashSheet, buildMonthlyRows, mergeRecordIntoInput, STORES, REC_COLS };
}
