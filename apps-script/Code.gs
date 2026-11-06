/**
 * 週次報告ツール（とんかつ四郎吉）
 *
 * 営業分析表（月ごとのファイル）の数字を集計し、
 * 本部の「週間マネジメント報告書」の決まった欄に書き込む。
 *
 * 流れ：メニュー「週次報告」→「① 集計する」→ 集計結果を確認 →「② 本部の報告書に書き込む」
 *
 * 本部の報告書は、決まった欄に値を入れるだけで、行・列・書式・数式には触れない。
 * APIキーや個人情報はコードに書かない（リンクはすべて「設定」シートに入力する）。
 */

// ───────────────────────────────────────────
// 店舗ごとの設定（列の位置）。他店舗に広げるときはここを追加する。
// ───────────────────────────────────────────
const STORE_LAYOUTS = {
  '四郎吉': {
    analysisSheet: '営業分析表',
    cols: {
      date: 'A', prevYear: 'D', budget: 'F', lunch: 'J', dinner: 'K', sales: 'L',
      lunchCust: 'O', dinnerCust: 'P', hours: 'U', labor: 'V', purchase: 'Z',
      cashSales: 'AD', register: 'AE', deposit: 'AF', cashDiff: 'AG', reason: 'AJ',
    },
    // 列の見出しが想定どおりかを確認する（違えば止める）
    headerChecks: { J4: 'ランチ', K4: 'ディナー', O4: 'ランチ日計', P4: 'ディナー日計', AD4: '現金売上', AE4: 'レジ現金', AF4: '入金' },
    prevInventoryCell: 'AA2', prevInventoryLabel: { cell: 'Z2', text: '前月棚卸' },
    // 数式が入っているはずの列（手入力の上書き・数式の抜けを探す）
    formulaCheckCols: ['E', 'G', 'H', 'L', 'M', 'N', 'Q', 'R', 'S', 'W', 'X', 'Z', 'AA', 'AC', 'AG', 'AP', 'AQ', 'AR'],
    purchaseSheets: ['FOOD', 'DRINK', '消耗品'],
    purchaseSummarySheet: '仕入管理表',
    purchaseSummaryCheckCols: ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'],
    inventorySheet: '棚卸',
  },

  // 売上は税込で入力（日計(税抜)＝税込合計÷1.1）。本部の報告書には税抜で入れ、テイクアウト・テイクその他はディナーに含める。
  // 現金管理の列はない。
  '駄目な隣人': {
    analysisSheet: '営業分析表',
    cols: {
      date: 'A', prevYear: 'D', budget: 'F', takeOther: 'I', lunch: 'J', dinner: 'K', takeout: 'L', sales: 'N',
      lunchCust: 'Q', dinnerCust: 'R', hours: 'W', labor: 'X', purchase: 'AB',
    },
    lunchParts: ['lunch'],
    dinnerParts: ['dinner', 'takeout', 'takeOther'],
    taxDivisor: 1.1,
    headerChecks: { J4: 'ランチ', K4: 'ディナー', L4: 'テイクアウト', N4: '日計(税抜)', Q4: 'ランチ日計', R4: 'ディナー日計' },
    prevInventoryCell: 'AC2', prevInventoryLabel: { cell: 'AB2', text: '前月棚卸' },
    formulaCheckCols: ['E', 'G', 'H', 'M', 'N', 'O', 'P', 'S', 'T', 'U', 'Y', 'Z', 'AB', 'AC', 'AD', 'AG', 'AH', 'AI'],
    purchaseSheets: ['FOOD', 'DRINK', '消耗品'],
    purchaseSummarySheet: '仕入管理表',
    purchaseSummaryCheckCols: ['C', 'D', 'E', 'F', 'H', 'J', 'K'],
    inventorySheet: '棚卸',
  },

  // 列の位置は四郎吉と同じ（売上は税抜）。現金管理の列はない。
  '鰻川田': {
    analysisSheet: '営業分析表',
    cols: {
      date: 'A', prevYear: 'D', budget: 'F', lunch: 'J', dinner: 'K', sales: 'L',
      lunchCust: 'O', dinnerCust: 'P', hours: 'U', labor: 'V', purchase: 'Z',
    },
    headerChecks: { J4: 'ランチ', K4: 'ディナー', L4: '日計(税抜)', O4: 'ランチ日計', P4: 'ディナー日計' },
    prevInventoryCell: 'AA2', prevInventoryLabel: { cell: 'Z2', text: '前月棚卸' },
    formulaCheckCols: ['E', 'G', 'H', 'L', 'M', 'N', 'Q', 'R', 'S', 'W', 'X', 'Z', 'AA', 'AB', 'AE', 'AF', 'AG'],
    purchaseSheets: ['FOOD', 'DRINK', '消耗品'],
    purchaseSummarySheet: '仕入管理表',
    purchaseSummaryCheckCols: ['C', 'D', 'E', 'F', 'H', 'J', 'K'],
    inventorySheet: '棚卸',
  },
};

/** 店舗名（空白の有無は問わない）から設定を探す */
function findLayout(storeName) {
  const key = Object.keys(STORE_LAYOUTS).find((k) => normText(k) === normText(storeName));
  return key ? { key, layout: STORE_LAYOUTS[key] } : null;
}

/** ランチ・ディナーの税抜金額（店舗の設定に合わせて合算・税抜換算する） */
function mealSales(day, layout, which) {
  const parts = (which === 'lunch' ? layout.lunchParts : layout.dinnerParts) || [which];
  const s = parts.reduce((a, p) => a + num(day[p]), 0);
  return s / (layout.taxDivisor || 1);
}

// 本部の報告書に書き込む欄（全週共通）。label は欄の見出しで、書き込む前に照合する。
const HQ_ITEMS_ALL_WEEKS = [
  { key: 'periodBudget', name: '期間予算', cell: 'C14', label: { cell: 'B14', text: '期間予算' } },
  { key: 'periodSales', name: '期間売上', cell: 'C15', label: { cell: 'B15', text: '期間売上' } },
  { key: 'periodPurchaseRate', name: '期間仕入れ率', cell: 'C17', label: { cell: 'B17', text: '期間仕入れ率' } },
  { key: 'periodLaborRate', name: '期間人件費率', cell: 'C18', label: { cell: 'B18', text: '期間人件費率' } },
  { key: 'cumPurchaseRate', name: '累計仕入れ率', cell: 'E17', label: { cell: 'D17', text: '累計仕入れ率' } },
  { key: 'cumLaborRate', name: '累計人件費率', cell: 'E18', label: { cell: 'D18', text: '累計人件費率' } },
  { key: 'lunchSales', name: 'ランチ売上', cell: 'H18', label: { cell: 'G18', text: 'ランチ' } },
  { key: 'lunchCust', name: 'ランチ客数', cell: 'I18', label: { cell: 'G18', text: 'ランチ' } },
  { key: 'dinnerSales', name: 'ディナー売上', cell: 'H19', label: { cell: 'G19', text: 'ディナー' } },
  { key: 'dinnerCust', name: 'ディナー客数', cell: 'I19', label: { cell: 'G19', text: 'ディナー' } },
];

// 1週目だけに書き込む欄
const HQ_ITEMS_WEEK1 = [
  { key: 'monthBudget', name: '今月予算売上', cell: 'C8', label: { cell: 'B8', text: '今月予算売上' } },
  { key: 'prevYearMonthSales', name: '前年同月売上', cell: 'E8', label: { cell: 'D8', text: '前年同月売上' } },
  { key: 'prevMonthCostRate', name: '先月の実際原価率', cell: 'K29', label: { cell: 'G29', text: '先月の実際原価率' } },
  { key: 'prevMonthLunchUnit', name: '先月客単価ランチ', cell: 'K60', label: { cell: 'G60', text: '先月客単価ランチ' } },
  { key: 'prevMonthDinnerUnit', name: '先月客単価ディナー', cell: 'K61', label: { cell: 'G61', text: '先月客単価ディナー' } },
  { key: 'prevMonthAvgUnit', name: '先月客単価平均', cell: 'K62', label: { cell: 'G62', text: '先月客単価平均' } },
];

const WEEK_SHEETS = ['1週目', '2週目', '3週目', '4週目', '5週目'];
const PLAN_KEY = 'WEEKLY_REPORT_PLAN';
const COLOR_INPUT = '#fff4c2';   // スタッフ（石川さん）が入力するセル
const COLOR_AUTO = '#e8eef9';    // 自動で計算・表示されるセル

// ═══════════════════════════════════════════
// 計算ロジック（スプレッドシートに依存しない部分。テストはここを対象にする）
// ═══════════════════════════════════════════

/** 列の文字（'A', 'AD' など）を 0 始まりの番号にする */
function colIndex(letter) {
  if (!letter) return -1;
  let n = 0;
  for (const ch of letter) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** 'C14' → {row: 13, col: 2}（0 始まり） */
function parseA1(a1) {
  const m = /^([A-Z]+)(\d+)$/.exec(a1);
  return { row: Number(m[2]) - 1, col: colIndex(m[1]) };
}

function num(v) {
  return typeof v === 'number' && isFinite(v) ? v : 0;
}

function isNumber(v) {
  return typeof v === 'number' && isFinite(v);
}

function normText(v) {
  return String(v == null ? '' : v).replace(/[\s　]/g, '');
}

function isErrorValue(v) {
  return typeof v === 'string' && /^#(REF!|VALUE!|N\/A|NAME\?|NUM!|ERROR!)/.test(v);
}

function cellAt(values, a1) {
  const p = parseA1(a1);
  return (values[p.row] || [])[p.col];
}

/**
 * 営業分析表を日別のデータにする。
 * values/formulas はシート全体の2次元配列。dateKey は Date → 'yyyy-MM-dd' の関数。
 */
function parseAnalysis(values, formulas, layout, dateKey) {
  const errors = [];
  for (const [a1, text] of Object.entries(layout.headerChecks)) {
    if (normText(cellAt(values, a1)) !== normText(text)) {
      errors.push(`営業分析表の${a1}が「${text}」ではありません（今の値：${cellAt(values, a1)}）。列の並びが違う可能性があります。`);
    }
  }
  if (errors.length) return { errors };

  const c = {};
  for (const [k, letter] of Object.entries(layout.cols)) c[k] = colIndex(letter);

  const days = [];
  for (let r = 0; r < values.length; r++) {
    const d = values[r][c.date];
    if (!(d instanceof Date)) continue;
    const row = values[r];
    const day = { key: dateKey(d), row: r + 1 };
    for (const k of Object.keys(c)) if (k !== 'date') day[k] = row[c[k]];
    day.purchaseZ = day.purchase;
    days.push(day);
  }
  const label = cellAt(values, layout.prevInventoryLabel.cell);
  const prevInventory = normText(label) === normText(layout.prevInventoryLabel.text)
    ? cellAt(values, layout.prevInventoryCell) : null;
  return { errors, days, prevInventory: isNumber(prevInventory) ? prevInventory : null };
}

/**
 * FOOD・DRINK・消耗品シートから、日別の仕入合計を出す。
 * 5行目（なければ6行目）の見出しに「原価」がある列の手前までを仕入先の列とみなす（C列から）。
 * 「原価（小口抜き）」に合わせて、6行目の取引先名に「小口」を含む列は除く。
 */
function parsePurchaseSheet(values, dateKey) {
  let costCol = -1;
  for (const hr of [4, 5]) {
    const header = values[hr] || [];
    for (let i = 2; i < header.length; i++) {
      if (String(header[i] || '').indexOf('原価') >= 0) { costCol = i; break; }
    }
    if (costCol >= 0) break;
  }
  if (costCol < 0) return { error: '5行目・6行目に「原価」の見出しが見つかりません。' };
  const cols = [];
  const suppliers = [];
  const excluded = [];
  for (let i = 2; i < costCol; i++) {
    const name = normText((values[5] || [])[i]);
    if (name.indexOf('小口') >= 0) { excluded.push(name); continue; }
    cols.push(i);
    suppliers.push(name || `(${i + 1}列目)`);
  }
  const byDate = {};
  for (const row of values) {
    if (!(row[0] instanceof Date)) continue;
    let s = 0;
    for (const i of cols) s += num(row[i]);
    byDate[dateKey(row[0])] = (byDate[dateKey(row[0])] || 0) + s;
  }
  return { byDate, suppliers, excluded };
}

/** 棚卸シート：単価×個数で合計を出し直し、シート上の合計とずれていないか確認する */
function parseInventory(values, formulas) {
  const issues = [];
  let total = 0;
  let sheetTotal = null;
  for (let r = 1; r < values.length; r++) {
    const f = String((formulas[r] || [])[5] || '');
    if (/^=SUM\(/i.test(f)) { sheetTotal = values[r][5]; continue; }
    const price = values[r][2], qty = values[r][4], amount = values[r][5];
    if (!isNumber(price) || !isNumber(qty)) continue;
    const calc = price * qty;
    total += calc;
    const name = values[r][1];
    if (isNumber(amount) && Math.abs(calc - amount) >= 1) {
      issues.push({ sheet: '棚卸', cell: `F${r + 1}`, msg: `${name}：単価×個数＝${round0(calc)}円ですが、金額欄は${round0(amount)}円です（数式：${f}）。` });
    }
    if (price > 0 && price <= 1) {
      issues.push({ sheet: '棚卸', cell: `C${r + 1}`, msg: `${name}：単価が${price}円です。仮の単価の可能性があります。` });
    }
  }
  return { total, sheetTotal: isNumber(sheetTotal) ? sheetTotal : null, issues };
}

/** 数式の参照を「自分の行からのずれ」に直して、行ごとの数式を比べられる形にする */
function normalizeFormula(formula, rowNumber) {
  const sameSheetOffsets = [];
  const pattern = String(formula).replace(
    /((?:'[^']+'|[A-Za-z0-9_぀-ヿ一-鿿]+)!)?(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(])/g,
    (m, sheet, d1, col, d2, row) => {
      if (d2 === '$') return m;
      const off = Number(row) - rowNumber;
      if (!sheet) sameSheetOffsets.push(off);
      return `${sheet || ''}${d1}${col}{${off}}`;
    });
  return { pattern, sameSheetOffsets };
}

/**
 * 数式が入っているはずの列で、①数式がない行 ②他の行と違う数式 を探す。
 * rows：データ行の行番号（1始まり）
 */
function checkFormulaColumns(sheetName, values, formulas, rows, cols) {
  const issues = [];
  for (const letter of cols) {
    const ci = colIndex(letter);
    const info = rows.map((r) => {
      const f = String((formulas[r - 1] || [])[ci] || '');
      return { r, f, v: (values[r - 1] || [])[ci], hasF: f.charAt(0) === '=' };
    });
    const withF = info.filter((x) => x.hasF).length;
    if (withF < info.length * 0.8) continue; // 数式の列ではない

    const counts = {};
    info.slice(1).forEach((x) => {
      if (!x.hasF) return;
      const p = normalizeFormula(x.f, x.r).pattern;
      counts[p] = (counts[p] || 0) + 1;
    });
    const majority = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];

    info.forEach((x, i) => {
      if (!x.hasF) {
        const shown = x.v === '' || x.v == null ? '空欄' : `値 ${fmtValue(x.v)} を手入力`;
        issues.push({ sheet: sheetName, cell: `${letter}${x.r}`, msg: `数式が入っていません（${shown}）。他の行は数式です。` });
        return;
      }
      const n = normalizeFormula(x.f, x.r);
      if (i === 0) {
        if (n.sameSheetOffsets.some((o) => o !== 0)) {
          issues.push({ sheet: sheetName, cell: `${letter}${x.r}`, msg: `別の行を参照しています（${x.f}）。` });
        }
      } else if (majority && n.pattern !== majority) {
        issues.push({ sheet: sheetName, cell: `${letter}${x.r}`, msg: `他の行と違う数式です（${x.f}）。` });
      }
    });
  }
  return issues;
}

/** #REF! などのエラー値を探す */
function findErrorCells(sheetName, values, rowFrom, rowTo) {
  const found = [];
  for (let r = rowFrom; r <= rowTo && r <= values.length; r++) {
    (values[r - 1] || []).forEach((v, ci) => {
      if (isErrorValue(v)) found.push(`${colLetter(ci)}${r}`);
    });
  }
  if (!found.length) return [];
  const head = found.slice(0, 8).join('、');
  return [{ sheet: sheetName, cell: found[0], msg: `エラー表示が${found.length}か所あります（${head}${found.length > 8 ? ' ほか' : ''}）。` }];
}

function colLetter(ci) {
  let s = '';
  let n = ci + 1;
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/**
 * 月初の現金差異の式に入っている「前月末のレジ現金」が、先月の営業分析表の最終日のレジ現金と合っているか確かめる。
 * firstDay：今月1日のデータ、firstFormula：その日の現金差異の式、prevLastRegister：先月最終日のレジ現金
 */
function checkMonthStartCash(firstDay, firstFormula, prevLastRegister, layout) {
  if (!layout.cols.cashDiff || !firstDay || !isNumber(prevLastRegister) || !isNumber(firstDay.register)) return [];
  const expected = firstDay.register - (prevLastRegister + num(firstDay.cashSales)) + num(firstDay.deposit);
  if (!isNumber(firstDay.cashDiff) || Math.abs(firstDay.cashDiff - expected) < 1) return [];
  const m = /\(\s*(-?[\d.]+)\s*\+/.exec(String(firstFormula || ''));
  const used = m ? `${round0(Number(m[1]))}円` : '別の数字';
  const label = firstDay.key.slice(5).replace('-', '/');
  return [{
    sheet: '営業分析表', cell: `${layout.cols.cashDiff}${firstDay.row}`,
    msg: `${label}：現金差異の式で使っている前月末のレジ現金が${used}ですが、先月の営業分析表の最終日のレジ現金は${round0(prevLastRegister)}円です。式の数字を${prevLastRegister}に直すと、現金差異は${signed(expected)}円になります。`,
  }];
}

/** 営業分析表の日別データと仕入シートを突き合わせて、入力ミスを探す。opts.prevLastRegister：先月最終日のレジ現金（分かる場合） */
function checkDays(days, purchaseByDate, layout, opts) {
  const issues = [];
  const c = layout.cols;
  const prevLast = opts && isNumber(opts.prevLastRegister) ? opts.prevLastRegister : null;
  days.forEach((d, i) => {
    const label = d.key.slice(5).replace('-', '/');
    // 売上（税抜）＝ ランチ ＋ ディナー（＋テイクアウトなど）を税抜にしたもの
    const parts = mealSales(d, layout, 'lunch') + mealSales(d, layout, 'dinner');
    if (isNumber(d.sales) && Math.abs(d.sales - parts) >= 1) {
      issues.push({ sheet: '営業分析表', cell: `${c.sales}${d.row}`, msg: `${label}：売上${round0(d.sales)}円が、ランチ・ディナーなどの合計${round0(parts)}円（税抜）と合いません。` });
    }
    // 人件費の入力漏れ
    if (num(d.sales) > 0 && !isNumber(d.labor)) {
      issues.push({ sheet: '営業分析表', cell: `${c.labor}${d.row}`, msg: `${label}：売上はありますが、人件費が入っていません。` });
    }
    // 営業分析表の仕入（Z列）と、FOOD・DRINK・消耗品シートの合計
    const actual = purchaseByDate[d.key] || 0;
    const z = num(d.purchaseZ);
    if (Math.abs(z - actual) >= 1) {
      issues.push({ sheet: '営業分析表', cell: `${c.purchase}${d.row}`, msg: `${label}：仕入が${round0(z)}円ですが、FOOD・DRINK・消耗品シートの合計は${round0(actual)}円です（差 ${signed(z - actual)}円）。このツールはシートの合計を使います。` });
    }
    // 現金差異：レジ現金 −（前日レジ現金 ＋ 現金売上）＋ 入金（現金管理の列がある店舗だけ）
    if (!c.cashDiff) return;
    let diff = null;
    if (i === 0) {
      // 先月末のレジ現金が分かるときは、それで計算し直す（式の数字の更新忘れは checkMonthStartCash で知らせる）
      if (prevLast !== null && isNumber(d.register)) diff = d.register - (prevLast + num(d.cashSales)) + num(d.deposit);
      else diff = isNumber(d.cashDiff) ? d.cashDiff : null;
    } else if (isNumber(d.register) && isNumber(days[i - 1].register)) {
      diff = d.register - (days[i - 1].register + num(d.cashSales)) + num(d.deposit);
    }
    if (diff !== null && Math.abs(diff) >= 1) {
      const noReason = normText(d.reason) === '';
      if (Math.abs(diff) >= 10000) {
        issues.push({ sheet: '営業分析表', cell: `${c.cashDiff}${d.row}`, msg: `${label}：現金差異が${signed(diff)}円です（大きな差異）。入金額や入金日の入力を確認してください。${noReason ? '理由は未記入です。' : ''}` });
      } else if (noReason) {
        issues.push({ sheet: '営業分析表', cell: `${c.reason}${d.row}`, msg: `${label}：現金差異${signed(diff)}円の理由が記入されていません。` });
      }
    }
  });
  if (days.every((d) => !isNumber(d.hours))) {
    issues.push({ sheet: '営業分析表', cell: `${c.hours}列`, msg: '勤務の時間数が1日も入力されていません（人時売上が出せません）。' });
  }
  return issues;
}

/** 期間と累計を集計する。start/end は 'yyyy-MM-dd'。layout はランチ・ディナーの税抜換算に使う */
function aggregate(days, purchaseByDate, start, end, layout) {
  const lay = layout || {};
  const monthStart = start.slice(0, 8) + '01';
  const sum = (from, to) => {
    const t = { budget: 0, sales: 0, labor: 0, purchase: 0, lunch: 0, dinner: 0, lunchCust: 0, dinnerCust: 0, days: 0 };
    days.forEach((d) => {
      if (d.key < from || d.key > to) return;
      t.days++;
      t.budget += num(d.budget); t.sales += num(d.sales); t.labor += num(d.labor);
      t.purchase += purchaseByDate[d.key] || 0;
      t.lunch += mealSales(d, lay, 'lunch'); t.dinner += mealSales(d, lay, 'dinner');
      t.lunchCust += num(d.lunchCust); t.dinnerCust += num(d.dinnerCust);
    });
    return t;
  };
  const p = sum(start, end);
  const cum = sum(monthStart, end);
  const rate = (a, b) => (b > 0 ? round4(a / b) : null);
  return {
    period: p, cumulative: cum,
    values: {
      periodBudget: Math.round(p.budget), periodSales: Math.round(p.sales),
      periodPurchaseRate: rate(p.purchase, p.sales), periodLaborRate: rate(p.labor, p.sales),
      cumPurchaseRate: rate(cum.purchase, cum.sales), cumLaborRate: rate(cum.labor, cum.sales),
      lunchSales: Math.round(p.lunch), lunchCust: p.lunchCust, dinnerSales: Math.round(p.dinner), dinnerCust: p.dinnerCust,
    },
  };
}

/** 1週目用：今月の予算・前年同月の売上 */
function monthFigures(days) {
  const budget = days.reduce((s, d) => s + num(d.budget), 0);
  const prevYear = days.reduce((s, d) => s + num(d.prevYear), 0);
  return { monthBudget: budget || null, prevYearMonthSales: prevYear || null };
}

/** 1週目用：先月の実際原価率と客単価（先月の営業分析表から） */
function prevMonthFigures(prevDays, prevPurchaseByDate, prevInventoryStart, inventoryEndTotal, layout) {
  const lay = layout || {};
  const t = prevDays.reduce((a, d) => {
    a.sales += num(d.sales); a.lunch += mealSales(d, lay, 'lunch'); a.dinner += mealSales(d, lay, 'dinner');
    a.lc += num(d.lunchCust); a.dc += num(d.dinnerCust); a.purchase += prevPurchaseByDate[d.key] || 0;
    return a;
  }, { sales: 0, lunch: 0, dinner: 0, lc: 0, dc: 0, purchase: 0 });
  const costRate = (t.sales > 0 && isNumber(prevInventoryStart) && isNumber(inventoryEndTotal))
    ? round4((prevInventoryStart + t.purchase - inventoryEndTotal) / t.sales) : null;
  return {
    prevMonthCostRate: costRate,
    prevMonthLunchUnit: t.lc > 0 ? Math.round(t.lunch / t.lc) : null,
    prevMonthDinnerUnit: t.dc > 0 ? Math.round(t.dinner / t.dc) : null,
    prevMonthAvgUnit: (t.lc + t.dc) > 0 ? Math.round(t.sales / (t.lc + t.dc)) : null,
    detail: { ...t, prevInventoryStart, inventoryEndTotal },
  };
}

/** 期間の確認。問題があればメッセージの配列を返す */
function validatePeriod(start, end, days) {
  const msgs = [];
  if (!start || !end) msgs.push('開始日と終了日を確認できません。');
  else {
    if (start > end) msgs.push('開始日が終了日より後になっています。');
    if (start.slice(0, 7) !== end.slice(0, 7)) msgs.push('期間が月をまたいでいます。同じ月の中で指定してください（例：5日間にするなど）。');
    if (days && days.length) {
      const month = days[0].key.slice(0, 7);
      if (start.slice(0, 7) !== month) msgs.push(`営業分析表は${month.replace('-', '年')}月のファイルですが、指定した期間は${start.slice(0, 7).replace('-', '年')}月です。設定のリンクを確認してください。`);
    }
  }
  return msgs;
}

function round0(v) { return Math.round(v).toLocaleString('ja-JP'); }
function round4(v) { return Math.round(v * 10000) / 10000; }
function signed(v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v)).toLocaleString('ja-JP'); }
function fmtValue(v) {
  if (v instanceof Date) return `${v.getMonth() + 1}/${v.getDate()}`;
  if (isNumber(v)) return Math.abs(v) < 1 && v !== 0 ? (Math.round(v * 1000) / 10) + '%' : v.toLocaleString('ja-JP');
  return v === '' || v == null ? '（空欄）' : String(v);
}

// ═══════════════════════════════════════════
// ここから下は Googleスプレッドシートを操作する部分
// ═══════════════════════════════════════════

function onOpen() {
  SpreadsheetApp.getUi().createMenu('週次報告')
    .addItem('① 集計する（本部の報告書にはまだ書き込みません）', 'runAggregate')
    .addItem('② 本部の報告書に書き込む', 'runWrite')
    .addSeparator()
    .addItem('初期設定（シートを作る）', 'setup')
    .addToUi();
}

function tz() { return Session.getScriptTimeZone() || 'Asia/Tokyo'; }
function dateKey(d) { return Utilities.formatDate(d, tz(), 'yyyy-MM-dd'); }

/** 初期設定：ツールに必要なシートを作る（既にあるシートはそのまま） */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const get = (name) => ss.getSheetByName(name) || ss.insertSheet(name);

  const s = get('設定');
  if (!s.getRange('A1').getValue()) {
    s.getRange('A1').setValue('設定（月に1回、リンクを貼り替えてください）').setFontWeight('bold');
    s.getRange('A3:A7').setValues([['店舗名'], ['営業分析表（今月）のリンク'], ['営業分析表（先月）のリンク'], ['本部の週間マネジメント報告書のリンク'], ['（説明）']]);
    s.getRange('B3').setValue('四郎吉');
    s.getRange('B7').setValue('先月のリンクは、1週目の「先月の実際原価率」「先月客単価」を出すときだけ使います。');
    s.getRange('B3:B6').setBackground(COLOR_INPUT);
    s.setColumnWidth(1, 260); s.setColumnWidth(2, 520);
  }

  const r = get('実行');
  if (!r.getRange('A1').getValue()) {
    r.getRange('A1').setValue('実行（毎週）').setFontWeight('bold');
    r.getRange('A3:A5').setValues([['書き込む週'], ['開始日'], ['終了日']]);
    r.getRange('B3').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(WEEK_SHEETS, true).build()).setValue('1週目');
    r.getRange('B4:B5').setDataValidation(SpreadsheetApp.newDataValidation().requireDate().build()).setNumberFormat('yyyy/mm/dd');
    r.getRange('B3:B5').setBackground(COLOR_INPUT);
    r.getRange('C4').setValue('空欄のときは、本部の報告書のその週の「報告期間」を使います。');
    r.getRange('A7').setValue('手順：メニュー「週次報告」→「① 集計する」→「集計結果」シートを確認 →「② 本部の報告書に書き込む」');
    r.setColumnWidth(1, 160); r.setColumnWidth(2, 160);
  }

  get('集計結果');
  get('チェック結果');

  const h = get('使い方');
  if (!h.getRange('A1').getValue()) {
    h.getRange('A1:A12').setValues([
      ['使い方'],
      ['1. 「設定」シートに、今月の営業分析表・先月の営業分析表・本部の報告書のリンクを貼る（月に1回）'],
      ['2. 「実行」シートで、書き込む週を選ぶ。期間を変えたいときだけ開始日・終了日を入れる（同じ月の中で）'],
      ['3. メニュー「週次報告」→「① 集計する」を押す'],
      ['4. 「チェック結果」で営業分析表の入力ミスを確認する'],
      ['5. 「集計結果」で書き込む値を確認する（黄色＝上書きになる欄）'],
      ['6. メニュー「週次報告」→「② 本部の報告書に書き込む」を押す'],
      ['7. 本部の報告書で、手入力の欄（口コミ・SNS・施策・振り返りなど）を書いて、リンクを提出する'],
      [''],
      ['・仕入は、営業分析表の仕入欄ではなく、FOOD・DRINK・消耗品シートの合計を使います。'],
      ['・本部の報告書で数式が入っている欄には書き込みません。行・列・書式にも触れません。'],
      ['・黄色のセルが入力するセル、青のセルは自動で表示されるセルです。'],
    ]);
    h.getRange('A1').setFontWeight('bold');
    h.setColumnWidth(1, 900);
  }
  SpreadsheetApp.getUi().alert('初期設定が終わりました。「設定」シートにリンクを入力してください。');
}

function readSettings() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const s = ss.getSheetByName('設定');
  const r = ss.getSheetByName('実行');
  if (!s || !r) throw new Error('「設定」「実行」シートがありません。メニュー「週次報告」→「初期設定」を先に実行してください。');
  const store = String(s.getRange('B3').getValue()).trim();
  const settings = {
    store,
    analysisUrl: String(s.getRange('B4').getValue()).trim(),
    prevAnalysisUrl: String(s.getRange('B5').getValue()).trim(),
    hqUrl: String(s.getRange('B6').getValue()).trim(),
    week: String(r.getRange('B3').getValue()).trim(),
    start: r.getRange('B4').getValue(),
    end: r.getRange('B5').getValue(),
  };
  const found = findLayout(store);
  if (!found) throw new Error(`店舗名「${store}」の設定がありません。「設定」シートの店舗名を、${Object.keys(STORE_LAYOUTS).join('・')}のどれかにしてください。`);
  settings.store = found.key;
  if (!settings.analysisUrl) throw new Error('「設定」シートに、今月の営業分析表のリンクを入力してください。');
  if (!settings.hqUrl) throw new Error('「設定」シートに、本部の報告書のリンクを入力してください。');
  if (WEEK_SHEETS.indexOf(settings.week) < 0) throw new Error('「実行」シートで、書き込む週（1週目〜5週目）を選んでください。');
  return settings;
}

function fileIdFromUrl(url) {
  const m = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(url) || /[?&]id=([a-zA-Z0-9_-]{20,})/.exec(url);
  if (!m) throw new Error(`リンクからファイルを特定できません：${url}`);
  return m[1];
}

/**
 * リンク先を読む。Excel（.xlsx）の場合は一時的にGoogleスプレッドシート形式のコピーを作り、
 * 読み終わったらすぐにゴミ箱へ移す（元のファイルは変更しない）。
 */
function withSpreadsheet(url, fn) {
  const id = fileIdFromUrl(url);
  const file = DriveApp.getFileById(id);
  if (file.getMimeType() === MimeType.GOOGLE_SHEETS) return fn(SpreadsheetApp.openById(id), file.getName());
  const copy = Drive.Files.copy({ name: `[一時・自動削除] ${file.getName()}`, mimeType: MimeType.GOOGLE_SHEETS }, id, { supportsAllDrives: true });
  try {
    return fn(SpreadsheetApp.openById(copy.id), file.getName());
  } finally {
    DriveApp.getFileById(copy.id).setTrashed(true);
  }
}

function sheetData(ss, name) {
  const sh = ss.getSheetByName(name);
  if (!sh) return null;
  const range = sh.getDataRange();
  return { values: range.getValues(), formulas: range.getFormulas() };
}

/**
 * 営業分析表のファイルを読み、日別データ・仕入・チェック結果をまとめて返す。
 * opts.prevLastRegister：先月最終日のレジ現金（月初の現金差異のチェックに使う）
 */
function loadAnalysis(url, layout, opts) {
  return withSpreadsheet(url, (ss, fileName) => {
    const a = sheetData(ss, layout.analysisSheet);
    if (!a) throw new Error(`「${fileName}」に「${layout.analysisSheet}」シートがありません。`);
    const parsed = parseAnalysis(a.values, a.formulas, layout, dateKey);
    if (parsed.errors.length) throw new Error(parsed.errors.join('\n'));

    const purchaseByDate = {};
    const issues = [];
    layout.purchaseSheets.forEach((name) => {
      const p = sheetData(ss, name);
      if (!p) { issues.push({ sheet: name, cell: '', msg: `「${name}」シートがありません。仕入に含めていません。` }); return; }
      const r = parsePurchaseSheet(p.values, dateKey);
      if (r.error) { issues.push({ sheet: name, cell: '', msg: r.error }); return; }
      Object.entries(r.byDate).forEach(([k, v]) => { purchaseByDate[k] = (purchaseByDate[k] || 0) + v; });
    });

    const rows = parsed.days.map((d) => d.row);
    issues.push(...checkFormulaColumns(layout.analysisSheet, a.values, a.formulas, rows, layout.formulaCheckCols));
    issues.push(...findErrorCells(layout.analysisSheet, a.values, rows[0], rows[rows.length - 1] + 3));
    issues.push(...checkDays(parsed.days, purchaseByDate, layout, opts));
    if (opts && layout.cols.cashDiff && parsed.days.length) {
      const first = parsed.days[0];
      const f = (a.formulas[first.row - 1] || [])[colIndex(layout.cols.cashDiff)];
      issues.push(...checkMonthStartCash(first, f, opts.prevLastRegister, layout));
    }

    const sum = sheetData(ss, layout.purchaseSummarySheet);
    if (sum) {
      const sumRows = [];
      sum.values.forEach((row, i) => { if (row[0] instanceof Date) sumRows.push(i + 1); });
      if (sumRows.length) {
        issues.push(...checkFormulaColumns(layout.purchaseSummarySheet, sum.values, sum.formulas, sumRows, layout.purchaseSummaryCheckCols));
        issues.push(...findErrorCells(layout.purchaseSummarySheet, sum.values, sumRows[0], sumRows[sumRows.length - 1] + 1));
      }
    }

    let inventory = null;
    const inv = sheetData(ss, layout.inventorySheet);
    if (inv) {
      inventory = parseInventory(inv.values, inv.formulas);
      issues.push(...inventory.issues);
    }
    return { fileName, days: parsed.days, prevInventory: parsed.prevInventory, purchaseByDate, issues, inventory };
  });
}

/** ① 集計する */
function runAggregate() {
  const ui = SpreadsheetApp.getUi();
  try {
    const st = readSettings();
    const layout = findLayout(st.store).layout;

    // 本部の報告書：書き込む週のシートと、今入っている値・数式を読む
    const hqSs = SpreadsheetApp.openByUrl(st.hqUrl);
    const hqSheet = hqSs.getSheetByName(st.week);
    if (!hqSheet) throw new Error(`本部の報告書に「${st.week}」シートがありません。`);
    const hqRange = hqSheet.getRange('A1:L75');
    const hqValues = hqRange.getValues();
    const hqFormulas = hqRange.getFormulas();
    const hqStart = hqValues[4][7], hqEnd = hqValues[4][10]; // H5, K5

    const start = st.start instanceof Date ? st.start : hqStart;
    const end = st.end instanceof Date ? st.end : hqEnd;
    if (!(start instanceof Date) || !(end instanceof Date)) throw new Error('報告期間が分かりません。「実行」シートに開始日と終了日を入れてください。');
    const sKey = dateKey(start), eKey = dateKey(end);

    // 先月の営業分析表（あれば）：月初の現金差異のチェックと、1週目の先月の数字に使う。先月分の入力チェックは表示しない
    const prev = st.prevAnalysisUrl ? loadAnalysis(st.prevAnalysisUrl, layout) : null;
    const prevLastDay = prev && prev.days.length ? prev.days[prev.days.length - 1] : null;
    const prevLastRegister = prevLastDay && isNumber(prevLastDay.register) ? prevLastDay.register : null;

    const an = loadAnalysis(st.analysisUrl, layout, { prevLastRegister });
    const periodMsgs = validatePeriod(sKey, eKey, an.days);
    if (periodMsgs.length) throw new Error(periodMsgs.join('\n'));

    const agg = aggregate(an.days, an.purchaseByDate, sKey, eKey, layout);
    const values = Object.assign({}, agg.values);
    let items = HQ_ITEMS_ALL_WEEKS.slice();
    const notes = [];

    if (st.week === '1週目') {
      items = items.concat(HQ_ITEMS_WEEK1);
      Object.assign(values, monthFigures(an.days));
      if (values.prevYearMonthSales === null) notes.push('前年同月売上：営業分析表の前年売上（D列）が空欄のため、書き込みません。');
      if (prev) {
        const invEnd = prev.inventory ? prev.inventory.total : null;
        const pm = prevMonthFigures(prev.days, prev.purchaseByDate, prev.prevInventory, invEnd, layout);
        Object.assign(values, pm);
        notes.push(`先月の実際原価率：（月初棚卸 ${round0(num(pm.detail.prevInventoryStart))} ＋ 仕入 ${round0(pm.detail.purchase)} − 月末棚卸 ${round0(num(invEnd))}）÷ 売上 ${round0(pm.detail.sales)}。月末棚卸は単価×個数で計算し直した値です。`);
      } else {
        notes.push('先月の営業分析表のリンクがないため、先月の実際原価率・先月客単価は書き込みません。');
      }
    }

    if (dateKey(hqStart instanceof Date ? hqStart : start) !== sKey || dateKey(hqEnd instanceof Date ? hqEnd : end) !== eKey) {
      notes.push(`指定した期間（${sKey}〜${eKey}）が、本部の報告書の報告期間（${hqStart instanceof Date ? dateKey(hqStart) : '空欄'}〜${hqEnd instanceof Date ? dateKey(hqEnd) : '空欄'}）と違います。報告期間の欄はこのツールでは変更しません。`);
    }

    // 書き込み計画をつくる
    const plan = items.map((it) => {
      const p = parseA1(it.cell);
      const lp = parseA1(it.label.cell);
      const current = hqValues[p.row][p.col];
      const formula = hqFormulas[p.row][p.col];
      const labelOk = normText(hqValues[lp.row][lp.col]) === normText(it.label.text);
      const value = values[it.key];
      let status;
      if (!labelOk) status = '見出しが違うため書き込まない';
      else if (formula) status = '数式の欄のため書き込まない';
      else if (value === null || value === undefined) status = '値がないため書き込まない';
      else if (current === '' || current === null) status = '書き込む';
      else if (current === value) status = '同じ値（変更なし）';
      else status = '上書きする';
      return { name: it.name, cell: it.cell, label: it.label, current, value, status };
    });

    writeResultSheet(st, sKey, eKey, an, agg, plan, notes);
    writeCheckSheet(an.issues);

    PropertiesService.getDocumentProperties().setProperty(PLAN_KEY, JSON.stringify({
      hqUrl: st.hqUrl, week: st.week, start: sKey, end: eKey, createdAt: new Date().toISOString(),
      items: plan.filter((x) => x.status === '書き込む' || x.status === '上書きする')
        .map((x) => ({ cell: x.cell, label: x.label, value: x.value, name: x.name })),
    }));

    const ow = plan.filter((x) => x.status === '上書きする').length;
    const wr = plan.filter((x) => x.status === '書き込む').length;
    ui.alert(`集計しました（${sKey}〜${eKey}、${agg.period.days}日間）。\n\n書き込む欄：${wr}か所／上書きする欄：${ow}か所\n営業分析表の確認事項：${an.issues.length}件\n\n「集計結果」「チェック結果」シートを確認してから、「② 本部の報告書に書き込む」を押してください。`);
  } catch (e) {
    ui.alert(`集計できませんでした。\n\n${e.message}`);
  }
}

/** ② 本部の報告書に書き込む */
function runWrite() {
  const ui = SpreadsheetApp.getUi();
  try {
    const raw = PropertiesService.getDocumentProperties().getProperty(PLAN_KEY);
    if (!raw) throw new Error('先に「① 集計する」を実行してください。');
    const plan = JSON.parse(raw);
    const st = readSettings();
    if (st.hqUrl !== plan.hqUrl || st.week !== plan.week) throw new Error('集計した後に「設定」か「実行」シートが変わっています。もう一度「① 集計する」を実行してください。');
    if (!plan.items.length) { ui.alert('書き込む欄がありません。'); return; }

    const ok = ui.alert('確認', `本部の報告書の「${plan.week}」に、${plan.items.length}か所を書き込みます（期間：${plan.start}〜${plan.end}）。\nよろしいですか？`, ui.ButtonSet.YES_NO);
    if (ok !== ui.Button.YES) return;

    const sheet = SpreadsheetApp.openByUrl(plan.hqUrl).getSheetByName(plan.week);
    const skipped = [];
    let written = 0;
    plan.items.forEach((it) => {
      if (normText(sheet.getRange(it.label.cell).getValue()) !== normText(it.label.text)) { skipped.push(`${it.cell}（見出しが変わっています）`); return; }
      const target = sheet.getRange(it.cell);
      if (target.getFormula()) { skipped.push(`${it.cell}（数式が入っています）`); return; }
      target.setValue(it.value);
      written++;
    });

    const res = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('集計結果');
    if (res) res.getRange('B3').setValue(`書き込み済み：${Utilities.formatDate(new Date(), tz(), 'yyyy/MM/dd HH:mm')}（${written}か所）`);
    PropertiesService.getDocumentProperties().deleteProperty(PLAN_KEY);
    ui.alert(`${written}か所を書き込みました。${skipped.length ? `\n書き込まなかった欄：${skipped.join('、')}` : ''}\n\n手入力の欄を記入して、リンクを提出してください。`);
  } catch (e) {
    ui.alert(`書き込めませんでした。\n\n${e.message}`);
  }
}

function writeResultSheet(st, sKey, eKey, an, agg, plan, notes) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName('集計結果') || ss.insertSheet('集計結果');
  sh.clear();
  const rows = [
    ['集計結果', ''],
    ['集計日時', Utilities.formatDate(new Date(), tz(), 'yyyy/MM/dd HH:mm')],
    ['状態', 'まだ書き込んでいません'],
    ['店舗／週', `${st.store}／${st.week}`],
    ['期間', `${sKey}〜${eKey}（${agg.period.days}日間）／累計は${sKey.slice(0, 8)}01〜${eKey}`],
    ['営業分析表', an.fileName],
    ['', ''],
  ];
  sh.getRange(1, 1, rows.length, 2).setValues(rows);
  sh.getRange('A1').setFontWeight('bold');

  const head = [['項目', 'セル', '本部の報告書の今の値', '書き込む値', '状態']];
  const body = plan.map((p) => [p.name, p.cell, fmtValue(p.current), fmtValue(p.value), p.status]);
  const top = rows.length + 1;
  sh.getRange(top, 1, 1, 5).setValues(head).setFontWeight('bold');
  sh.getRange(top + 1, 1, body.length, 5).setValues(body).setBackground(COLOR_AUTO);
  body.forEach((b, i) => { if (b[4] === '上書きする') sh.getRange(top + 1 + i, 1, 1, 5).setBackground(COLOR_INPUT); });

  const t = agg.period, c = agg.cumulative;
  const ref = [
    ['参考（期間）', `売上 ${round0(t.sales)}／予算 ${round0(t.budget)}／人件費 ${round0(t.labor)}／仕入（FOOD・DRINK・消耗品）${round0(t.purchase)}`],
    ['参考（累計）', `売上 ${round0(c.sales)}／予算 ${round0(c.budget)}／人件費 ${round0(c.labor)}／仕入 ${round0(c.purchase)}`],
  ];
  const noteRows = notes.map((n) => ['注意', n]);
  const after = ref.concat(noteRows);
  sh.getRange(top + body.length + 2, 1, after.length, 2).setValues(after);
  sh.setColumnWidth(1, 160); sh.setColumnWidth(2, 80); sh.setColumnWidth(3, 170); sh.setColumnWidth(4, 140); sh.setColumnWidth(5, 220);
}

function writeCheckSheet(issues) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName('チェック結果') || ss.insertSheet('チェック結果');
  sh.clear();
  sh.getRange('A1').setValue(`営業分析表の確認事項（${issues.length}件）`).setFontWeight('bold');
  if (!issues.length) { sh.getRange('A3').setValue('確認事項はありません。'); return; }
  sh.getRange(3, 1, 1, 3).setValues([['シート', 'セル', '内容']]).setFontWeight('bold');
  sh.getRange(4, 1, issues.length, 3).setValues(issues.map((x) => [x.sheet, x.cell, x.msg]));
  sh.setColumnWidth(1, 140); sh.setColumnWidth(2, 80); sh.setColumnWidth(3, 760);
}

// Node.js でのテスト用（Apps Script では使われない）
if (typeof module !== 'undefined') {
  module.exports = {
    colIndex, parseA1, parseAnalysis, parsePurchaseSheet, parseInventory, normalizeFormula,
    checkFormulaColumns, findErrorCells, checkDays, checkMonthStartCash, aggregate, monthFigures, prevMonthFigures,
    validatePeriod, findLayout, mealSales, STORE_LAYOUTS, HQ_ITEMS_ALL_WEEKS, HQ_ITEMS_WEEK1,
  };
}
