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
const SHEET_MONTH_LINKS = '月別リンク'; // 月ごとの営業分析表のリンク（週次ツールの「翌月の営業分析表を作る」で追加される）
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
  ['salesLabel', '売上の欄の名前（空欄なら標準の名前）', ['', 'SalesViewの「税込対象売上」をそのまま（払戻を引いた後。Uber Eats・Rocket Nowは足さない）', 'ダイニーの「総売上」をそのまま（税込）']],
  ['refund', '払戻の欄（あり／なし）', ['なし', 'あり', 'なし']],
  ['itemUnit', '注力商品の単位', ['個', '個', '人前']],
  ['cashDetail', '最初の場所（金庫）を金種ごとに入れる（あり／なし）', ['なし', 'あり', 'なし']],
  ['counts', 'その他に数える項目（「名前:単位」をカンマ区切り）', ['', '呼び込み来店者数:人', '']],
  ['inPosDelivery', 'レジの売上に入っているデリバリー（税抜を8%で計算。カンマ区切り）', ['', '', 'デリバリー（UberEats）,Rocket Now']],
  ['depositLabel', '銀行入金の欄の名前', ['今日の銀行入金', '今日の銀行入金', '銀行預入金']],
  ['cashNote', '現金の欄の説明（空欄なら標準の説明）', ['', '', 'ダイニーの「実現金在高」をそのまま入れてください（入金した分は含めない）。入金した分は「銀行預入金」に入れます。']],
  ['openingNote', '開店時の現金の確認（空欄なら出さない）', ['', '', 'ダイニーの「釣銭準備金」と同じ金額か確認してください。違うときは、前の日の報告が抜けていないか確認してください。']],
  ['itemGroups', 'まとめて報告する商品（「まとめの名前=入力1+入力2」。複数はカンマ区切り）', ['', 'ラーメン=生姜醤油ラーメン+特製ラーメン+味玉ラーメン', '']],
  // ↓定時報告（着地見込み）の設定
  ['teijiBasis', '定時報告の売上の入力（税抜／税込）', ['税抜', '税込', '税抜']],
  ['teijiSalesLabel', '定時報告の売上の欄の説明', ['ユビレジの「純売上」（税抜）', 'SalesViewの「税込対象売上」（30分遅れの数字のままでOK）', 'ダイニーの売上（税抜）。閉店報告と同じく税抜で入れる']],
  ['teijiCounts', '定時報告で数える項目（「名前:単位」をカンマ区切り）', ['10分以上提供オーバー:件,サービス提供:件,Uber Eats:円,Rocket Now:円', '10分以上提供オーバー:件,サービス提供:件,Uber Eats:円,Rocket Now:円,呼び込み来店者数:人', '15分以上提供オーバー:件,サービス提供:件,Uber Eats:円,Rocket Now:円']],
  ['shareWeekday', '着地の割合・平日（「時:その時間までに出ている％」をカンマ区切り）', ['13:24.3,15:46.4,17:49.8,19:68.8,21:92.1', '13:26.7,15:41.1,17:49.7,19:62.3,21:80.1', '13:12.7,15:22.4,17:22.4,19:83.2,21:99.5']],
  ['shareHoliday', '着地の割合・土日祝（「時:％」をカンマ区切り）', ['13:22.1,15:54.7,17:59.7,19:75.3,21:94.6', '13:25.2,15:48.2,17:53.8,19:64.0,21:80.0', '13:25.5,15:31.5,17:31.5,19:81.6,21:99.5']],
  ['teijiHoursWeekday', '定時報告を送る回・平日（時をカンマ区切り。中休みの回は入れない）', ['13,15,19,21', '13,15,17,19,21', '13,15,19,21']],
  ['teijiHoursHoliday', '定時報告を送る回・土日祝（時をカンマ区切り）', ['13,15,17,19,21', '13,15,17,19,21', '13,15,19,21']],
  ['wage', '平均時給（円・早上がりの時間の目安に使う）', [1500, 1357, 1328]],
  ['closeAt', 'スタッフが全員上がる時間（例：22時半、23時）', ['22時半', '23時', '23時']],
  ['closeMin', '締め作業に最低残す人数（早上がりの時間をこれ以上減らさない）', [2, 2, 2]],
  ['minLabor', '最低人件費（円・これより下げない。空欄なら使わない）', [31500, '', '']],
  ['decideFrom', '労働時間を減らす判断をはじめる時間（この時間の報告から）', [15, 15, 15]],
  // 11/28〜12/12の実績で、着地見込みのずれがおおむね±10%以内になる時間。それより前は「予算まであと◯円」だけを出す
  ['forecastFrom', '着地見込みの金額を出す時間（この時間の報告から。空欄ならすべての回で出す）', [15, 19, 21]],
  ['pushLine', '「売上を取りに行く」にする目安（着地見込み÷予算が何％以上）', [90, 90, 90]],
  ['resvHours', '夜の予約人数で見込む報告の時間（カンマ区切り。空欄なら使わない）', ['', '', '15,17']],
  ['dinnerUnit', '夜の客単価（税抜・予約人数で見込むとき）', ['', '', 4200]],
  ['walkin', '予約なしで来る夜の売上（税抜・予約人数で見込むとき）', ['', '', 0]],
];


// 金種ごとの入力（設定「金種ごとに入れる」が「あり」の店舗）。棒金は本数、お札とばらの硬貨は枚数（1本＝50枚）
const DENOMS = [
  ['r500', '500円の棒金', 25000, '本'], ['r100', '100円の棒金', 5000, '本'], ['r50', '50円の棒金', 2500, '本'], ['r10', '10円の棒金', 500, '本'],
  ['y10000', '1万円札', 10000, '枚'], ['y5000', '5千円札', 5000, '枚'], ['y1000', '千円札', 1000, '枚'],
  ['y500', '500円玉（ばら）', 500, '枚'], ['y100', '100円玉（ばら）', 100, '枚'], ['y50', '50円玉（ばら）', 50, '枚'],
  ['y10', '10円玉（ばら）', 10, '枚'], ['y5', '5円玉', 5, '枚'], ['y1', '1円玉', 1, '枚'],
];


/** 場所ごとの現金。金種ごとに入れる店舗は、最初の場所（金庫）を金種から計算する */
function placeAmounts(cfg, input) {
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
  const out = {};
  (cfg.places || []).forEach((k) => { out[k] = num((input.cashPlaces || {})[k]); });
  if (cfg.cashDetail && (cfg.places || []).length) {
    const d = input.cashDetail || {};
    out[cfg.places[0]] = DENOMS.reduce((a, x) => a + num(d[x[0]]) * x[2], 0);
  }
  return out;
}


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
  // 税込で入れる店舗：レジの売上に入っているデリバリー（軽減税率）だけ ÷1.08、残りは ÷1.1
  const inPosDeliv = taxIn ? (cfg.inPosDelivery || []).reduce((a, k) => a + num(p[k]), 0) : 0;
  const posNet = taxIn ? (num(input.sales) - inPosDeliv) / 1.1 + inPosDeliv / 1.08 : num(input.sales);
  const net = posNet + outsideNet;
  const grossInput = num(input.sales) + (taxIn ? outsideGross : outsideNet); // 記録の「総売上」は店舗の入力の基準のまま
  const lunchNet = taxIn ? num(input.lunchSales) / 1.1 : num(input.lunchSales);
  const dinnerNet = Math.round(net) - Math.round(lunchNet); // 別々に四捨五入すると合計が1円ずれるため、売上（税抜）から引く
  const lc = num(input.lunchCust), dc = num(input.dinnerCust), cust = lc + dc;
  const rep = num(input.rep), newc = num(input.newc), unknown = cust - rep - newc;
  const budget = num(ctx.budget), laborBudget = num(ctx.laborBudget);
  const ach = budget > 0 ? net / budget : NaN;
  const cum = num(ctx.cumBefore) + net;
  const monthBudget = num(ctx.monthBudget);
  const labor = num(input.labor);
  const laborRate = net > 0 ? labor / net : NaN;
  // 人件費は「率」で判断する。売上が予算に届かない日は、使える人件費もその分少なくなる
  //   予算の率 = 人件費予算 ÷ 売上予算、売上に合わせた目安 = 実際の売上 × 予算の率
  const laborTargetRate = budget > 0 && laborBudget > 0 ? laborBudget / budget : NaN;
  const laborTarget = isFinite(laborTargetRate) ? net * laborTargetRate : NaN;
  const laborDiff = isFinite(laborTarget) ? laborTarget - labor : NaN; // プラス＝余裕、マイナス＝多い


  // 売上内訳（税込）と売上の照合
  const payTotal = pays.reduce((a, k) => a + num(p[k]), 0);
  const inPos = pays.filter((k) => outside.indexOf(k) < 0).reduce((a, k) => a + num(p[k]), 0);
  const posGross = taxIn ? num(input.sales) : num(input.sales) * 1.1;
  // 払戻（食券機で現金で返した分）：売上内訳は払戻前、売上は払戻後の数字なので、払戻を引いて照合する
  const refund = cfg.refund ? num(input.refund) : 0;
  // SalesViewの売上内訳（現金など）は、払戻を引いた後の数字。払戻は記録・報告に残すだけで、計算では引かない
  const payDiff = inPos - posGross;
  const payOk = Math.abs(payDiff) <= Math.max(50, posGross * 0.005);


  // 現金
  const places = cfg.places || [];
  const placeAmt = placeAmounts(cfg, input);
  const counted = places.reduce((a, k) => a + placeAmt[k], 0);
  const cashSales = num(p['現金']);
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
  // 売上に払戻前の「販売金額」を入れたとき：内訳（払戻後）との差が、ちょうど払戻の金額になる（12/4）
  const grossBeforeRefund = refund > 0 && Math.abs(payDiff + refund) < 1;
  if (grossBeforeRefund) errors.push(`売上が、売上内訳の合計より${yen(refund)}円（払戻と同じ金額）多くなっています。SalesViewの「販売金額」（払戻の前）を入れていませんか？「税込対象売上」（払戻を引いた後）を入れてください。`);
  else if (!payOk) warnings.push(`売上内訳の合計（レジ分 ${yen(inPos)}円）が、売上（税込 ${yen(posGross)}円）と${signed(payDiff)}円ずれています。入力を確認してください。`);
  // 税抜で入れる店舗：売上に税込の金額（売上内訳の合計と同じ）を入れたとき（12/14 川田）
  if (!taxIn && inPos > 0 && Math.abs(inPos - num(input.sales)) <= Math.max(50, inPos * 0.005)) errors.push(`純売上（税抜）に、税込の金額（売上内訳の合計 ${yen(inPos)}円と同じ）が入っているようです。税抜の売上を入れてください。`);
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
    '■ランチ・ディナー（税抜）',
    `ランチ${cfg.lunchTime ? '（' + cfg.lunchTime + '）' : ''} ${yen(lunchNet)}円（客単価${lc ? yen(lunchNet / lc) : '—'}円）`,
    `ディナー${cfg.dinnerTime ? '（' + cfg.dinnerTime + '）' : ''} ${yen(dinnerNet)}円（客単価${dc ? yen(dinnerNet / dc) : '—'}円）`,
  ]);
  const r100 = (x) => Math.round(Math.abs(x) / 100) * 100;
  block(isFinite(laborDiff)
    ? [`■人件費 ${yen(labor)}円`, `人件費率 ${pct(laborRate)}（予算 ${pct(laborTargetRate)}）`,
      `売上に対して ${r100(laborDiff) === 0 ? '目安どおり' : laborDiff > 0 ? `約${yen(r100(laborDiff))}円の余裕` : `約${yen(r100(laborDiff))}円多い`}（売上に合わせた目安 ${yen(r100(laborTarget))}円）`]
    : [`■人件費 ${yen(labor)}円`, `人件費率 ${pct(laborRate)}（予算未設定）`]);
  const payLines = pays.filter((k) => num(p[k]) > 0).map((k) => `${k} ${yen(num(p[k]))}円`);
  if (refund > 0) payLines.push(`払戻 ${yen(refund)}円（売上内訳はSalesViewの払戻後の数字）`);
  block(['■売上内訳'].concat(payLines.length ? payLines : ['—']));
  const cash = ['■現金'].concat(places.map((k) => `${k} ${yen(placeAmt[k])}円`));
  const bouTotal = cfg.cashDetail ? DENOMS.filter((x) => x[3] === '本').reduce((a, x) => a + num((input.cashDetail || {})[x[0]]) * x[2], 0) : 0;
  if (bouTotal > 0) cash.splice(2, 0, `（うち棒金 ${yen(bouTotal)}円）`);
  cash.push(`合計 ${yen(counted)}円`);
  cash.push(`差異 ${hasOpening ? signed(diff) + '円' : '計算できません'}`);
  if (hasOpening && !cashOk) cash.push(`理由：${input.reason || '未記入'}`);
  if (num(input.deposit) > 0 || num(input.cashOut) > 0 || num(input.otherIn) > 0) {
    cash.push(`${cfg.depositLabel === '今日の銀行入金' || !cfg.depositLabel ? '入金' : cfg.depositLabel} ${yen(num(input.deposit))}円／現金支出 ${yen(num(input.cashOut))}円／その他入金 ${yen(num(input.otherIn))}円`);
  }
  block(cash);
  if ((cfg.checks || []).length) block(['■確認'].concat((cfg.checks || []).map((c) => `${c} ${(input.checks || {})[c] ? 'OK' : '未'}`)));
  // まとめて報告する商品（例：ラーメン＝シュプリーム特製＋プラス味玉＋レギュラー）は、入力は別々・LINEは合計の1行
  const groupLines = (cfg.itemGroups || []).map((g) => `${g.name} ${g.parts.reduce((s, p) => s + num((input.items || {})[p]), 0)}${cfg.itemUnit || '個'}`);
  if ((cfg.items || []).length || groupLines.length) block(['■注力商品'].concat((cfg.items || []).map((it) => `${it} ${num((input.items || {})[it])}${cfg.itemUnit || '個'}`), groupLines));
  if ((cfg.counts || []).length) block(['■その他'].concat(cfg.counts.map((x) => `${x.name} ${num((input.counts || {})[x.name])}${x.unit}`)));
  // 営業分析表は「税込・デリバリー抜き」で入れるので、写すだけで合う数字を出す（12/19 隣人）
  if (taxIn && cfg.analysisUrl) block(['■営業分析表に入れる数字（税込）', `ランチ ${yen(num(input.lunchSales))}円`,
    `ディナー ${yen(num(input.sales) - num(input.lunchSales) - inPosDeliv)}円`, `テイクアウト ${yen(outsideGross + inPosDeliv)}円`]);
  if (cfg.analysisUrl) block([`営業分析表：${cfg.analysisUrl}`]);


  return {
    net, grossInput, posNet, outsideGross, lunchNet, dinnerNet, cust, unknown, ach, cum, labor, laborRate, laborDiff, laborTarget, laborTargetRate,
    payTotal, inPos, posGross, payDiff, payOk, refund, placeAmt, counted, cashSales, nonCash: grossInput - cashSales,
    theory, diff, cashOk, hasOpening, bigDiff: hasOpening && Math.abs(diff) >= 10000, errors, warnings, lineText: L.join('\n'),
  };
}


/**
 * 現金の連鎖を計算し直す（現金管理表と同じ式）。records は日付順。
 * 開店現金合計 = 手入力があればその値、なければ前の記録の実際現金合計（最初の行は initialOpening）
 */
/**
 * 定時報告：その時点の売上から、着地見込み・予算との差・次の一手を出す（入力画面とサーバーで同じ関数を使う）
 *   着地見込み = 今の純売上（税抜） ÷ その時間までにいつも出ている割合
 *   （予約人数で見込む時間は） = 今の純売上 + 夜の予約人数 × 夜の客単価 + 予約なしの夜の売上
 *   使っていい人件費 = 着地見込み × (人件費予算 ÷ 売上予算)。ただし最低人件費より下げない
 *   減らす人件費 = 人件費予算 − 使っていい人件費 → ÷ 平均時給 で時間に直す（0.5時間単位で切り上げ）
 *   売上で取り返すなら = 予算との差（あと何円）÷ 今の客単価（あと何人）
 *   ※シフトの予定人件費は、人件費予算どおりと見なす（らくしふの予定は取り込めないため）
 */
function computeTeiji(cfg, input, ctx) {
  const n = (v) => (v === '' || v == null || !isFinite(Number(v)) ? null : Number(v));
  const yen = (x) => Math.round(x).toLocaleString('ja-JP');
  const pct = (x) => (isFinite(x) ? (Math.round(x * 1000) / 10).toFixed(1) + '%' : '—');
  const signed = (x) => (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(Math.round(x)).toLocaleString('ja-JP');
  const errors = [];
  const time = n(input.time);
  const taxIn = cfg.teijiBasis === '税込';
  const salesIn = n(input.sales);
  const net = salesIn == null ? null : taxIn ? salesIn / 1.1 : salesIn;
  const holiday = !!input.holiday;
  const table = (holiday ? cfg.shareHoliday : cfg.shareWeekday) || {};
  const share = time != null && table[time] ? table[time] / 100 : null;
  const resv = n(input.resv);
  const useResv = time != null && (cfg.resvHours || []).indexOf(time) >= 0;
  if (time == null) errors.push('報告の時間を選んでください。');
  if (salesIn == null) errors.push('売上を入れてください。');
  if (useResv && resv == null) errors.push('夜の予約人数を入れてください（予約がなければ0）。');
  if (time != null && !useResv && !share) errors.push(`${time}時の「着地の割合」が設定シートにありません。`);


  let forecast = null, method = '';
  if (net != null && useResv && resv != null && cfg.dinnerUnit) {
    forecast = net + resv * cfg.dinnerUnit + (cfg.walkin || 0);
    method = `今の売上＋夜の予約${resv}人×${yen(cfg.dinnerUnit)}円${cfg.walkin ? `＋予約なし${yen(cfg.walkin)}円` : ''}`;
  } else if (net != null && share) {
    forecast = net / share;
    method = `今の売上÷${(share * 100).toFixed(1)}%（${holiday ? '土日祝' : '平日'}の${time}時）`;
  }
  if (forecast != null) forecast = Math.round(forecast / 100) * 100;
  // 割合が100%を超える時間（その日の最終が少し減る日がある）や丸めで、今の売上より少なくならないようにする
  if (forecast != null && forecast < net) forecast = Math.round(net);
  // 見込みが日によって大きくぶれる時間は、金額を出さない（「予算まであと◯円」だけ出す）
  const hideFc = !!(time != null && cfg.forecastFrom && time < cfg.forecastFrom);
  if (hideFc) { forecast = null; method = ''; }


  const budget = n(ctx.budget), lb = n(ctx.laborBudget), wage = n(cfg.wage);
  const labor = n(input.labor);
  const laborRate = labor != null && net ? labor / net : NaN;
  const gap = forecast != null && budget ? forecast - budget : null;
  const targetRate = budget && lb ? lb / budget : NaN;
  // 残りの人件費：前の回からの人件費の増え方（1時間あたり）× 全員が上がるまでの時間
  //   シフトの予定は取り込めないため、今のペースで最後まで働くと見なす。昼のペースで夜を見ないよう、残り4時間以内のときだけ使う
  const prevL = ctx.prevLabor || {};
  const prevT = Object.keys(prevL).map(Number).filter((h) => time != null && h < time && n(prevL[h]) != null).sort((a, b) => b - a)[0];
  const pace = labor != null && prevT != null ? (labor - Number(prevL[prevT])) / (time - prevT) : null;
  const hoursLeft = cfg.closeAt != null && time != null ? cfg.closeAt - time : null;
  const usePace = !!(pace > 0 && hoursLeft > 0 && hoursLeft <= 4);
  const planned = usePace ? pace * hoursLeft : null;
  const fLaborRate = usePace && forecast ? (labor + planned) / forecast : NaN;
  const lastTime = Math.max.apply(null, Object.keys(table).map(Number).concat([0]));
  const early = time != null && time < (cfg.decideFrom || 15);


  let action = '', cutHours = 0, needSales = 0, needCust = null, atMin = false;
  const custNow = n(input.cust);
  const toBudget = budget && net != null ? budget - net : null;
  const toBudgetCust = toBudget > 0 && custNow && net ? Math.ceil(toBudget / (net / custNow)) : null;
  if (forecast != null && budget && forecast < budget) {
    needSales = budget - forecast;
    if (custNow && net) needCust = Math.ceil(needSales / (net / custNow));
  }
  if (hideFc) action = !budget ? '予算が「予算」シートにないため、判断できません。'
    : toBudget != null && toBudget <= 0 ? '\u{1F7E2} もう予算に届いています。いつもどおりでOK'
    : `いつもどおり、呼び込み・おすすめ・追加注文の声かけを続ける（着地見込みは${cfg.forecastFrom}時の報告から出します）`;
  else if (forecast == null) action = '';
  else if (!budget) action = '予算が「予算」シートにないため、判断できません。';
  else if (forecast >= budget) action = '\u{1F7E2} このままでOK（いつもどおりで大丈夫）';
  else {
    let cut = 0;
    if (usePace && isFinite(targetRate) && wage) {
      // 使っていい人件費（1日分）− 今までの人件費 ＝ 残りに使っていい額。予定がそれを超えた分だけ減らす
      const allowedTotal = Math.max(forecast * targetRate, cfg.minLabor || 0);
      const over = Math.max(0, planned - (allowedTotal - labor));
      // 締めの最低人数は残す
      const maxCut = Math.max(0, planned - (cfg.closeMin || 0) * hoursLeft * wage);
      cut = Math.min(over, maxCut);
      atMin = over > 0 && maxCut <= 0;
    }
    cutHours = wage ? Math.ceil((cut / wage) * 2) / 2 : 0;
    const hrs = cutHours > 0 ? `人件費の調整を検討（約${cutHours}時間分）` : '';
    if (early) action = `\u{1F7E1} あと少し。声かけを少し増やす（呼び込み・おすすめ・追加注文）。人件費の調整は${cfg.decideFrom || 15}時の報告で検討`;
    else if (!hrs && atMin) action = `\u{1F7E1} 締めの最低人数のため、時間はこれ以上減らせません。声かけで売上を取りに行く（あと${yen(-gap)}円）`;
    else if (!hrs) action = `\u{1F7E1} あと少し。声かけを少し増やす（あと${yen(-gap)}円）`;
    else if (forecast / budget >= (cfg.pushLine || 90) / 100 && time < lastTime) action = `\u{1F7E1} あと少し。声かけを少し増やす（あと${yen(-gap)}円）。次の報告でも届かなければ、${hrs}`;
    else action = `\u{1F534} ${hrs}。締め作業を前倒しして、上がれる人から早めに上げる`;
  }


  const cust = n(input.cust), rep = n(input.rep) || 0, newc = n(input.newc) || 0;
  const unknown = cust == null ? null : cust - rep - newc;
  if (unknown != null && unknown < 0) errors.push('リピーター＋新規が、客数より多くなっています。');


  // LINEの文章（今の定時報告の形＋着地見込み）
  const d = String(input.date || '');
  let dl = d;
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) { const dt = new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))); dl = `${dt.getMonth() + 1}/${dt.getDate()}(${'日月火水木金土'[dt.getDay()]})`; }
  const L = [];
  L.push(`【定時報告】${dl} ${time != null ? time + ':00' : ''} ${cfg.displayName || cfg.store || ''}`);
  if (input.staff) L.push(`担当：${input.staff}`);
  L.push('');
  L.push(`本日の予算売上：${budget ? yen(budget) + '円' : '未設定'}`);
  if (taxIn) L.push(`総売上（税込）：${salesIn != null ? yen(salesIn) + '円' : ''}`);
  L.push(`純売上（税抜）：${net != null ? yen(net) + '円' : ''}`);
  L.push(`人件費：${labor != null ? yen(labor) + '円' : ''}`);
  L.push(`人件費率：${pct(laborRate)}`);
  L.push(`客数：${cust != null ? cust + '人' : ''}`);
  L.push(`リピーター：${rep}人`);
  L.push(`新規：${newc}人`);
  if (unknown != null) L.push(`不明：${unknown}人`);
  (cfg.teijiCounts || []).forEach((x) => { const v = n((input.counts || {})[x.name]); L.push(`${x.name}：${v != null ? (x.unit === '円' ? yen(v) : v) : 0}${x.unit}`); });
  if (useResv) L.push(`夜の予約：${resv != null ? resv : ''}人`);
  L.push('');
  // 予算まであと何円・何人（今の純売上と予算の差。見込みではないので、ずれない）
  const budgetLine = toBudget == null ? '予算まであと：—'
    : toBudget > 0 ? `予算まであと：${yen(toBudget)}円${toBudgetCust ? `（今の客単価で約${toBudgetCust}人）` : ''}`
    : `予算達成：${signed(-toBudget)}円`;
  if (hideFc) {
    L.push('■予算まで');
    L.push(budgetLine);
    L.push(`次の一手：${action || '—'}`);
  } else {
    L.push('■着地見込み' + (early ? '（この時間は目安）' : ''));
    L.push(`着地見込み：${forecast != null ? yen(forecast) + '円' : '—'}`);
    L.push(`予算との差：${gap != null ? signed(gap) + '円' : '—'}`);
    L.push(budgetLine);
    if (isFinite(fLaborRate)) L.push(`人件費率の見込み：${pct(fLaborRate)}（予算 ${pct(targetRate)}）`);
    L.push(`次の一手：${action || '—'}`);
  }
  // 「予算まであと◯円（約◯人）」は上に毎回出すので、ここは時間の目安だけ
  if (!hideFc && !early && needSales > 0 && cutHours > 0) L.push(`・時間で合わせるなら：あと約${cutHours}時間減らす`);


  return { errors, net, share, forecast, method, gap, needSales, needCust, atMin, budget, laborBudget: lb, laborRate, fLaborRate, targetRate, action, cutHours, unknown, early, useResv, hideFc, toBudget, toBudgetCust, lineText: L.join('\n') };
}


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
  // 記録の現金売上と入力の現金を比べる（どちらもSalesViewの払戻後の数字）
  setIf(n(out.pays['現金']), rec.cashSales, (v) => { out.pays['現金'] = v; });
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
function toNum(v) { const n = Number(String(v == null ? '' : v).replace(/[,，円%％]/g, '')); return String(v == null ? '' : v).trim() !== '' && isFinite(n) ? n : null; }
/** 「22時半」「22:30」「22.5」、シートの時刻（Date）→ 22.5。読めなければ null */
function parseClock(v) {
  if (v instanceof Date) return v.getHours() + v.getMinutes() / 60;
  const t = String(v == null ? '' : v).trim();
  let m = t.match(/^(\d{1,2})\s*[:：時]\s*(半|(\d{1,2})\s*分?)?$/);
  if (m) return Number(m[1]) + (m[2] === '半' ? 0.5 : m[3] ? Number(m[3]) / 60 : 0);
  m = t.match(/^\d{1,2}(\.\d+)?$/);
  return m ? Number(t) : null;
}
/** 「13:25.7,15:50.5」→ {13:25.7, 15:50.5} */
function parseShares(s) {
  const o = {};
  splitList(s).forEach((x) => { const [h, p] = x.split(/[:：]/); const hh = Number(h), pp = toNum(p); if (hh > 0 && pp > 0) o[hh] = pp; });
  return o;
}


function onOpen() {
  SpreadsheetApp.getUi().createMenu('閉店報告')
    .addItem('初期設定（シートを作る）', 'setup')
    .addItem('予算を営業分析表から取り込む', 'importBudgetsMenu')
    .addItem('10月の現金管理表を取り込む', 'importOldCashMenu')
    .addItem('現金の計算をやり直す', 'recomputeAllMenu')
    .addSeparator()
    .addItem('社長共有用の現金管理表を作る・更新する', 'updateShareMenu')
    .addSeparator()
    .addItem('毎日の確認の時間を設定し直す', 'setupKaitenMenu')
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
    // A列の項目名で行を探す（「（」より前の名前が同じならOK）。行がない設定は SETTING_ROWS の初期値を使う
    const base = (t) => String(t || '').split(/[（(]/)[0].trim();
    SETTING_ROWS.forEach((row) => {
      const r = v.findIndex((line, i) => i > 0 && base(line[0]) !== '' && base(line[0]) === base(row[1]));
      raw[row[0]] = r > 0 ? v[r][ci] : row[2][si];
    });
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
      itemUnit: String(raw.itemUnit || '個').trim(),
      cashDetail: String(raw.cashDetail || 'なし').trim() === 'あり',
      inPosDelivery: splitList(raw.inPosDelivery), depositLabel: String(raw.depositLabel || '今日の銀行入金').trim(),
      cashNote: String(raw.cashNote || '').trim(), openingNote: String(raw.openingNote || '').trim(),
      counts: splitList(raw.counts).map((x) => { const [name, unit] = x.split(/[:：]/); return { name: String(name || '').trim(), unit: String(unit || '件').trim() }; }).filter((x) => x.name),
      itemGroups: splitList(raw.itemGroups).map((x) => { const [name, parts] = x.split(/[=＝]/); return { name: String(name || '').trim(), parts: String(parts || '').split(/[+＋]/).map((p) => p.trim()).filter(Boolean) }; }).filter((g) => g.name && g.parts.length),
      // 定時報告
      teijiBasis: String(raw.teijiBasis || '税抜').trim(), teijiSalesLabel: String(raw.teijiSalesLabel || '').trim(),
      teijiCounts: splitList(raw.teijiCounts).map((x) => { const [name, unit] = x.split(/[:：]/); return { name: String(name || '').trim(), unit: String(unit || '件').trim() }; }).filter((x) => x.name),
      shareWeekday: parseShares(raw.shareWeekday), shareHoliday: parseShares(raw.shareHoliday),
      teijiHoursWeekday: splitList(raw.teijiHoursWeekday).map(Number).filter((n) => n > 0),
      teijiHoursHoliday: splitList(raw.teijiHoursHoliday).map(Number).filter((n) => n > 0),
      wage: toNum(raw.wage), minLabor: toNum(raw.minLabor), decideFrom: toNum(raw.decideFrom) || 15, closeAt: parseClock(raw.closeAt), closeMin: toNum(raw.closeMin) == null ? 2 : toNum(raw.closeMin), forecastFrom: toNum(raw.forecastFrom) || 0, pushLine: toNum(raw.pushLine) || 90,
      resvHours: splitList(raw.resvHours).map(Number).filter((n) => n > 0),
      dinnerUnit: toNum(raw.dinnerUnit), walkin: toNum(raw.walkin) || 0,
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


function doGet(e) {
  const q = (e && e.parameter) || {};
  if (q.page === 'kaiten') return kaitenPage_(q.shop || '', q.t || '', q.date || '');
  if (q.page === 'heiten') return kaitenPage_(q.shop || '', '', q.date || '', true);
  const t = HtmlService.createTemplateFromFile('index');
  t.computeSrc = computeReport.toString();
  t.placeSrc = placeAmounts.toString();
  t.denomsSrc = JSON.stringify(DENOMS);
  t.teijiSrc = computeTeiji.toString();
  t.checksSrc = buildChecks.toString();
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
  c.analysisUrl = pickAnalysisUrl(readMonthLinks(), store, key, c.analysisUrl); // その日の月の営業分析表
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
  const code = storeCode(store);
  return {
    code, closeItems: [], prepItems: [], // 締めの写真チェック・仕込みチェックは、開店時チェックのページへ移した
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
    cfg.analysisUrl = pickAnalysisUrl(readMonthLinks(), store, key, cfg.analysisUrl);
    const recs = recomputeCashChain(readRecords(store), initialOpening(store));
    const existing = recs.find((r) => r.date === key);
    if (existing && !overwrite) return { ok: false, needOverwrite: true };
    const ctx = apiContext(store, pin, key);
    const res = computeReport(cfg, input, ctx);
    if (res.errors.length) return { ok: false, errors: res.errors };
    const ck = buildChecks(ctx.closeItems, ctx.prepItems, input.chk);
    if (ck.errors.length) return { ok: false, errors: ck.errors };
    const lineText = res.lineText + (ck.text ? '\n\n' + ck.text : '');
    if (cfg.cashDetail) { input.cashPlaces = input.cashPlaces || {}; input.cashPlaces[cfg.places[0]] = res.placeAmt[cfg.places[0]]; }


    const rec = existing || { date: key };
    Object.assign(rec, {
      staff: input.staff, grossInput: Math.round(res.grossInput), cashSales: res.cashSales,
      cashOut: Number(input.cashOut) || '', deposit: Number(input.deposit) || '', otherIn: Number(input.otherIn) || '',
      counted: res.counted, memo: [input.cashOutMemo, input.memo].filter(Boolean).join('／'),
      place1: res.placeAmt[cfg.places[0]] || '', place2: res.placeAmt[cfg.places[1]] || '',
      net: Math.round(res.net), budget: ctx.budget || '', ach: isFinite(res.ach) ? res.ach : '', cum: Math.round(res.cum),
      lunchNet: Math.round(res.lunchNet), lunchCust: Number(input.lunchCust) || 0,
      dinnerNet: Math.round(res.dinnerNet), dinnerCust: Number(input.dinnerCust) || 0,
      rep: Number(input.rep) || 0, newc: Number(input.newc) || 0, unknown: res.unknown,
      labor: Number(input.labor) || 0, laborBudget: ctx.laborBudget || '', laborRate: isFinite(res.laborRate) ? res.laborRate : '',
      pays: cfg.pays.map((k) => `${k}:${Number((input.pays || {})[k]) || 0}`).join(' ') + (cfg.refund ? ` 払戻:${Number(input.refund) || 0}` : ''),
      delivery: Math.round(res.outsideGross) || '', reason: input.reason || '',
      items: cfg.items.map((k) => `${k}:${Number((input.items || {})[k]) || 0}`).concat((cfg.itemGroups || []).map((g) => g.parts.map((p) => `${p}:${Number((input.items || {})[p]) || 0}`).concat([`${g.name}合計:${g.parts.reduce((s, p) => s + (Number((input.items || {})[p]) || 0), 0)}`]).join(' ')), (cfg.counts || []).map((x) => `${x.name}:${Number((input.counts || {})[x.name]) || 0}${x.unit}`)).join(' '),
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
    // 閉店チェックの記録（次の日の朝の確認と「開店報告の記録」シート）。失敗しても送信は成功のままにする
    if (ctx.closeItems.length) { try { heitenRecord_(ctx.code, key, input.chk, ck); } catch (e) { console.error('閉店チェックの記録に失敗：' + e); } }
    // 送り直し（上書き）のときは、LINEの文章の先頭に【訂正】を付ける。グループにも流してもらうため
    return { ok: true, lineText: existing ? '【訂正】' + lineText : lineText, corrected: !!existing, warnings: res.warnings };
  } finally {
    lock.releaseLock();
  }
}


// ── 定時報告 ──────────────────────────────


const TEIJI_PREFIX = '定時_';
const TEIJI_COLS = [
  ['date', '日付'], ['time', '時刻'], ['staff', '担当者'], ['dayType', '曜日区分'], ['salesInput', '売上（入力）'],
  ['net', '純売上（税抜）'], ['labor', '人件費'], ['laborRate', '人件費率'], ['cust', '客数'], ['rep', 'リピーター'],
  ['newc', '新規'], ['unknown', '不明'], ['counts', '数えた項目'], ['resv', '夜の予約'], ['forecast', '着地見込み'],
  ['budget', '予算'], ['gap', '予算との差'], ['action', '次の一手'], ['method', '見込みの出し方'], ['inputJson', '入力内容'], ['submittedAt', '送信日時'],
];


function teijiSheet(store) {
  const book = ss();
  let s = book.getSheetByName(TEIJI_PREFIX + store);
  if (!s) {
    s = book.insertSheet(TEIJI_PREFIX + store);
    s.getRange(1, 1, 1, TEIJI_COLS.length).setValues([TEIJI_COLS.map((c) => c[1])]).setFontWeight('bold').setBackground('#eeeeee');
    s.setFrozenRows(1);
  }
  return s;
}


/** 定時報告の画面を開いたとき：設定・その日の予算・その日にもう送った時間 */
function apiTeijiContext(store, pin, key) {
  const cfgs = readConfigs(true);
  const c = checkPin(cfgs, store, pin);
  delete c.pin;
  const b = budgetFor(store, key);
  const s = ss().getSheetByName(TEIJI_PREFIX + store);
  const sent = [], prevLabor = {};
  if (s && s.getLastRow() > 1) {
    s.getRange(2, 1, s.getLastRow() - 1, 7).getValues().forEach((r) => {
      const d = r[0] instanceof Date ? dateKey(r[0]) : String(r[0]);
      if (d !== key) return;
      sent.push(Number(r[1]));
      if (r[6] !== '' && r[6] != null && isFinite(Number(r[6]))) prevLabor[Number(r[1])] = Number(r[6]); // G列＝人件費
    });
  }
  return { cfg: c, budget: b.budget, laborBudget: b.laborBudget, sent, prevLabor };
}


/** 定時報告の送信：計算をサーバー側でやり直してから、同じ日・同じ時間の行は上書き、なければ追加 */
function apiTeijiSubmit(store, pin, input) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const key = String(input.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) throw new Error('日付が正しくありません。');
    const ctx = apiTeijiContext(store, pin, key);
    const cfg = ctx.cfg;
    const r = computeTeiji(cfg, input, ctx);
    if (r.errors.length) return { ok: false, errors: r.errors };
    const rec = {
      date: key, time: Number(input.time), staff: input.staff || '', dayType: input.holiday ? '土日祝' : '平日',
      salesInput: Number(input.sales), net: Math.round(r.net), labor: input.labor === '' || input.labor == null ? '' : Number(input.labor),
      laborRate: isFinite(r.laborRate) ? r.laborRate : '', cust: input.cust === '' || input.cust == null ? '' : Number(input.cust),
      rep: Number(input.rep) || 0, newc: Number(input.newc) || 0, unknown: r.unknown == null ? '' : r.unknown,
      counts: (cfg.teijiCounts || []).map((x) => `${x.name}:${Number((input.counts || {})[x.name]) || 0}${x.unit}`).join(' '),
      resv: r.useResv ? Number(input.resv) : '', forecast: r.forecast == null ? '' : r.forecast, budget: r.budget || '',
      gap: r.gap == null ? '' : Math.round(r.gap), action: r.action, method: r.method,
      inputJson: JSON.stringify(input), submittedAt: Utilities.formatDate(new Date(), tz(), 'yyyy/MM/dd HH:mm'),
    };
    const s = teijiSheet(store);
    const row = TEIJI_COLS.map((c) => rec[c[0]]);
    let target = 0;
    if (s.getLastRow() > 1) {
      const v = s.getRange(2, 1, s.getLastRow() - 1, 2).getValues();
      v.forEach((x, i) => { const d = x[0] instanceof Date ? dateKey(x[0]) : String(x[0]); if (d === key && Number(x[1]) === rec.time) target = i + 2; });
    }
    if (!target) target = s.getLastRow() + 1;
    s.getRange(target, 1).setNumberFormat('@'); // 日付は「2026-11-28」の文字のまま保存する
    s.getRange(target, 1, 1, row.length).setValues([row]);
    return { ok: true, lineText: r.lineText };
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


/** 「2026/12」「2026年12月」や日付から 'yyyy-MM'。読めなければ '' */
function ymOfCell(v) {
  if (v instanceof Date) return dateKey(v).slice(0, 7);
  const m = /(\d{4})\s*[\/\-年.]\s*(\d{1,2})/.exec(String(v || ''));
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}`;
}

/** 「月別リンク」シートの行（A:月 B:店舗 C:営業分析表のリンク）。シートがなければ空 */
function readMonthLinks() {
  const sh = ss().getSheetByName(SHEET_MONTH_LINKS);
  if (!sh) return [];
  return parseMonthLinkRows(sh.getDataRange().getValues());
}
function parseMonthLinkRows(values) {
  return (values || []).slice(1).map((r) => ({
    ym: ymOfCell(r[0]), store: String(r[1] || '').replace(/\s/g, ''), url: String(r[2] || '').trim(),
  })).filter((x) => x.ym && STORES.indexOf(x.store) >= 0 && x.url);
}

/** その日（'yyyy-MM-dd'）の月の営業分析表のリンク。「月別リンク」になければ「設定」のリンク */
function pickAnalysisUrl(links, store, key, fallback) {
  const hit = links.filter((x) => x.store === store && x.ym === String(key || '').slice(0, 7)).pop();
  return hit ? hit.url : (fallback || '');
}

/** 予算を取り込む営業分析表：「設定」のリンク＋「月別リンク」にあるその店の月すべて（同じリンクは1回） */
function budgetSources(links, store, fallback) {
  const urls = (fallback ? [fallback] : []).concat(links.filter((x) => x.store === store).map((x) => x.url));
  return urls.filter((u, i) => urls.indexOf(u) === i);
}

/** 営業分析表から日別の売上予算・人件費予算を取り込み、「予算」シートを上書きする（その店舗・その月の分） */
function importBudgets() {
  const cfgs = readConfigs(false);
  const b = ss().getSheetByName(SHEET_BUDGET);
  const v = b.getDataRange().getValues();
  let rows = v.slice(1).filter((r) => r[0] !== '');
  const done = [], failed = [];
  const links = readMonthLinks();
  STORES.forEach((st) => {
    const c = cfgs[st];
    if (!c) return;
    budgetSources(links, st, c.analysisUrl).forEach((url) => {
      let got;
      try {
        got = withSpreadsheet(url, (book) => {
        const sh = book.getSheetByName('営業分析表');
        if (!sh) throw new Error(`${st}：営業分析表シートがありません。`);
        const vals = sh.getDataRange().getValues();
        const bi = colIndex(c.budgetCol), li = c.laborBudgetCol ? colIndex(c.laborBudgetCol) : -1;
        return vals.filter((r) => r[0] instanceof Date).map((r) => [r[0], st, r[bi], li >= 0 ? r[li] : '']);
        });
      } catch (e) { failed.push(`${st}：${e.message}`); return; } // 1つ読めなくても、ほかの月・店は取り込む
      if (!got.length) return;
      const ym = dateKey(got[0][0]).slice(0, 7);
      rows = rows.filter((r) => !(String(r[1]) === st && (r[0] instanceof Date ? dateKey(r[0]) : String(r[0])).slice(0, 7) === ym));
      rows = rows.concat(got);
      done.push(`${st}（${ym}・${got.length}日分）`);
    });
  });
  if (b.getLastRow() > 1) b.getRange(2, 1, b.getLastRow() - 1, 4).clearContent();
  if (rows.length) b.getRange(2, 1, rows.length, 4).setValues(rows);
  if (failed.length) done.push('読めなかったもの：' + failed.join('／'));
  return done;
}

/** 毎朝6:30ごろに自動で動く：予算を営業分析表から取り込む（月が変わっても「月別リンク」の新しい月の予算が入る）。
 *  読めないリンクがあったときだけ、石川さんにLINEで知らせる */
function importBudgetsDaily() {
  const done = importBudgets();
  const bad = done.filter((x) => x.indexOf('読めなかったもの') === 0);
  const admin = PropertiesService.getScriptProperties().getProperty('ADMIN_ID');
  if (bad.length && admin) linePush(admin, '【予算の自動取り込み】\n' + bad.join('\n'));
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


// ═══════════════════════════════════════════
// 開店報告（開店時チェックの画面・LINEのBot）
//   スタッフの画面：このウェブアプリのURL に ?page=kaiten&shop=shirokichi（隣人は shop=rinjin、川田は shop=kawata）を付けたもの
//   チェック項目：このファイルの「開店チェック_店舗名」シート（石川さんだけ編集）
//   閉店チェック：閉店報告の画面の中で出す（その日の報告のときだけ）。項目は「閉店チェック_店舗名」シート
//     （?page=heiten&shop=… の別ページも残してあるが、使わない）
//     閉店の時間は日によって違うので締切はなし。次の日の朝6:20ごろに、前の日の分を確認する
//   LINEのキー：プロジェクトの設定 → スクリプト プロパティ に LINE_TOKEN（コードには書かない）
// ═══════════════════════════════════════════


const KAITEN = {
  shirokichi: {
    store: '四郎吉', name: 'とんかつ四郎吉',
    orderId: '11vqdRSozQ1LA7WywkWh1gJ-oLMElGAVeLKGFpK75HBo', // 発注表（「臨時休み」「発注の状況」を読む）
    sessions: [
      { id: '11', head: '定時報告・売上／人件費管理（とんかつ四郎吉）\n① 開店時チェック｜11:00', deadline: '11:00' },
      { id: '17', head: '定時報告・売上／人件費管理（とんかつ四郎吉）\n④ 開店時チェック｜17:00', deadline: '17:00' },
    ],
    closing: [{ id: '閉店', head: 'とんかつ四郎吉閉店\n締めの写真チェック', deadline: '', close: true }],
  },
  rinjin: {
    store: '駄目な隣人', name: '駄目な隣人',
    orderId: '', // 発注表はまだつないでいない（【昨日】に発注の行は出ない）
    sessions: [
      { id: '11', head: '定時報告・売上／人件費管理（駄目な隣人）\n開店時チェック（ランチ）｜11:00', deadline: '11:00' },
      { id: '17', head: '定時報告・売上／人件費管理（駄目な隣人）\n開店時チェック（ディナー）｜17:00', deadline: '17:00' },
    ],
    closing: [{ id: '閉店', head: '駄目な隣人閉店\n締めの写真チェック', deadline: '', close: true }],
  },
  kawata: {
    store: '鰻川田', name: '鰻 川田',
    orderId: '', // 発注表はまだつないでいない（【昨日】に発注の行は出ない）
    sessions: [
      { id: '11', head: '定時報告・売上／人件費管理（鰻 川田）\n開店時チェック（ランチ）｜11:30', deadline: '11:30' },
      { id: '17', head: '定時報告・売上／人件費管理（鰻 川田）\n開店時チェック（ディナー）｜17:00', deadline: '17:00' },
    ],
    closing: [{ id: '閉店', head: '鰻川田閉店\n締めの写真チェック', deadline: '', close: true }],
  },
};
const KT_ITEMS = '開店チェック_', HT_ITEMS = '閉店チェック_';
const KT_LOG = '開店報告の記録';


function ktNow() { return Utilities.formatDate(new Date(), tz(), 'HH:mm'); }
function ktToday() { return dateKey(new Date()); }
function ktShift(iso, n) { const p = iso.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10); }
function ktIso(v) {
  if (v instanceof Date) return dateKey(v);
  const m = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/.exec(String(v || '').trim());
  return m ? `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}` : '';
}
function ktAddMin(hm, n) { const p = hm.split(':').map(Number), t = p[0] * 60 + p[1] + n; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; }
function ktSess(code, sid) { const K = KAITEN[code]; return K.sessions.concat(K.closing || []).find((x) => x.id === sid); }
/** 閉店チェックを夜中0時すぎに送ったときは、前の日の分にする */
function ktDay(S) { return S && S.close && ktNow() < '05:00' ? ktShift(ktToday(), -1) : ktToday(); }
/** 記録の「回」：開店は締切（11:00など）、閉店は「閉店」 */
function ktLab(S) { return S.prep ? '仕込み' : S.close ? '閉店' : S.deadline; }
function ktYen(n) { return Math.round(Number(n)).toLocaleString('ja-JP') + '円'; }


/** 見出し（A列が head の行）から下を読む */
function ktTable(sh, head) {
  if (!sh) return null;
  const v = sh.getDataRange().getValues();
  const h = v.findIndex((r, i) => i < 10 && String(r[0]).replace(/\s/g, '') === head);
  if (h < 0) return null;
  const heads = v[h].map((x) => String(x).replace(/\s/g, ''));
  return { col: (name) => heads.findIndex((x) => x.indexOf(name) === 0), rows: v.slice(h + 1) };
}


/** チェック項目。「使う」が「いいえ」の項目は出さない。「時間」が「11時だけ」などの項目は、その回だけ出す。
 *  閉店チェックは「閉店チェック_店舗名」シート。名前に「あれば」が入った項目は、写真がなくても送れる */
function kaitenItems(code, sid) {
  const S = ktSess(code, sid), close = !!(S && S.close);
  const t = ktTable(ss().getSheetByName((close ? HT_ITEMS : KT_ITEMS) + KAITEN[code].store), '項目');
  if (!t) return [];
  // 「17時の順番」のような列があれば、その回はその列に番号がある項目だけを、番号の順に出す
  const c = { n: t.col('項目'), p: t.col('写真の枚数'), h: t.col('撮るもの'), use: t.col('使う'), tm: t.col('時間'), o: close ? -1 : t.col(sid + '時の順番') };
  const g = (r, i) => (i < 0 ? '' : r[i]);
  let list = t.rows.map((r) => ({ n: String(g(r, c.n) || '').trim(), p: Number(g(r, c.p)) || 0, h: String(g(r, c.h) || ''), use: String(g(r, c.use) || ''), tm: String(g(r, c.tm) || '').replace(/\s/g, ''), o: Number(g(r, c.o)) || 0 }))
    .filter((x) => x.n && !/いいえ|×|✕|使わない/.test(x.use) && (close || !x.tm || x.tm.indexOf(sid) >= 0));
  if (list.some((x) => x.o > 0)) list = list.filter((x) => x.o > 0).sort((a, b) => a.o - b.o);
  return list.map((x) => (/あれば/.test(x.n) ? { n: x.n, p: x.p, h: x.h, opt: true } : { n: x.n, p: x.p, h: x.h }));
}


// ── ポジション：「スタッフ_店舗名」シートがある店だけ、開店時チェック（ランチ・17時）の最初に出す
//   シートは「名前」列にスタッフ、「担当」列にポジション（責任者・キッチン・ホール・ドリンク など）を並べる
const POS_SHEET = 'スタッフ_';
function posConfig(store) {
  const t = ktTable(ss().getSheetByName(POS_SHEET + store), '名前');
  if (!t) return null;
  const cn = t.col('名前'), cr = t.col('担当');
  const pick = (c) => (c < 0 ? [] : t.rows.map((r) => String(r[c] || '').trim()).filter(Boolean));
  const names = pick(cn), roles = pick(cr);
  return roles.length ? { names, roles } : null;
}
/** ポジションの入力チェック（ページと同じ決まり）。pos：[{name, roles:[]}] */
function posErrors(pos, roles) {
  const e = [];
  if (!Array.isArray(pos) || !pos.length) return ['ポジションを入れてください。'];
  if (pos.some((x) => !String(x.name || '').trim())) e.push('ポジション：名前を選んでください。');
  if (pos.some((x) => !(x.roles || []).length)) e.push('ポジション：担当がない人がいます。');
  const nm = pos.map((x) => String(x.name || '').trim()).filter(Boolean);
  if (new Set(nm).size < nm.length) e.push('ポジション：同じ名前が2回選ばれています。');
  if (roles.indexOf('責任者') >= 0 && pos.filter((x) => (x.roles || []).indexOf('責任者') >= 0).length !== 1) e.push('ポジション：責任者を1人選んでください。');
  const lack = roles.filter((r) => r !== '責任者' && !pos.some((x) => (x.roles || []).indexOf(r) >= 0));
  if (lack.length) e.push(`ポジション：${lack.join('・')}の担当がいません。`);
  return e;
}
function posLine(pos) { return pos.map((x) => String(x.name).trim() + ((x.roles || []).indexOf('責任者') >= 0 ? '（責任者）' : '') + '：' + (x.roles || []).filter((r) => r !== '責任者').join('・')).join('／'); }


function kaitenPage_(code, sid, dateOverride, close) {
  const K = KAITEN[code];
  if (!K || (close && !K.closing)) return HtmlService.createHtmlOutput('<p style="font-size:18px;padding:20px">URLが違います。石川さんに正しいURLを確認してください。</p>');
  const list = close ? K.closing : K.sessions;
  const P = close ? null : posConfig(K.store);
  // ポジションの人数の最初の値：ランチ2人、17時3人（画面の［－］［＋］で変えられる）
  const sessions = list.map((x) => Object.assign({ id: x.id, head: x.head, deadline: x.deadline, close: !!x.close, items: kaitenItems(code, x.id), day: dateOverride || ktDay(x) },
    P && !x.close ? { pos: { names: P.names, roles: P.roles, n: x.id === '11' ? 2 : 3 } } : {}));
  // 仕込みチェック：「仕込みチェック_店舗名」シートに項目がある店だけ、開店時チェックのページに切り替えで出す
  const prep = close ? [] : prepItems(K.store);
  if (prep.length) sessions.push({ id: PREP_SID, head: K.name + '\n仕込みチェック', deadline: '', prep: true, items: prep, day: dateOverride || ktDay({ close: true }) });
  // 締めの写真チェックも、このページで切り替えて送る（閉店報告は数字だけ。ご飯のあとに写真を送れるように）
  const cl = close ? [] : (K.closing || []).map((x) => ({ id: x.id, head: x.head, deadline: '', close: true, items: kaitenItems(code, x.id), day: dateOverride || ktDay(x) })).filter((x) => x.items.length);
  sessions.push(...cl);
  // 夜（20時〜朝5時）は、仕込みチェックを送る前は仕込み、送ったあとは締めの写真チェックから出す
  const now = ktNow(), night = now >= '20:00' || now < '05:00';
  const prepSent = prep.length && ktGet(code, ktDay({ close: true }), PREP_SID);
  const nightDef = prep.length && !prepSent ? PREP_SID : cl.length ? cl[0].id : prep.length ? PREP_SID : '';
  const def = close ? list[0].id : sessions.some((x) => x.id === sid) ? sid
    : night && nightDef ? nightDef : now >= '14:00' && K.sessions.length > 1 ? K.sessions[1].id : K.sessions[0].id;
  const t = HtmlService.createTemplateFromFile('kaiten');
  t.checksSrc = buildChecks.toString();
  t.posSrc = posErrors.toString();
  t.payload = JSON.stringify({ code, shop: K.name, today: sessions.find((x) => x.id === def).day, sessions, sid: def }).replace(/</g, '\\u003c');
  return t.evaluate().setTitle(K.name + (close ? ' 閉店チェック' : ' 開店時チェック')).addMetaTag('viewport', 'width=device-width, initial-scale=1');
}


// ── ページから送る（写真つき） ─────────────
//   本部のBotが入っているグループには「報告チェック」が入れない（LINEの決まりで公式アカウントは1グループに1つ）。
//   そのため、チェックはページで送信したときに行い、写真もページから受け取ってドライブに保存する。
const KT_PHOTO_ROOT = '開店チェックの写真';
function ktPhotoRoot_() {
  const P = PropertiesService.getScriptProperties();
  const id = P.getProperty('KT_PHOTO_FOLDER');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* 作り直す */ } }
  const ps = DriveApp.getFileById(ss().getId()).getParents();
  const f = (ps.hasNext() ? ps.next() : DriveApp.getRootFolder()).createFolder(KT_PHOTO_ROOT);
  P.setProperty('KT_PHOTO_FOLDER', f.getId());
  return f;
}
function ktSub_(parent, name) { const it = parent.getFoldersByName(name); return it.hasNext() ? it.next() : parent.createFolder(name); }
function ktPhotoFolder_(code, iso, sid) { return ktSub_(ktSub_(ktPhotoRoot_(), iso), KAITEN[code].store + '_' + sid + (/^\d+$/.test(sid) ? '時' : '')); }

/** 写真を1枚受け取って保存する（撮った・選んだ順に1枚ずつ届く） */
function apiKaitenPhoto(p) {
  const K = KAITEN[p && p.code];
  if (!K || !ktSess(p.code, p.sid)) throw new Error('URLが違います。ページを開き直してください。');
  const name = String(p.name || '').replace(/[\\/:*?"<>|]/g, '').slice(0, 40);
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || '')) ? String(p.date) : ktDay(ktSess(p.code, p.sid));
    const folder = ktPhotoFolder_(p.code, iso, p.sid);
    const blob = Utilities.newBlob(Utilities.base64Decode(p.data), 'image/jpeg', `${String(Number(p.i) + 1).padStart(2, '0')}-${Number(p.k) + 1}_${name}.jpg`);
    return folder.createFile(blob).getId();
  } finally { lock.releaseLock(); }
}

/** チェックを送信：記録して、画面に出す確認の文を返す */
function apiKaitenSubmit(p) {
  const code = p && p.code, K = KAITEN[code], S = K && ktSess(code, p.sid);
  if (!S) throw new Error('URLが違います。ページを開き直してください。');
  const iso = ktDay(S), items = kaitenItems(code, S.id), got = {};
  const P = S.close || S.prep ? null : posConfig(K.store);
  if (P) { const pe = posErrors(p.pos, P.roles); if (pe.length) throw new Error(pe.join(' ')); }
  (p.marks || []).forEach((m) => { got[String(m.n)] = m; });
  const ng = [], miss = [], pm = [], keep = {};
  let ph = 0;
  items.forEach((it) => {
    const m = got[it.n];
    if (!m) { miss.push(it.n); return; }
    const ids = (m.ph || []).filter(Boolean);
    ids.forEach((id) => { keep[id] = true; });
    ph += ids.length;
    if (!m.on) ng.push({ n: it.n, r: String(m.r || '').trim() });
    else if (ids.length < it.p && !it.opt) pm.push(`${it.n} ${ids.length}／${it.p}枚`);
  });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  let rep, url = '';
  try {
    // 撮り直して使わなくなった写真は消す
    try {
      const folder = ktPhotoFolder_(code, iso, S.id), fs = folder.getFiles();
      while (fs.hasNext()) { const f = fs.next(); if (!keep[f.getId()]) f.setTrashed(true); }
      url = folder.getUrl();
    } catch (e) { console.error('写真の整理に失敗：' + e); }
    const prev = ktGet(code, iso, S.id);
    rep = { ng, miss, pm, need: items.reduce((a, b) => a + (b.opt ? 0 : b.p), 0), ph, t: ktNow(), n: prev ? (prev.n || 1) + 1 : 1, via: 'page' };
    if (P) rep.pos = posLine(p.pos);
    ktSet(code, iso, S.id, rep);
    ktLog(code, iso, S, rep, url);
  } finally { lock.releaseLock(); }
  return { ok: !ng.length && !miss.length && !pm.length, text: kaitenReplyText(code, iso, S, rep) };
}

// ── LINE ──────────────────────────────


function lineToken() { return PropertiesService.getScriptProperties().getProperty('LINE_TOKEN') || ''; }
function lineApi(path, body) {
  const tk = lineToken(); if (!tk) { console.error('LINE_TOKEN が設定されていません（プロジェクトの設定 → スクリプト プロパティ）'); return; }
  const res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/' + path, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + tk }, payload: JSON.stringify(body),
  });
  // LINEに断られたときは、理由を「実行数」の画面に残す（トークン切れなどに気づけるように）
  if (res.getResponseCode() !== 200) console.error(`LINEの${path}が失敗：${res.getResponseCode()} ${res.getContentText()}`);
}
function lineReply(token, text) { lineApi('reply', { replyToken: token, messages: [{ type: 'text', text: text.slice(0, 4900) }] }); }
function linePush(to, text) { lineApi('push', { to, messages: [{ type: 'text', text: text.slice(0, 4900) }] }); }


function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents); } catch (x) { return ContentService.createTextOutput('ng'); }
  (body.events || []).forEach((ev) => { try { handleLine(ev); } catch (x) { console.error(x); } });
  return ContentService.createTextOutput('ok');
}


function handleLine(ev) {
  const P = PropertiesService.getScriptProperties();
  const src = ev.source || {}, gid = src.groupId || src.roomId || '';
  if (ev.type === 'join' && ev.replyToken) { lineReply(ev.replyToken, '開店報告の確認をします。開店時チェックの報告が届いたら、抜けの確認と本日の目標を返信します。'); return; }
  if (ev.type !== 'message') return;
  const m = ev.message || {};
  // 1対1のトークで「石川登録」→ 締切後の確認の通知先にする（最初の1人だけ）
  if (!gid && m.type === 'text' && m.text.trim() === '石川登録') {
    if (P.getProperty('ADMIN_ID')) { lineReply(ev.replyToken, 'すでに登録されています。'); return; }
    P.setProperty('ADMIN_ID', src.userId);
    lineReply(ev.replyToken, '登録しました。開店時チェックの締切の時点で問題があるときだけ、ここにお知らせします。');
    return;
  }
  if (!gid) return;
  const today = ktToday();
  if (m.type === 'image') {
    const code = P.getProperty('grp|' + gid); if (!code || !KAITEN[code]) return;
    const lock = LockService.getScriptLock(); lock.waitLock(15000);
    try {
      // 開店報告のあと、締切＋1時間までの写真だけ数える（遅い方の回から）
      const now = ktNow(), list = KAITEN[code].sessions.slice().reverse();
      for (const S of list) {
        const r = ktGet(code, today, S.id);
        if (r && r.t <= now && now <= ktAddMin(S.deadline, 60)) { r.ph = (r.ph || 0) + 1; ktSet(code, today, S.id, r); return; }
      }
    } finally { lock.releaseLock(); }
    return;
  }
  if (m.type !== 'text' || m.text.indexOf('開店時チェック') < 0) return;
  const code = Object.keys(KAITEN).find((k) => m.text.indexOf(KAITEN[k].name) >= 0);
  if (!code) return;
  const K = KAITEN[code];
  const S = K.sessions.find((x) => m.text.indexOf('｜' + x.deadline) >= 0 || m.text.indexOf('|' + x.deadline) >= 0) || K.sessions[0];
  P.setProperty('grp|' + gid, code);
  const rep = parseKaiten(code, S.id, m.text);
  const prev = ktGet(code, today, S.id);
  rep.ph = prev ? prev.ph || 0 : 0; rep.t = ktNow(); rep.n = prev ? (prev.n || 1) + 1 : 1;
  ktSet(code, today, S.id, rep);
  ktLog(code, today, S, rep);
  lineReply(ev.replyToken, kaitenReplyText(code, today, S, rep));
}


/** 報告文を読む：「⭕ 項目📷3」「✕ 項目📷1」「→ 理由」（前の形「項目：⭕（写真3）」も読める） */
function parseKaiten(code, sid, text) {
  const items = kaitenItems(code, sid), got = {};
  let last = null;
  text.split(/\r?\n/).forEach((ln) => {
    const s = ln.trim();
    if (/^→/.test(s) && last) { got[last].r = s.replace(/^→\s*/, ''); return; }
    const nw = /^(⭕|○|◯|✕|×|✖|❌)\s*(.+?)\s*(?:📷\s*\d+)?$/.exec(s);
    if (nw) { last = nw[2].trim(); got[last] = { ok: /⭕|○|◯/.test(nw[1]), r: '' }; return; }
    const mm = /^(.+?)[：:]\s*(⭕|○|◯|OK|ok|✕|×|✖|❌|NG|ng)/.exec(s);
    if (mm) { last = mm[1].trim(); got[last] = { ok: /⭕|○|◯|OK|ok/.test(mm[2]), r: '' }; }
  });
  const ng = [], miss = [];
  items.forEach((it) => { const g = got[it.n]; if (!g) miss.push(it.n); else if (!g.ok) ng.push({ n: it.n, r: g.r }); });
  return { ng, miss, need: items.reduce((a, b) => a + b.p, 0) };
}


function kaitenReplyText(code, iso, S, rep) {
  const K = KAITEN[code];
  // 回の名前：「11:00」→「11時」（分があるときは「11:30」のまま）
  const lab = /:00$/.test(S.deadline) ? Number(S.deadline.split(':')[0]) + '時' : S.deadline;
  const pm = rep.pm || [];
  const issues = rep.miss.length + rep.ng.length + pm.length;
  const what = S.close ? '閉店チェック' : `${lab}の開店報告`;
  const L = [issues ? `⚠️ ${what}　確認${issues}件` : `✅ ${what}OK`];
  if (rep.miss.length) L.push('', S.close ? '【送り直し】' : `【${S.deadline}までに送り直し】`, ...rep.miss.map((n) => `・${n}：報告なし`));
  if (pm.length) L.push('', '【写真が足りない】', ...pm.map((x) => '・' + x));
  if (rep.ng.length) L.push('', '【✕の項目】', ...rep.ng.map((x) => (x.r ? `・${x.n}\n　→ ${x.r}` : `・${x.n}：理由を書いて\n　送り直してください`)));
  const g = S.close ? null : ktGoal(code, iso);
  if (g && (g.sales || g.labor)) {
    L.push('', '【今日の目標】');
    if (g.sales) L.push('売上　' + ktYen(g.sales));
    if (g.labor) L.push('人件費 ' + ktYen(g.labor) + (g.hours ? `\n（${g.hours}時間まで）` : ''));
  }
  if (S.id === K.sessions[0].id) { // 昨日のことは朝の回だけ
    const y = ktShift(iso, -1);
    if (!ktClosed(code, y)) L.push('', '【昨日】', ...[ktReports(code, y), ktOrder(code, y)].filter(Boolean));
  }
  if (rep.via === 'page') { if (!pm.length && rep.ph) L.push('', `📷 写真${rep.ph}枚 保存しました`); }
  else if (rep.need) L.push('', `📷 写真${rep.need}枚を番号順に`);
  return L.join('\n');
}


/** 本日の目標：「予算」シートの売上予算・人件費予算。時間＝人件費予算÷設定の平均時給（小数1桁で切り捨て） */
function ktGoal(code, iso) {
  const st = KAITEN[code].store, b = budgetFor(st, iso);
  if (!b.budget && !b.laborBudget) return null;
  const wage = (readConfigs(false)[st] || {}).wage;
  return { sales: Number(b.budget) || 0, labor: Number(b.laborBudget) || 0, hours: wage && b.laborBudget ? Math.floor((b.laborBudget / wage) * 10) / 10 : 0 };
}


/** 発注表の「臨時休み」で、業者名が「店」の日は休み */
function ktClosed(code, iso) {
  if (!KAITEN[code].orderId) return false;
  try {
    const t = ktTable(SpreadsheetApp.openById(KAITEN[code].orderId).getSheetByName('臨時休み'), '業者名');
    return !!t && t.rows.some((r) => String(r[0]).trim() === '店' && ktIso(r[1]) === iso);
  } catch (e) { return false; }
}


/** 昨日の定時報告（「定時_店舗名」シート）と閉店報告（「記録_店舗名」シート）が届いているか */
function ktReports(code, iso) {
  const st = KAITEN[code].store, cfg = readConfigs(false)[st] || {};
  const sh = ss().getSheetByName(TEIJI_PREFIX + st);
  const sent = {};
  let kubun = '';
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach((r) => { if (ktIso(r[0]) === iso) { sent[Number(r[1])] = true; if (r[3]) kubun = String(r[3]); } });
  const want = ktTeijiHours(cfg, iso, kubun);
  const miss = want.filter((h) => !sent[h]);
  const teiji = want.length ? `定時報告 ${want.length - miss.length}／${want.length}回${miss.length ? `\n　⚠️ ${miss.map((h) => h + '時').join('・')}が未送信` : ' ✅'}` : '';
  const rec = ss().getSheetByName(REC_PREFIX + st);
  let closed = false;
  if (rec && rec.getLastRow() > 1) closed = rec.getRange(2, 1, rec.getLastRow() - 1, 1).getValues().some((r) => ktIso(r[0]) === iso);
  return [teiji, `閉店報告 ${closed ? '✅' : '⚠️ 未送信'}`].filter(Boolean).join('\n');
}


/** その日に送る定時報告の回。平日か土日祝かは、その日の報告の曜日区分で決める（報告がない日は、土日なら土日祝） */
function ktTeijiHours(cfg, iso, kubun) {
  const p = iso.split('-').map(Number), dow = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
  const holiday = kubun ? !/平日/.test(kubun) : dow === 0 || dow === 6; // 曜日区分は「平日」か「土日祝」
  const list = holiday ? cfg.teijiHoursHoliday : cfg.teijiHoursWeekday;
  if (list && list.length) return list.slice().sort((a, b) => a - b);
  return Object.keys(Object.assign({}, cfg.shareWeekday || {}, cfg.shareHoliday || {})).map(Number).sort((a, b) => a - b);
}

/** 昨日の発注（発注アプリが発注表の「発注の状況」シートに書く記録） */
function ktOrder(code, iso) {
  let t = null;
  if (!KAITEN[code].orderId) return '';
  try { t = ktTable(SpreadsheetApp.openById(KAITEN[code].orderId).getSheetByName('発注の状況'), '日付'); } catch (e) { return ''; }
  const row = t ? t.rows.find((r) => ktIso(r[0]) === iso) : null;
  if (!row) return '発注 ⚠️ 記録なし\n　（発注アプリが開かれていません）';
  const w = [];
  if (String(row[3] || '').trim()) w.push('在庫未入力 ' + row[3]);
  if (String(row[4] || '').trim()) w.push('未注文 ' + row[4]);
  return w.length ? '発注 ⚠️\n' + w.map((x) => '　' + x).join('\n') : `発注 ✅\n　在庫入力 ${row[1]}品／注文 ${row[2]}業者`;
}


// ── 記録 ──────────────────────────────


function ktGet(code, iso, sid) { const v = PropertiesService.getScriptProperties().getProperty(`kt|${code}|${iso}|${sid}`); return v ? JSON.parse(v) : null; }
function ktSet(code, iso, sid, r) { PropertiesService.getScriptProperties().setProperty(`kt|${code}|${iso}|${sid}`, JSON.stringify(r)); }
function ktLogSheet() {
  let sh = ss().getSheetByName(KT_LOG);
  if (!sh) {
    sh = ss().insertSheet(KT_LOG);
    sh.appendRow(['日付', '店舗', '回', '送った時刻', '何回目', '✕の項目', '報告にない項目', '写真（必要枚数）', '締切後の確認', '写真フォルダ', 'ポジション']);
  }
  if (!sh.getRange(1, 10).getValue()) sh.getRange(1, 10).setValue('写真フォルダ');
  if (!sh.getRange(1, 11).getValue()) sh.getRange(1, 11).setValue('ポジション');
  return sh;
}
function ktLog(code, iso, S, r, url) {
  const sh = ktLogSheet(), row = sh.getLastRow() + 1;
  sh.getRange(row, 1, 1, 4).setNumberFormat('@');
  const photo = S.prep ? (r.staff ? '担当：' + r.staff : '') : r.via === 'page' ? `${r.ph}枚（必要${r.need}枚）` : r.need;
  sh.getRange(row, 1, 1, 11).setValues([[iso, KAITEN[code].store, ktLab(S), r.t, r.n, r.ng.map((x) => x.n + (x.r ? `（${x.r}）` : '')).join('、'), r.miss.join('、'), photo, '', url || '', r.pos || '']]);
}
function ktMark(code, iso, dl, txt) {
  const sh = ktLogSheet(), n = sh.getLastRow();
  if (n < 2) return;
  const a = sh.getRange(2, 1, n - 1, 3).getValues();
  for (let i = a.length - 1; i >= 0; i--) {
    if (ktIso(a[i][0]) === iso && String(a[i][1]) === KAITEN[code].store && String(a[i][2]) === dl) { sh.getRange(i + 2, 9).setValue(txt); return; }
  }
}


/** 締切すぎに動く：問題がある店だけ、石川さんに1通 */
function kaitenCheck11() { kaitenCheck('11', '11:00'); ktCleanPhotos_(); }
function kaitenCheck1130() { kaitenCheck('11', '11:30'); }
/** 30日より前の写真フォルダをゴミ箱へ */
function ktCleanPhotos_() {
  try {
    const cut = ktShift(ktToday(), -30), it = ktPhotoRoot_().getFolders();
    while (it.hasNext()) { const f = it.next(); if (/^\d{4}-\d{2}-\d{2}$/.test(f.getName()) && f.getName() < cut) f.setTrashed(true); }
  } catch (e) { console.error('古い写真の整理に失敗：' + e); }
}
function kaitenCheck17() { kaitenCheck('17', '17:00'); }
/** 閉店チェック：締切はなし。次の日の朝に、前の日の分（未提出・✕・写真不足）を確認する */
function heitenCheck() { kaitenCheck('閉店', '', ktShift(ktToday(), -1)); prepCheck(ktShift(ktToday(), -1)); }
/** 締切の15分の余裕が終わったあとに動く。deadline を渡すと、その締切の店だけを見る（四郎吉11:00と川田11:30を分けるため） */
// 締切のあと、この分数までに送れば遅れにしない（12/25 石川さん：毎日間に合っていないので15分の余裕）
const KT_GRACE = 15;
function ktAddMin(hm, m) { const [h, mi] = String(hm).split(':').map(Number), t = h * 60 + mi + m; return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); }
function kaitenCheck(sid, deadline, day) {
  const admin = PropertiesService.getScriptProperties().getProperty('ADMIN_ID');
  const iso = day || ktToday(), lines = [];
  let label = '';
  Object.keys(KAITEN).forEach((code) => {
    const K = KAITEN[code], S = ktSess(code, sid);
    if (!S || (deadline && S.deadline !== deadline) || ktClosed(code, iso)) return;
    if (S.close && !kaitenItems(code, sid).length) return; // 閉店チェックの項目がない（全部「使う：いいえ」）店は見ない
    label = S.close ? `閉店チェック ${iso.slice(5).replace('-', '/')}の確認` : `開店報告 ${iso.slice(5).replace('-', '/')} ${S.deadline}の確認`;
    const r = ktGet(code, iso, sid), w = [];
    if (!r) w.push(S.close ? '未提出' : `未提出（締切${S.deadline}）`);
    else {
      if (!S.close && r.t > ktAddMin(S.deadline, KT_GRACE)) w.push(`提出 ${r.t}（締切${S.deadline}）`);
      r.miss.forEach((n) => w.push(n + '：報告なし'));
      r.ng.forEach((x) => w.push(x.n + '：✕' + (x.r ? `（${x.r}）` : '')));
      if (r.via === 'page') (r.pm || []).forEach((x) => w.push('写真 ' + x));
      else if ((r.ph || 0) < r.need) w.push(`写真 ${r.ph || 0}／${r.need}枚`);
      ktMark(code, iso, ktLab(S), w.length ? w.join('、') : 'OK');
    }
    if (w.length) lines.push('✕ ' + K.name + '\n・' + w.join('\n・'));
  });
  if (lines.length && admin) linePush(admin, `【${label}】\n` + lines.join('\n'));
}


// ── 閉店報告の中の「閉店チェック」「仕込みチェック」 ─────────────
//   閉店チェックの項目は「閉店チェック_店舗名」、仕込みは「仕込みチェック_店舗名」シート（シートがない店は出さない）
//   流れ：数字 → 閉店チェック（写真） → 仕込みチェック → 送信。⭕／△／✕を全部押すまで送れない。LINEは閉店報告と同じ1通
const PREP_ITEMS = '仕込みチェック_', PREP_SID = '仕込み';
function storeCode(store) { return Object.keys(KAITEN).find((k) => KAITEN[k].store === store) || ''; }
function prepItems(store) {
  const t = ktTable(ss().getSheetByName(PREP_ITEMS + store), '区分');
  if (!t) return [];
  const c = { g: t.col('区分'), n: t.col('項目'), q: t.col('量'), use: t.col('使う'), h: t.col('備考') };
  const g = (r, i) => (i < 0 || r[i] == null ? '' : String(r[i]).trim());
  return t.rows.filter((r) => g(r, c.n) && !/いいえ|×|✕|使わない/.test(g(r, c.use)))
    .map((r) => ({ g: g(r, c.g), n: g(r, c.n), q: g(r, c.q), h: g(r, c.h) }));
}
/** 画面とサーバーの両方で使う（画面にはこの関数の中身をそのまま渡すので、外の関数や定数は使わない）。
 *  chk：{close:{項目名:{s:'o'|'t'|'x', r:'残り・理由', ph:[写真ID]}}, prep:{'区分｜項目':{s, r}}} */
function buildChecks(closeItems, prepItems, chk) {
  chk = chk || {};
  const C = chk.close || {}, P = chk.prep || {}, errors = [], ng = [], miss = [], pm = [], L = [];
  const mark = (s) => (s === 'o' ? '⭕' : s === 't' ? '△' : s === 'x' ? '✕' : '');
  let ph = 0;
  if ((closeItems || []).length) {
    let noMark = 0, noNote = 0, noPh = 0;
    L.push('【閉店チェック】');
    closeItems.forEach((it) => {
      const x = C[it.n] || {}, n = (x.ph || []).filter(Boolean).length, note = String(x.r || '').trim();
      ph += n;
      if (!x.s) { noMark++; miss.push(it.n); return; }
      if (x.s !== 'o' && !note) noNote++;
      if (x.s !== 'x' && !it.opt && n < it.p) { noPh++; pm.push(`${it.n} ${n}／${it.p}枚`); }
      if (x.s !== 'o') ng.push({ n: it.n, r: (x.s === 't' ? '△ ' : '') + note });
      L.push(`${mark(x.s)} ${it.n}${n ? '📷' + n : ''}${x.s !== 'o' && note ? '\n　→ ' + note : ''}`);
    });
    if (noMark) errors.push(`閉店チェックで、まだ押していない項目が${noMark}件あります。`);
    if (noNote) errors.push(`閉店チェックの△・✕に、残っていること・理由を書いてください（${noNote}件）。`);
    if (noPh) errors.push(`閉店チェックで、写真が足りない項目が${noPh}件あります。`);
  }
  if ((prepItems || []).length) {
    let noMark = 0, noNote = 0, g0 = null;
    if (L.length) L.push('');
    L.push('【仕込みチェック】');
    prepItems.forEach((it) => {
      const x = P[it.g + '｜' + it.n] || {}, note = String(x.r || '').trim();
      if (it.g !== g0) { if (g0 !== null) L.push(''); if (it.g) L.push(it.g); g0 = it.g; }
      if (!x.s) noMark++;
      else if (x.s !== 'o' && !note) noNote++;
      L.push(`・${it.n}${it.q ? '(' + it.q + ')' : ''}${mark(x.s)}${x.s && x.s !== 'o' && note ? ' ' + note : ''}`);
    });
    if (noMark) errors.push(`仕込みチェックで、まだ押していない項目が${noMark}件あります。`);
    if (noNote) errors.push(`仕込みチェックの△・✕に、残っていること・理由を書いてください（${noNote}件）。`);
  }
  return { errors, text: L.join('\n'), ng, miss, pm, ph, need: (closeItems || []).reduce((a, b) => a + (b.opt ? 0 : b.p), 0) };
}
/** 閉店報告を送ったとき：閉店チェックの写真を整理して、記録する（次の日の朝の確認で使う） */
function heitenRecord_(code, iso, chk, ck) {
  const S = ktSess(code, '閉店'), keep = {};
  let url = '';
  Object.keys((chk || {}).close || {}).forEach((k) => (chk.close[k].ph || []).forEach((id) => { keep[id] = true; }));
  try {
    const folder = ktPhotoFolder_(code, iso, '閉店'), fs = folder.getFiles();
    while (fs.hasNext()) { const f = fs.next(); if (!keep[f.getId()]) f.setTrashed(true); }
    url = folder.getUrl();
  } catch (e) { console.error('写真の整理に失敗：' + e); }
  const prev = ktGet(code, iso, '閉店');
  const rep = { ng: ck.ng, miss: ck.miss, pm: ck.pm, need: ck.need, ph: ck.ph, t: ktNow(), n: prev ? (prev.n || 1) + 1 : 1, via: 'page' };
  ktSet(code, iso, '閉店', rep);
  ktLog(code, iso, S, rep, url);
}


// ── 仕込みチェック（開店時チェックのページで、切り替えて送る） ─────────────
//   夜20時〜朝5時にページを開くと、最初から仕込みチェックが出る。朝5時までに送った分は前の日の分。写真はなし。
//   送り忘れ・△・✕は、次の日の朝（閉店チェックの確認と同じとき）に石川さんへ。
/** p：{code, staff, prep:{'区分｜項目':{s:'o'|'t'|'x', r}}} */
function apiPrepSubmit(p) {
  const code = p && p.code, K = KAITEN[code];
  if (!K) throw new Error('URLが違います。ページを開き直してください。');
  const staff = String(p.staff || '').trim();
  if (!staff) throw new Error('名前を入れてください。');
  const items = prepItems(K.store), P = p.prep || {};
  if (!items.length) throw new Error('仕込みチェックの項目がありません。');
  const ck = buildChecks([], items, { prep: P });
  if (ck.errors.length) throw new Error(ck.errors.join('\n'));
  const ng = [];
  items.forEach((it) => { const x = P[it.g + '｜' + it.n] || {}; if (x.s !== 'o') ng.push({ n: it.n, r: (x.s === 't' ? '△ ' : '✕ ') + String(x.r || '').trim() }); });
  const iso = ktDay({ close: true }), S = { id: PREP_SID, prep: true, close: true };
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  let rep;
  try {
    const prev = ktGet(code, iso, PREP_SID);
    rep = { ng, miss: [], pm: [], need: 0, ph: 0, t: ktNow(), n: prev ? (prev.n || 1) + 1 : 1, via: 'page', staff };
    ktSet(code, iso, PREP_SID, rep);
    ktLog(code, iso, S, rep, '');
  } finally { lock.releaseLock(); }
  const L = [ng.length ? `⚠️ 仕込みチェック　確認${ng.length}件` : '✅ 仕込みチェックOK'];
  if (rep.n > 1) L[0] += '（送り直し）';
  if (ng.length) L.push('', ...ng.map((x) => `・${x.n}\n　→ ${x.r}`));
  return { ok: !ng.length, text: L.join('\n'), iso };
}
/** 次の日の朝：前の日の仕込みチェックが届いているか、△・✕がないか */
function prepCheck(day) {
  const admin = PropertiesService.getScriptProperties().getProperty('ADMIN_ID');
  const iso = day || ktShift(ktToday(), -1), lines = [];
  Object.keys(KAITEN).forEach((code) => {
    const K = KAITEN[code];
    if (!prepItems(K.store).length || ktClosed(code, iso)) return;
    const r = ktGet(code, iso, PREP_SID), w = [];
    if (!r) w.push('未提出');
    else {
      r.ng.forEach((x) => w.push(x.n + '：' + x.r));
      ktMark(code, iso, PREP_SID, w.length ? w.join('、') : 'OK');
    }
    if (w.length) lines.push('✕ ' + K.name + '\n・' + w.join('\n・'));
  });
  if (lines.length && admin) linePush(admin, `【仕込みチェック ${iso.slice(5).replace('-', '/')}の確認】\n` + lines.join('\n'));
}


// ── 着地の割合を毎朝つくり直す ─────────────
//   直近28日の「定時_店舗名」の純売上 ÷ その日の締めの純売上（「記録_店舗名」）を、平日・土日（実際の曜日）× 時間ごとに中央値にする。
//   3日分そろわない時間は、設定シートの今の値のまま。
const SHARE_DAYS = 28, SHARE_MIN_N = 3;
/** teiji：[[日付, 時, 純売上], …]、finals：{'2026-12-01': 締めの純売上}、today：'2026-12-17' → {weekday:{13:24.3,…}, holiday:{…}, n:{'平日13':5,…}} */
function calcShares(teiji, finals, today, days) {
  const from = ktShift(today, -(days || SHARE_DAYS));
  const b = {};
  teiji.forEach(([d, h, net]) => {
    const iso = ktIso(d), f = Number(finals[iso]), v = Number(net), hh = Number(h);
    if (!iso || iso >= today || iso < from || !(f > 0) || !(v > 0) || !(hh > 0)) return;
    const r = v / f;
    if (r > 1.1) return; // 締めより大きい報告は入力ミスとして使わない
    const p = iso.split('-').map(Number), dow = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
    const k = (dow === 0 || dow === 6 ? '土日' : '平日') + hh;
    (b[k] = b[k] || []).push(r);
  });
  const out = { weekday: {}, holiday: {}, n: {} };
  Object.keys(b).forEach((k) => {
    const xs = b[k].slice().sort((a, c) => a - c), m = xs.length;
    out.n[k] = m;
    if (m < SHARE_MIN_N) return;
    const med = m % 2 ? xs[(m - 1) / 2] : (xs[m / 2 - 1] + xs[m / 2]) / 2;
    out[k.indexOf('土日') === 0 ? 'holiday' : 'weekday'][Number(k.replace(/\D/g, ''))] = Math.round(med * 1000) / 10;
  });
  return out;
}
/** {13:24.3, 15:46.4} → 「13:24.3、15:46.4」 */
function formatShares(o) { return Object.keys(o).map(Number).sort((a, c) => a - c).map((h) => `${h}:${Number(o[h]).toFixed(1)}`).join('、'); }
/** 毎朝（setupKaiten で動かす）：3店舗の「着地の割合」を設定シートに書き直す */
function updateShares() {
  const book = ss(), set = book.getSheetByName(SHEET_SETTINGS);
  if (!set) return;
  const v = set.getDataRange().getValues(), header = v[0].map(String);
  const base = (t) => String(t || '').split(/[（(]/)[0].trim();
  const rowOf = (key) => { const lab = base(SETTING_ROWS.find((r) => r[0] === key)[1]); return v.findIndex((line, i) => i > 0 && base(line[0]) === lab); };
  const rw = rowOf('shareWeekday'), rh = rowOf('shareHoliday');
  if (rw < 0 || rh < 0) { console.warn('設定シートに「着地の割合」の行がありません'); return; }
  const today = ktToday();
  STORES.forEach((st) => {
    const ci = header.indexOf(st);
    const rec = book.getSheetByName(REC_PREFIX + st), tj = book.getSheetByName(TEIJI_PREFIX + st);
    if (ci < 0 || !rec || !tj || rec.getLastRow() < 2 || tj.getLastRow() < 2) return;
    const rv = rec.getDataRange().getValues(), rc = rv[0].map(String).indexOf('純売上（税抜）');
    const tv = tj.getDataRange().getValues(), tc = tv[0].map(String).indexOf('純売上（税抜）');
    if (rc < 0 || tc < 0) return;
    const finals = {};
    rv.slice(1).forEach((r) => { const iso = ktIso(r[0]); if (iso && r[rc] !== '') finals[iso] = Number(r[rc]); });
    const c = calcShares(tv.slice(1).map((r) => [r[0], r[1], r[tc]]), finals, today);
    const cur = { weekday: parseShares(v[rw][ci]), holiday: parseShares(v[rh][ci]) };
    const nw = formatShares(Object.assign({}, cur.weekday, c.weekday)), nh = formatShares(Object.assign({}, cur.holiday, c.holiday));
    set.getRange(rw + 1, ci + 1).setValue(nw);
    set.getRange(rh + 1, ci + 1).setValue(nh);
    console.log(`${st}　平日 ${nw}　土日祝 ${nh}　件数 ${JSON.stringify(c.n)}`);
  });
}


/** 最初に1回だけ実行（店や締切を足したときも1回）：締切のあとの確認（11:35ごろ・12:05ごろ・17:35ごろ。15分の余裕のあと。Googleの都合で前後15分ずれる）と、閉店チェックの確認（次の日の朝6:20ごろ）を毎日動かす */
// ── 最新版にする（コピペなしで更新） ─────────────
//   GitHubに置いてある最新のファイルを読み込んで、このプロジェクトの中身を入れ替え、今のURLのまま新しいバージョンでデプロイし直す。
//   最初の1回だけ：script.google.com/home/usersettings で「Google Apps Script API」をオンにして、この関数を実行して許可する。
const UPDATE_SRC = 'https://raw.githubusercontent.com/harborishikawa-ctrl/Sales-Analysis-Report/claude/weekly-report-tool/closing-report/';
const UPDATE_FILES = [
  { file: 'Code.gs', name: 'Code', type: 'SERVER_JS' }, { file: 'index.html', name: 'index', type: 'HTML' },
  { file: 'kaiten.html', name: 'kaiten', type: 'HTML' }, { file: 'appsscript.json', name: 'appsscript', type: 'JSON' },
];
function updateCode() {
  let msg;
  try { msg = updateCode_(); } catch (e) { msg = '更新できませんでした。\n' + (e && e.message || e); console.error(msg); }
  console.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { /* エディタから実行したときは「実行ログ」に出る */ }
  return msg;
}
function updateCode_() {
  const id = ScriptApp.getScriptId(), api = 'https://script.googleapis.com/v1/projects/' + id;
  const call = (method, url, body) => {
    const o = { method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } };
    if (body) { o.contentType = 'application/json'; o.payload = JSON.stringify(body); }
    const r = UrlFetchApp.fetch(url, o), c = r.getResponseCode(), t = r.getContentText();
    if (c === 403 && /usersettings/i.test(t)) throw new Error('「Google Apps Script API」がオフです。script.google.com/home/usersettings でオンにしてから、もう一度実行してください。');
    if (c !== 200) throw new Error(`${method} ${url.replace(api, '')} が失敗（${c}）：${t.slice(0, 300)}`);
    return t ? JSON.parse(t) : {};
  };
  // 1. 最新のファイルを読む
  const fresh = UPDATE_FILES.map((f) => {
    const r = UrlFetchApp.fetch(UPDATE_SRC + encodeURIComponent(f.file) + '?t=' + Date.now(), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw new Error(`${f.file} を読み込めませんでした（${r.getResponseCode()}）`);
    return Object.assign({}, f, { source: r.getContentText() });
  });
  const code = fresh[0].source;
  if (code.indexOf('function doGet') < 0 || code.indexOf('function updateCode') < 0) throw new Error('読み込んだ Code.gs が正しくないので、入れ替えをやめました。');
  // 2. 今の中身と入れ替える（エディタで「コード.gs」の名前のままでも、そのファイルを入れ替える。ほかのファイルは残す）
  const now = call('get', api + '/content').files || [];
  const files = now.map((x) => ({ name: x.name, type: x.type, source: x.source }));
  fresh.forEach((f) => {
    let i = files.findIndex((x) => x.type === f.type && x.name === f.name);
    if (i < 0 && f.type === 'SERVER_JS') i = files.findIndex((x) => x.type === 'SERVER_JS' && /function doGet/.test(x.source));
    if (i < 0) files.push({ name: f.name, type: f.type, source: f.source }); else files[i].source = f.source;
  });
  const same = now.length === files.length && now.every((x, i) => x.source === files[i].source);
  if (!same) call('put', api + '/content', { files });
  // 3. 新しいバージョンを作って、今のウェブアプリのURLをそのバージョンに切り替える
  const when = Utilities.formatDate(new Date(), tz(), 'yyyy/MM/dd HH:mm');
  const ver = call('post', api + '/versions', { description: '最新版にする ' + when }).versionNumber;
  const deps = (call('get', api + '/deployments').deployments || [])
    .filter((d) => d.deploymentConfig && d.deploymentConfig.versionNumber && (d.entryPoints || []).some((e) => e.entryPointType === 'WEB_APP'));
  if (!deps.length) throw new Error(`中身は入れ替えました（バージョン${ver}）が、ウェブアプリのデプロイが見つかりません。「デプロイを管理」から新バージョンでデプロイしてください。`);
  deps.forEach((d) => call('put', api + '/deployments/' + d.deploymentId, { deploymentConfig: { scriptId: id, versionNumber: ver, manifestFileName: 'appsscript', description: d.deploymentConfig.description || '' } }));
  return `最新版にしました（バージョン${ver}、${when}）。${same ? '\n（プログラムの中身は前と同じでした）' : ''}\nスタッフのURLはそのままです。`;
}


function setupKaitenMenu() { setupKaiten(); SpreadsheetApp.getUi().alert('設定しました。開店時チェックの確認は、締切の15分後のあと（11:35ごろ・12:05ごろ・17:35ごろ）に届きます。予算は毎朝6:30ごろに営業分析表から自動で取り込みます。'); }
function setupKaiten() {
  ScriptApp.getProjectTriggers().forEach((t) => { if (/^kaitenCheck|^heitenCheck|^updateShares$|^importBudgetsDaily$/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('importBudgetsDaily').timeBased().atHour(6).nearMinute(30).everyDays(1).inTimezone(tz()).create();
  ScriptApp.newTrigger('heitenCheck').timeBased().atHour(6).nearMinute(20).everyDays(1).inTimezone(tz()).create();
  ScriptApp.newTrigger('updateShares').timeBased().atHour(6).nearMinute(10).everyDays(1).inTimezone(tz()).create();
  ScriptApp.newTrigger('kaitenCheck11').timeBased().atHour(11).nearMinute(35).everyDays(1).inTimezone(tz()).create();
  ScriptApp.newTrigger('kaitenCheck1130').timeBased().atHour(12).nearMinute(5).everyDays(1).inTimezone(tz()).create();
  ScriptApp.newTrigger('kaitenCheck17').timeBased().atHour(17).nearMinute(35).everyDays(1).inTimezone(tz()).create();
  UrlFetchApp.fetch('https://api.line.me/v2/bot/info', { headers: { Authorization: 'Bearer ' + lineToken() }, muteHttpExceptions: true });
  console.log('写真の保存先：' + ktPhotoRoot_().getUrl());
  updateShares();
  console.log('開店報告Botの準備ができました（着地の割合は毎朝6時ごろに更新）');
}


// Node.js でのテスト用（Apps Script では使われない）
if (typeof module !== 'undefined') {
  module.exports = { pickAnalysisUrl, parseMonthLinkRows, budgetSources, ymOfCell, updateCode_, posErrors, posLine, posConfig, KAITEN, ktTable, heitenCheck, apiPrepSubmit, prepCheck, kaitenPage_, PREP_SID, buildChecks, prepItems, storeCode, heitenRecord_, ktDay, calcShares, formatShares, ktTeijiHours, handleLine, doPost, parseKaiten, kaitenReplyText, apiKaitenSubmit, apiKaitenPhoto, kaitenCheck, kaitenItems, ktReports, ktOrder, ktGoal, ktToday, computeReport, computeTeiji, parseShares, parseClock, toNum, placeAmounts, DENOMS, recomputeCashChain, monthCumBefore, missingDays, convertOldCashSheet, buildMonthlyRows, mergeRecordIntoInput, STORES, REC_COLS };
}