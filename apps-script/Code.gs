/**
 * 週次報告ツール（3店舗まとめ版：四郎吉・駄目な隣人・鰻川田）
 *
 * 3店舗の営業分析表（月ごとのファイル）の数字を集計し、
 * 各店舗の本部の「週間マネジメント報告書」の決まった欄に書き込む。
 * 書き込む週は、本部の報告書の報告期間から自動で選ぶ。
 *
 * 流れ：メニュー「週次報告」→「① 3店舗まとめて集計する」→ 集計結果を確認 →「② 3店舗まとめて本部の報告書に書き込む」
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
    purchaseSheets: ['FOOD', 'DRINK'],          // 原価（仕入れ率）に入れる仕入
    suppliesSheets: ['消耗品'],                 // 原価に入れない（営業分析表の仕入欄との照合だけに使う）
    purchaseSummarySheet: '仕入管理表',
    purchaseSummaryCheckCols: ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'],
    inventorySheet: '棚卸',
  },

  // 売上は税込で入力。本部の報告書には税抜で入れ、テイクアウトはディナーに含める。
  // テイクの税率は月によって違う（11月は÷1.1、12月は÷1.08）ので、ディナーは「日計(税抜) − ランチ(税抜)」で出し、営業分析表の日計(税抜)と必ず合わせる。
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
    dinnerFromSales: true,
    headerChecks: { J4: 'ランチ', K4: 'ディナー', L4: 'テイクアウト', N4: '日計(税抜)', Q4: 'ランチ日計', R4: 'ディナー日計' },
    prevInventoryCell: 'AC2', prevInventoryLabel: { cell: 'AB2', text: '前月棚卸' },
    formulaCheckCols: ['E', 'G', 'H', 'M', 'N', 'O', 'P', 'S', 'T', 'U', 'Y', 'Z', 'AB', 'AC', 'AD', 'AG', 'AH', 'AI'],
    purchaseSheets: ['FOOD', 'DRINK'],          // 原価（仕入れ率）に入れる仕入
    suppliesSheets: ['消耗品'],                 // 原価に入れない（営業分析表の仕入欄との照合だけに使う）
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
    purchaseSheets: ['FOOD', 'DRINK'],          // 原価（仕入れ率）に入れる仕入
    suppliesSheets: ['消耗品'],                 // 原価に入れない（営業分析表の仕入欄との照合だけに使う）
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
  if (which === 'dinner' && layout.dinnerFromSales) return num(day.sales) - mealSales(day, layout, 'lunch');
  const parts = (which === 'lunch' ? layout.lunchParts : layout.dinnerParts) || [which];
  const s = parts.reduce((a, p) => a + num(day[p]), 0);
  return s / (layout.taxDivisor || 1);
}

/** 照合用：ランチ・ディナー・テイクの入力から計算した日計(税抜)。
 *  ディナーを日計から出す店（隣人）は、テイク÷1.1（11月の式）とテイク÷1.08（12月の式）のうち日計に近い方を使う */
function salesFromParts(day, layout) {
  if (!layout.dinnerFromSales) return mealSales(day, layout, 'lunch') + mealSales(day, layout, 'dinner');
  const div = layout.taxDivisor || 1;
  const base = (num(day.lunch) + num(day.dinner)) / div;
  const take = (layout.dinnerParts || []).filter((p) => p !== 'dinner').reduce((a, p) => a + num(day[p]), 0);
  const cands = [base + take / div, base + num(day.takeout) / 1.08];
  return cands.reduce((b, x) => (Math.abs(x - num(day.sales)) < Math.abs(b - num(day.sales)) ? x : b));
}

// 本部の報告書に書き込む欄（全週共通）。label は欄の見出しで、書き込む前に照合する。
const HQ_ITEMS_ALL_WEEKS = [
  { key: 'periodBudget', name: '期間予算', cell: 'C14', label: { cell: 'B14', text: '期間予算' } },
  { key: 'periodSales', name: '期間売上', cell: 'C15', label: { cell: 'B15', text: '期間売上' } },
  { key: 'periodAchievement', name: '期間達成率', cell: 'C16', label: { cell: 'B16', text: '達成率' } },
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

/** 棚卸シート：単価×個数で合計を出し直し、シート上の合計とずれていないか確認する。
 *  1行目に「区分」の列があれば、「消耗品」の行は合計（原価計算用）から除く。空欄は食材として数える。 */
function parseInventory(values, formulas) {
  const issues = [];
  let total = 0;
  let supplies = 0;
  let sheetTotal = null;
  const header = (values[0] || []).map((v) => normText(v));
  const catCol = header.indexOf('区分');
  for (let r = 1; r < values.length; r++) {
    const f = String((formulas[r] || [])[5] || '');
    if (/^=SUM\(/i.test(f)) { sheetTotal = values[r][5]; continue; }
    const price = values[r][2], qty = values[r][4], amount = values[r][5];
    if (!isNumber(price) || !isNumber(qty)) continue;
    const calc = price * qty;
    const name = values[r][1];
    const cat = catCol >= 0 ? normText(values[r][catCol]) : '';
    if (cat === '消耗品') supplies += calc;
    else {
      total += calc;
      if (catCol >= 0 && cat !== '食材' && (calc !== 0 || name)) {
        const col = String.fromCharCode(65 + catCol);
        issues.push({ sheet: '棚卸', cell: `${col}${r + 1}`, msg: `${name}：区分が「${cat || '空欄'}」です。食材として原価に入れています。消耗品なら「消耗品」と入力してください。` });
      }
    }
    if (isNumber(amount) && Math.abs(calc - amount) >= 1) {
      issues.push({ sheet: '棚卸', cell: `F${r + 1}`, msg: `${name}：単価×個数＝${round0(calc)}円ですが、金額欄は${round0(amount)}円です（数式：${f}）。` });
    }
    if (price > 0 && price <= 1) {
      issues.push({ sheet: '棚卸', cell: `C${r + 1}`, msg: `${name}：単価が${price}円です。仮の単価の可能性があります。` });
    }
  }
  return { total, supplies, hasCategory: catCol >= 0, sheetTotal: isNumber(sheetTotal) ? sheetTotal : null, issues };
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
    const parts = salesFromParts(d, layout);
    if (isNumber(d.sales) && Math.abs(d.sales - parts) >= 1) {
      issues.push({ sheet: '営業分析表', cell: `${c.sales}${d.row}`, msg: `${label}：売上${round0(d.sales)}円が、ランチ・ディナーなどの合計${round0(parts)}円（税抜）と合いません。` });
    }
    // 人件費の入力漏れ
    if (num(d.sales) > 0 && !isNumber(d.labor)) {
      issues.push({ sheet: '営業分析表', cell: `${c.labor}${d.row}`, msg: `${label}：売上はありますが、人件費が入っていません。` });
    }
    // 営業分析表の仕入（Z列）と、仕入シートの合計の照合。
    // Z列は「消耗品込み」（2026年11月まで）と「消耗品抜き」（12月から）のどちらでもよい
    const supplies = (opts && opts.suppliesByDate && opts.suppliesByDate[d.key]) || 0;
    const food = purchaseByDate[d.key] || 0;
    const actual = food + supplies;
    const z = num(d.purchaseZ);
    if (Math.abs(z - actual) >= 1 && Math.abs(z - food) >= 1) {
      issues.push({ sheet: '営業分析表', cell: `${c.purchase}${d.row}`, msg: `${label}：仕入が${round0(z)}円ですが、FOOD・DRINK・消耗品シートの合計は${round0(actual)}円です（差 ${signed(z - actual)}円）。このツールはシートの合計を使い、仕入れ率は消耗品を除いて計算します。` });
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
      periodAchievement: rate(p.sales, p.budget),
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

/**
 * 書き込む週を決める。periods：[{ week: '1週目', start: 'yyyy-MM-dd', end: 'yyyy-MM-dd' }]（報告期間が空欄の週は除いておく）
 * 報告期間の終わりが今日まで（今日を含む）の週のうち、いちばん新しい週を選ぶ。なければ null。
 */
function pickWeek(periods, todayKey) {
  const done = periods.filter((p) => p.start && p.end && p.end <= todayKey);
  if (!done.length) return null;
  return done.reduce((a, b) => (b.end > a.end ? b : a));
}

// ═══════════════════════════════════════════
// ここから下は Googleスプレッドシートを操作する部分
// ═══════════════════════════════════════════

const STORE_ORDER = ['四郎吉', '駄目な隣人', '鰻川田'];
const AUTO_WEEK = '自動';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('週次報告')
    .addItem('① 3店舗まとめて集計する（本部の報告書にはまだ書き込みません）', 'runAggregate')
    .addItem('② 3店舗まとめて本部の報告書に書き込む', 'runWrite')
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
    s.getRange(3, 1, 1, 4).setValues([['店舗名'].concat(STORE_ORDER)]).setFontWeight('bold');
    s.getRange('B3:D3').setBackground(COLOR_AUTO);
    s.getRange('A4:A6').setValues([['営業分析表（今月）のリンク'], ['営業分析表（先月）のリンク'], ['本部の週間マネジメント報告書のリンク']]);
    s.getRange('B4:D6').setBackground(COLOR_INPUT);
    s.getRange('A8:A10').setValues([
      ['・黄色のセルにリンクを貼ってください。リンクが空欄の店舗は集計しません。'],
      ['・先月のリンクは、1週目の「先月の実際原価率」「先月客単価」と、四郎吉の月初の現金差異のチェックに使います。'],
      ['・本部の報告書は、Googleスプレッドシートに変換したもののリンクを貼ってください（Excelのままでは書き込めません）。'],
    ]);
    s.setColumnWidth(1, 260); s.setColumnWidth(2, 300); s.setColumnWidth(3, 300); s.setColumnWidth(4, 300);
  }

  const r = get('実行');
  if (!r.getRange('A1').getValue()) {
    r.getRange('A1').setValue('実行（毎週）').setFontWeight('bold');
    r.getRange('A3').setValue('書き込む週');
    r.getRange('B3').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList([AUTO_WEEK].concat(WEEK_SHEETS), true).build())
      .setValue(AUTO_WEEK).setBackground(COLOR_INPUT);
    r.getRange('C3').setValue('ふだんは「自動」のままにしてください。本部の報告書で、報告期間が今日までに終わった週のうち、いちばん新しい週を使います。');
    r.getRange('A5').setValue('手順：メニュー「週次報告」→「① 3店舗まとめて集計する」→「集計結果」「チェック結果」を確認 →「② 3店舗まとめて本部の報告書に書き込む」');
    r.setColumnWidth(1, 160); r.setColumnWidth(2, 120);
  }

  if (!r.getRange('A7').getValue()) {
    r.getRange('A7').setValue('週の期間（本部の報告書がOneDriveのExcelの店舗だけに使います。月に1回、本部のExcelの「報告期間」を写してください）').setFontWeight('bold');
    r.getRange('A8:C8').setValues([['週', '開始日', '終了日']]).setFontWeight('bold');
    r.getRange(9, 1, WEEK_SHEETS.length, 1).setValues(WEEK_SHEETS.map((w) => [w]));
    r.getRange(9, 2, WEEK_SHEETS.length, 2).setBackground(COLOR_INPUT)
      .setDataValidation(SpreadsheetApp.newDataValidation().requireDate().build()).setNumberFormat('yyyy/mm/dd');
  }
  if (!s.getRange('A11').getValue()) {
    s.getRange('A11').setValue('・本部の報告書がOneDriveのExcelの店舗は、本部の報告書のリンクを空欄にしてください。「集計結果」に、Excelに入力するセルと値の一覧を出します（Excelには自動で書き込みません）。');
  }

  get('集計結果');
  get('チェック結果');

  const h = get('使い方');
  if (!h.getRange('A1').getValue()) {
    const lines = [
      ['使い方'],
      ['1. 「設定」シートに、3店舗の今月の営業分析表・先月の営業分析表・本部の報告書のリンクを貼る（月に1回）'],
      ['2. メニュー「週次報告」→「① 3店舗まとめて集計する」を押す（書き込む週は自動で選びます）'],
      ['3. 「集計結果」の一番上の表で、3店舗の週・期間・件数を確認する'],
      ['4. 「チェック結果」で営業分析表の入力ミスを確認する（店舗ごとに表示）'],
      ['5. 「集計結果」の店舗ごとの表で、書き込む値を確認する（黄色＝上書きになる欄）'],
      ['6. メニュー「週次報告」→「② 3店舗まとめて本部の報告書に書き込む」を押す'],
      ['7. 本部の報告書で、手入力の欄（口コミ・SNS・施策・振り返りなど）を書いて、リンクを提出する'],
      [''],
      ['・1週目を書き直したいときなど、特定の週にしたいときだけ「実行」シートで週を選んでください。終わったら「自動」に戻してください。'],
      ['・仕入は、営業分析表の仕入欄ではなく、FOOD・DRINKシートの合計を使います（消耗品は原価に入れません）。'],
      ['・本部の報告書で数式が入っている欄には書き込みません。行・列・書式・報告期間の欄にも触れません。'],
      ['・黄色のセルが入力するセル、青のセルは自動で表示されるセルです。'],
    ];
    h.getRange(1, 1, lines.length, 1).setValues(lines);
    h.getRange('A1').setFontWeight('bold');
    h.setColumnWidth(1, 900);
  }
  SpreadsheetApp.getUi().alert('初期設定が終わりました。「設定」シートに3店舗のリンクを入力してください。');
}

/** 「設定」「実行」シートを読む。リンクが空欄の店舗は stores に入れない */
function readSettings() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const s = ss.getSheetByName('設定');
  const r = ss.getSheetByName('実行');
  if (!s || !r) throw new Error('「設定」「実行」シートがありません。メニュー「週次報告」→「初期設定」を先に実行してください。');
  const grid = s.getRange('B3:D6').getValues();
  const stores = [];
  const skipped = [];
  for (let c = 0; c < 3; c++) {
    const name = String(grid[0][c]).trim();
    if (!name) continue;
    const found = findLayout(name);
    if (!found) throw new Error(`「設定」シートの店舗名「${name}」の設定がありません。${Object.keys(STORE_LAYOUTS).join('・')}のどれかにしてください。`);
    const st = {
      store: found.key,
      analysisUrl: String(grid[1][c]).trim(),
      prevAnalysisUrl: String(grid[2][c]).trim(),
      hqUrl: String(grid[3][c]).trim(),
    };
    if (!st.analysisUrl && !st.hqUrl) { skipped.push(`${st.store}（リンクが空欄）`); continue; }
    if (!st.analysisUrl) throw new Error(`「設定」シートに、${st.store}の今月の営業分析表のリンクを入力してください。`);
    stores.push(st);
  }
  if (!stores.length) throw new Error('「設定」シートにリンクが入っている店舗がありません。');
  let week = String(r.getRange('B3').getValue()).trim() || AUTO_WEEK;
  if (week !== AUTO_WEEK && WEEK_SHEETS.indexOf(week) < 0) throw new Error('「実行」シートの書き込む週を、「自動」か「1週目」〜「5週目」にしてください。');
  const periods = r.getRange(9, 1, WEEK_SHEETS.length, 3).getValues().map((row) => ({
    week: String(row[0]).trim(),
    start: row[1] instanceof Date ? dateKey(row[1]) : '',
    end: row[2] instanceof Date ? dateKey(row[2]) : '',
  })).filter((x) => WEEK_SHEETS.indexOf(x.week) >= 0);
  return { stores, skipped, week, periods };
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
    // 消耗品：原価には入れない。営業分析表の仕入欄との照合だけに使う
    const suppliesByDate = {};
    (layout.suppliesSheets || []).forEach((name) => {
      const p = sheetData(ss, name);
      if (!p) return;
      const r = parsePurchaseSheet(p.values, dateKey);
      if (r.error) return;
      Object.entries(r.byDate).forEach(([k, v]) => { suppliesByDate[k] = (suppliesByDate[k] || 0) + v; });
    });

    const rows = parsed.days.map((d) => d.row);
    issues.push(...checkFormulaColumns(layout.analysisSheet, a.values, a.formulas, rows, layout.formulaCheckCols));
    issues.push(...findErrorCells(layout.analysisSheet, a.values, rows[0], rows[rows.length - 1] + 3));
    issues.push(...checkDays(parsed.days, purchaseByDate, layout, Object.assign({}, opts, { suppliesByDate })));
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

/** 本部の報告書から、各週の報告期間（H5〜K5）を読む */
function readHqPeriods(hqSs) {
  const out = [];
  WEEK_SHEETS.forEach((w) => {
    const sh = hqSs.getSheetByName(w);
    if (!sh) return;
    const v = sh.getRange('H5:K5').getValues()[0];
    out.push({ week: w, start: v[0] instanceof Date ? dateKey(v[0]) : '', end: v[3] instanceof Date ? dateKey(v[3]) : '' });
  });
  return out;
}

/**
 * 1店舗分を集計して、書き込み計画をつくる（画面には何も表示しない。自動実行でも使えるようにするため）
 * weekChoice：'自動' または '1週目'〜'5週目'。todayKey：'yyyy-MM-dd'
 */
function collectStore(st, weekChoice, todayKey, manualPeriods) {
  const layout = findLayout(st.store).layout;
  const notes = [];
  // 本部の報告書のリンクが空欄＝OneDriveのExcel（自動では書き込めないので、入力する値の一覧だけを出す）
  const manual = !st.hqUrl;

  // 書き込む週を決める（Googleの報告書：各週シートの報告期間／OneDrive：「実行」シートの週の期間）
  const hqSs = manual ? null : SpreadsheetApp.openByUrl(st.hqUrl);
  const periods = manual ? (manualPeriods || []) : readHqPeriods(hqSs);
  const periodPlace = manual ? '「実行」シートの「週の期間」' : '本部の報告書';
  let week = weekChoice;
  if (weekChoice === AUTO_WEEK) {
    const picked = pickWeek(periods, todayKey);
    if (!picked) throw new Error(`${periodPlace}に、報告期間が今日（${todayKey}）までに終わった週がありません。${manual ? '本部のExcelの報告期間を「実行」シートに入力してください。' : '報告期間の欄か、設定のリンク（今月の報告書か）を確認してください。'}`);
    week = picked.week;
  }
  let hqValues = null, hqFormulas = null, sKey, eKey;
  if (manual) {
    const p = periods.find((x) => x.week === week);
    if (!p || !p.start || !p.end) throw new Error(`${periodPlace}で、${week}の開始日・終了日が空欄です。`);
    sKey = p.start; eKey = p.end;
  } else {
    const hqSheet = hqSs.getSheetByName(week);
    if (!hqSheet) throw new Error(`本部の報告書に「${week}」シートがありません。`);
    const hqRange = hqSheet.getRange('A1:L75');
    hqValues = hqRange.getValues();
    hqFormulas = hqRange.getFormulas();
    const hqStart = hqValues[4][7], hqEnd = hqValues[4][10]; // H5, K5
    if (!(hqStart instanceof Date) || !(hqEnd instanceof Date)) throw new Error(`本部の報告書の「${week}」の報告期間（H5・K5）が空欄です。`);
    sKey = dateKey(hqStart); eKey = dateKey(hqEnd);
  }
  if (eKey > todayKey) notes.push(`「${week}」の報告期間は${eKey}までで、まだ終わっていません。途中までの数字です。`);

  // 先月の営業分析表：1週目の先月の数字と、現金管理の列がある店舗の月初チェックだけに使う（それ以外は読まない）
  const needPrev = st.prevAnalysisUrl && (week === '1週目' || layout.cols.cashDiff);
  const prev = needPrev ? loadAnalysis(st.prevAnalysisUrl, layout) : null;
  const prevLastDay = prev && prev.days.length ? prev.days[prev.days.length - 1] : null;
  const prevLastRegister = prevLastDay && isNumber(prevLastDay.register) ? prevLastDay.register : null;

  const an = loadAnalysis(st.analysisUrl, layout, { prevLastRegister });
  const periodMsgs = validatePeriod(sKey, eKey, an.days);
  if (periodMsgs.length) throw new Error(periodMsgs.join('\n'));

  const agg = aggregate(an.days, an.purchaseByDate, sKey, eKey, layout);
  const values = Object.assign({}, agg.values);
  let items = HQ_ITEMS_ALL_WEEKS.slice();

  if (week === '1週目') {
    items = items.concat(HQ_ITEMS_WEEK1);
    Object.assign(values, monthFigures(an.days));
    if (values.prevYearMonthSales === null) notes.push('前年同月売上：営業分析表の前年売上（D列）が空欄のため、書き込みません。');
    if (prev) {
      const invEnd = prev.inventory ? prev.inventory.total : null;
      const pm = prevMonthFigures(prev.days, prev.purchaseByDate, prev.prevInventory, invEnd, layout);
      Object.assign(values, pm);
      notes.push(`先月の実際原価率：（月初棚卸 ${round0(num(pm.detail.prevInventoryStart))} ＋ 仕入 ${round0(pm.detail.purchase)} − 月末棚卸 ${round0(num(invEnd))}）÷ 売上 ${round0(pm.detail.sales)}。月末棚卸は単価×個数で計算し直した値です。${prev.inventory && prev.inventory.hasCategory ? `区分「消耗品」の${round0(prev.inventory.supplies)}円は除いています。` : '棚卸シートに「区分」列がないため、全商品を含めています。'}`);
    } else {
      notes.push('先月の営業分析表のリンクがないため、先月の実際原価率・先月客単価は書き込みません。');
    }
  }

  // 書き込み計画をつくる
  if (manual) {
    const plan = items.map((it) => {
      const value = values[it.key];
      const status = value === null || value === undefined ? '値がないため入力しない' : 'Excelに入力する';
      return { name: it.name, cell: it.cell, label: it.label, current: '', value, status };
    });
    notes.push(`本部の報告書はOneDriveのExcelです。Excelの「${week}」タブに、上の表の「入力する値」を入力してください。Excelで数式が入っている欄（累計など）は入力しなくて大丈夫です。`);
    return { store: st.store, hqUrl: '', manual: true, week, sKey, eKey, an, agg, plan, notes };
  }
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

  return { store: st.store, hqUrl: st.hqUrl, week, sKey, eKey, an, agg, plan, notes };
}

function planPropKey(store) { return `${PLAN_KEY}:${store}`; }

function clearPlans() {
  const props = PropertiesService.getDocumentProperties();
  STORE_ORDER.forEach((s) => props.deleteProperty(planPropKey(s)));
  props.deleteProperty(PLAN_KEY);
}

/** ① 3店舗まとめて集計する */
function runAggregate() {
  const ui = SpreadsheetApp.getUi();
  try {
    const cfg = readSettings();
    const todayKey = dateKey(new Date());
    clearPlans();
    const results = cfg.stores.map((st) => {
      try {
        return collectStore(st, cfg.week, todayKey, cfg.periods);
      } catch (e) {
        return { store: st.store, error: e.message };
      }
    });

    const props = PropertiesService.getDocumentProperties();
    results.forEach((r) => {
      if (r.error || r.manual) return;
      props.setProperty(planPropKey(r.store), JSON.stringify({
        store: r.store, hqUrl: r.hqUrl, week: r.week, start: r.sKey, end: r.eKey, createdAt: new Date().toISOString(),
        items: r.plan.filter((x) => x.status === '書き込む' || x.status === '上書きする')
          .map((x) => ({ cell: x.cell, label: x.label, value: x.value, name: x.name })),
      }));
    });

    writeResultSheet(results, cfg);
    writeCheckSheet(results);

    const lines = results.map((r) => {
      if (r.error) return `✖ ${r.store}：集計できませんでした（「集計結果」に理由があります）`;
      if (r.manual) return `${r.store}：${r.week}（${r.sKey.slice(5)}〜${r.eKey.slice(5)}）OneDriveのExcelに手で入力${r.plan.filter((x) => x.status === 'Excelに入力する').length}か所・確認事項${r.an.issues.length}件`;
      const wr = r.plan.filter((x) => x.status === '書き込む').length;
      const ow = r.plan.filter((x) => x.status === '上書きする').length;
      return `${r.store}：${r.week}（${r.sKey.slice(5)}〜${r.eKey.slice(5)}）書き込む${wr}・上書き${ow}・確認事項${r.an.issues.length}件`;
    });
    if (cfg.skipped.length) lines.push(`集計しなかった店舗：${cfg.skipped.join('、')}`);
    const anyManual = results.some((r) => r.manual);
    ui.alert(`集計しました。\n\n${lines.join('\n')}\n\n「集計結果」「チェック結果」シートを確認してから、「② 3店舗まとめて本部の報告書に書き込む」を押してください。${anyManual ? '\nOneDriveのExcelの店舗は、「集計結果」の「入力する値」をExcelに入力してください（②では書き込みません）。' : ''}`);
  } catch (e) {
    ui.alert(`集計できませんでした。\n\n${e.message}`);
  }
}

/** ② 3店舗まとめて本部の報告書に書き込む */
function runWrite() {
  const ui = SpreadsheetApp.getUi();
  try {
    const props = PropertiesService.getDocumentProperties();
    const plans = STORE_ORDER.map((s) => props.getProperty(planPropKey(s))).filter((x) => x).map((x) => JSON.parse(x));
    if (!plans.length) throw new Error('Googleスプレッドシートの報告書に書き込む店舗がありません。先に「① 3店舗まとめて集計する」を実行してください。\nOneDriveのExcelの店舗は、「集計結果」の「入力する値」をExcelに手で入力してください。');
    const cfg = readSettings();
    plans.forEach((p) => {
      const st = cfg.stores.find((x) => x.store === p.store);
      if (!st || st.hqUrl !== p.hqUrl) throw new Error(`集計した後に「設定」シートの${p.store}のリンクが変わっています。もう一度「① 集計する」を実行してください。`);
      if (cfg.week !== AUTO_WEEK && cfg.week !== p.week) throw new Error('集計した後に「実行」シートの週が変わっています。もう一度「① 集計する」を実行してください。');
    });
    const targets = plans.filter((p) => p.items.length);
    if (!targets.length) { ui.alert('書き込む欄がありません（すべて同じ値か、書き込まない欄です）。'); return; }

    const summary = targets.map((p) => `・${p.store}：${p.week}（${p.start}〜${p.end}）に${p.items.length}か所`).join('\n');
    const ok = ui.alert('確認', `本部の報告書に書き込みます。\n\n${summary}\n\nよろしいですか？`, ui.ButtonSet.YES_NO);
    if (ok !== ui.Button.YES) return;

    const done = [];
    targets.forEach((p) => {
      try {
        const sheet = SpreadsheetApp.openByUrl(p.hqUrl).getSheetByName(p.week);
        if (!sheet) throw new Error(`「${p.week}」シートがありません`);
        const skipped = [];
        let written = 0;
        p.items.forEach((it) => {
          if (normText(sheet.getRange(it.label.cell).getValue()) !== normText(it.label.text)) { skipped.push(`${it.cell}（見出しが変わっています）`); return; }
          const target = sheet.getRange(it.cell);
          if (target.getFormula()) { skipped.push(`${it.cell}（数式が入っています）`); return; }
          target.setValue(it.value);
          written++;
        });
        props.deleteProperty(planPropKey(p.store));
        done.push(`・${p.store}：${written}か所を書き込みました${skipped.length ? `（書き込まなかった欄：${skipped.join('、')}）` : ''}`);
      } catch (e) {
        done.push(`✖ ${p.store}：書き込めませんでした（${e.message}）`);
      }
    });

    const res = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('集計結果');
    if (res) res.getRange('B3').setValue(`書き込み済み：${Utilities.formatDate(new Date(), tz(), 'yyyy/MM/dd HH:mm')}`);
    ui.alert(`${done.join('\n')}\n\n本部の報告書で手入力の欄を記入して、リンクを提出してください。`);
  } catch (e) {
    ui.alert(`書き込めませんでした。\n\n${e.message}`);
  }
}

function writeResultSheet(results, cfg) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName('集計結果') || ss.insertSheet('集計結果');
  sh.clear();
  const W = 7;
  const pad = (row) => row.concat(Array(W - row.length).fill(''));
  const out = [];       // 書き込む行
  const styles = [];    // { row, kind }
  const add = (row, kind) => { out.push(pad(row)); if (kind) styles.push({ row: out.length, kind }); };

  add(['集計結果'], 'title');
  add(['集計日時', Utilities.formatDate(new Date(), tz(), 'yyyy/MM/dd HH:mm')]);
  add(['状態', 'まだ書き込んでいません']);
  add(['書き込む週', cfg.week === AUTO_WEEK ? '自動（報告期間が今日までに終わった、いちばん新しい週）' : `${cfg.week}（「実行」シートで指定）`]);
  add(['']);
  add(['店舗', '週', '期間', '書き込む', '上書きする', '確認事項', '状態'], 'head');
  results.forEach((r) => {
    if (r.error) { add([r.store, '', '', '', '', '', `集計できませんでした：${r.error}`], 'error'); return; }
    if (r.manual) {
      add([r.store, r.week, `${r.sKey}〜${r.eKey}（${r.agg.period.days}日間）`, r.plan.filter((x) => x.status === 'Excelに入力する').length, '—', r.an.issues.length, 'OneDriveのExcelに手で入力'], 'warn');
      return;
    }
    const wr = r.plan.filter((x) => x.status === '書き込む').length;
    const ow = r.plan.filter((x) => x.status === '上書きする').length;
    add([r.store, r.week, `${r.sKey}〜${r.eKey}（${r.agg.period.days}日間）`, wr, ow, r.an.issues.length, r.notes.length ? '注意あり（下を確認）' : 'OK'], ow ? 'warn' : 'auto');
  });
  cfg.skipped.forEach((s) => add([s, '', '', '', '', '', '集計しませんでした'], 'auto'));

  results.forEach((r) => {
    if (r.error) return;
    add(['']);
    add([`■ ${r.store}（${r.week}）`, `営業分析表：${r.an.fileName}`], 'title');
    if (r.manual) {
      add(['項目', 'セル', '入力する値', '状態'], 'head');
      r.plan.forEach((p) => add([p.name, p.cell, p.value === null || p.value === undefined ? '' : fmtValue(p.value), p.status], p.status === 'Excelに入力する' ? 'warn' : 'auto'));
    } else {
      add(['項目', 'セル', '本部の報告書の今の値', '書き込む値', '状態'], 'head');
      r.plan.forEach((p) => add([p.name, p.cell, fmtValue(p.current), fmtValue(p.value), p.status], p.status === '上書きする' ? 'warn' : 'auto'));
    }
    const t = r.agg.period, c = r.agg.cumulative;
    add(['参考（期間）', `売上 ${round0(t.sales)}／予算 ${round0(t.budget)}／人件費 ${round0(t.labor)}／仕入（FOOD・DRINK、消耗品は除く）${round0(t.purchase)}`]);
    add(['参考（累計）', `${r.sKey.slice(0, 8)}01〜${r.eKey}：売上 ${round0(c.sales)}／予算 ${round0(c.budget)}／人件費 ${round0(c.labor)}／仕入 ${round0(c.purchase)}`]);
    r.notes.forEach((n) => add(['注意', n], 'warn'));
  });

  sh.getRange(1, 1, out.length, W).setValues(out);
  styles.forEach(({ row, kind }) => {
    const rg = sh.getRange(row, 1, 1, W);
    if (kind === 'title' || kind === 'head') rg.setFontWeight('bold');
    if (kind === 'auto') rg.setBackground(COLOR_AUTO);
    if (kind === 'warn') rg.setBackground(COLOR_INPUT);
    if (kind === 'error') rg.setBackground('#f8d7da');
  });
  sh.setColumnWidth(1, 160); sh.setColumnWidth(2, 90); sh.setColumnWidth(3, 230); sh.setColumnWidth(4, 140);
  sh.setColumnWidth(5, 200); sh.setColumnWidth(6, 80); sh.setColumnWidth(7, 220);
}

function writeCheckSheet(results) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName('チェック結果') || ss.insertSheet('チェック結果');
  sh.clear();
  const rows = [];
  results.forEach((r) => {
    if (r.error) return;
    r.an.issues.forEach((x) => rows.push([r.store, x.sheet, x.cell, x.msg]));
  });
  const counts = results.filter((r) => !r.error).map((r) => `${r.store} ${r.an.issues.length}件`).join('／');
  sh.getRange('A1').setValue(`営業分析表の確認事項（${counts}）`).setFontWeight('bold');
  if (!rows.length) { sh.getRange('A3').setValue('確認事項はありません。'); return; }
  sh.getRange(3, 1, 1, 4).setValues([['店舗', 'シート', 'セル', '内容']]).setFontWeight('bold');
  sh.getRange(4, 1, rows.length, 4).setValues(rows);
  sh.setColumnWidth(1, 100); sh.setColumnWidth(2, 120); sh.setColumnWidth(3, 70); sh.setColumnWidth(4, 760);
}

// Node.js でのテスト用（Apps Script では使われない）
if (typeof module !== 'undefined') {
  module.exports = {
    colIndex, parseA1, parseAnalysis, parsePurchaseSheet, parseInventory, normalizeFormula,
    checkFormulaColumns, findErrorCells, checkDays, checkMonthStartCash, aggregate, monthFigures, prevMonthFigures,
    validatePeriod, findLayout, mealSales, pickWeek, fmtValue, STORE_LAYOUTS, HQ_ITEMS_ALL_WEEKS, HQ_ITEMS_WEEK1,
  };
}
