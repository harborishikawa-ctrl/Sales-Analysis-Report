// 3店舗まとめ版（① 3店舗まとめて集計 → ② 3店舗まとめて書き込む）を、
// Googleスプレッドシートの代わりに模擬のシートを使って、実際の営業分析表（JSON）で通しで確かめるテスト。
// 使い方: TZ=Asia/Tokyo node tests/multi.test.js <四郎吉のJSON> <隣人のJSON> <川田のJSON>
//   JSONは python3 -I tests/dump_xlsx.py <営業分析表.xlsx> <出力.json> で作る（2026年11月のファイルを想定）
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const CODE = fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8');
const FILES = { '四郎吉': process.argv[2], '駄目な隣人': process.argv[3], '鰻川田': process.argv[4] };
const pad2 = (n) => String(n).padStart(2, '0');
const CODE_OF = { '四郎吉': 'shiro', '駄目な隣人': 'tonari', '鰻川田': 'kawata' }; // リンクの中のIDは英数字

let pass = 0;
const eq = (a, e, label) => { assert.deepStrictEqual(a, e, label); pass++; };
const ok = (v, label) => { assert.ok(v, label); pass++; };

// ── 模擬のシート ───────────────────────────────
function colIndex(letter) { let n = 0; for (const ch of letter) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }
function a1ToRC(a1) {
  const m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(a1);
  const r1 = Number(m[2]) - 1, c1 = colIndex(m[1]);
  const r2 = m[3] ? Number(m[4]) - 1 : r1, c2 = m[3] ? colIndex(m[3]) : c1;
  return [r1, c1, r2 - r1 + 1, c2 - c1 + 1];
}
class MockSheet {
  constructor(name, values, formulas) { this.name = name; this.v = values || []; this.f = formulas || []; this.writes = []; }
  cell(r, c) { return (this.v[r] || [])[c]; }
  set(r, c, val) { while (this.v.length <= r) this.v.push([]); this.v[r][c] = val; if (this.f[r]) this.f[r][c] = ''; }
  getRange(a, b, c, d) {
    const [r, col, nr, nc] = typeof a === 'string' ? a1ToRC(a) : [a - 1, b - 1, c || 1, d || 1];
    const sh = this;
    const grid = (src, blank) => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const x = (src[r + i] || [])[col + j]; return x === undefined || x === null ? blank : x; }));
    const rg = {
      getValues: () => grid(sh.v, ''),
      getValue: () => grid(sh.v, '')[0][0],
      getFormulas: () => grid(sh.f, ''),
      getFormula: () => grid(sh.f, '')[0][0],
      setValues: (vals) => { vals.forEach((row, i) => row.forEach((x, j) => sh.set(r + i, col + j, x))); return rg; },
      setValue: (x) => { sh.set(r, col, x); sh.writes.push(`${a}`); return rg; },
      setBackground: () => rg, setFontWeight: () => rg, setDataValidation: () => rg, setNumberFormat: () => rg,
    };
    return rg;
  }
  getDataRange() { const nr = this.v.length, nc = Math.max(0, ...this.v.map((x) => x.length)); return this.getRange(1, 1, nr, nc); }
  clear() { this.v = []; this.f = []; }
  setColumnWidth() {}
}
class MockSS {
  constructor(sheets) { this.sheets = sheets; }
  getSheetByName(n) { return this.sheets[n] || null; }
  insertSheet(n) { this.sheets[n] = new MockSheet(n); return this.sheets[n]; }
}

// ── 実行環境をつくる（today：'yyyy-MM-dd'） ─────────────
function makeEnv(today) {
  const alerts = [];
  const docProps = {};
  const sandbox = { module: { exports: {} }, console };
  vm.createContext(sandbox);
  // 引数なしの new Date() を「今日」に固定する
  sandbox.__FIXED = new Date(`${today}T23:30:00`).getTime();
  vm.runInContext('const __RealDate = Date; globalThis.Date = class extends __RealDate { constructor(...a) { if (a.length) super(...a); else super(__FIXED); } static now() { return __FIXED; } };', sandbox);
  const D = (key) => vm.runInContext(`new Date(${JSON.stringify(key + 'T00:00:00')})`, sandbox);

  // 営業分析表（JSON → 模擬のスプレッドシート）
  const analysis = {};
  const loadJson = (file) => {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const sheets = {};
    for (const [n, s] of Object.entries(raw)) {
      const vals = s.values.map((row) => row.map((x) => (x && x.__date ? D(x.__date) : x)));
      sheets[n] = new MockSheet(n, vals, s.formulas);
    }
    return new MockSS(sheets);
  };
  for (const [store, file] of Object.entries(FILES)) analysis[`id-analysis-${CODE_OF[store]}-xxxxxxxxxxxxxxxx`] = loadJson(file);

  // 本部の報告書（各週：H5〜K5 が報告期間、見出しは Code.gs の定義どおり）
  const PERIODS = [['1週目', '2026-11-01', '2026-11-08'], ['2週目', '2026-11-09', '2026-11-15'], ['3週目', '2026-11-16', '2026-11-22'], ['4週目', '2026-11-23', '2026-11-29'], ['5週目', '2026-11-30', '2026-11-30']];
  const G0 = (() => { const sb = { module: { exports: {} } }; vm.createContext(sb); vm.runInContext(CODE, sb); return sb.module.exports; })();
  const hq = {};
  for (const store of Object.keys(FILES)) {
    const sheets = {};
    for (const [w, s, e] of PERIODS) {
      const sh = new MockSheet(w, Array.from({ length: 75 }, () => Array(12).fill('')), Array.from({ length: 75 }, () => Array(12).fill('')));
      sh.v[4][7] = D(s); sh.v[4][10] = D(e);
      for (const it of G0.HQ_ITEMS_ALL_WEEKS.concat(G0.HQ_ITEMS_WEEK1)) {
        const [lr, lc] = a1ToRC(it.label.cell); sh.v[lr][lc] = it.label.text;
      }
      sheets[w] = sh;
    }
    hq[`https://docs.google.com/spreadsheets/d/id-hq-${CODE_OF[store]}-xxxxxxxxxxxxxxxx/edit`] = new MockSS(sheets);
  }

  const tool = new MockSS({});
  sandbox.SpreadsheetApp = {
    getActiveSpreadsheet: () => tool,
    openByUrl: (u) => { if (!hq[u]) throw new Error(`開けません：${u}`); return hq[u]; },
    openById: (id) => { if (!analysis[id]) throw new Error(`開けません：${id}`); return analysis[id]; },
    getUi: () => ({
      alert: (...a) => { alerts.push(a.length === 1 ? a[0] : a[1]); return 'YES'; },
      ButtonSet: { YES_NO: 'YES_NO' }, Button: { YES: 'YES' },
    }),
    newDataValidation: () => { const b = { requireValueInList: () => b, requireDate: () => b, build: () => ({}) }; return b; },
  };
  sandbox.DriveApp = { getFileById: (id) => { if (!analysis[id]) throw new Error(`ファイルがありません：${id}`); return { getMimeType: () => 'sheets', getName: () => `営業分析表 ${id}` }; } };
  sandbox.MimeType = { GOOGLE_SHEETS: 'sheets' };
  sandbox.Session = { getScriptTimeZone: () => 'Asia/Tokyo' };
  sandbox.Utilities = { formatDate: (d, _tz, fmt) => fmt.replace('yyyy', d.getFullYear()).replace('MM', pad2(d.getMonth() + 1)).replace('dd', pad2(d.getDate())).replace('HH', pad2(d.getHours())).replace('mm', pad2(d.getMinutes())) };
  sandbox.PropertiesService = { getDocumentProperties: () => ({ getProperty: (k) => (k in docProps ? docProps[k] : null), setProperty: (k, v) => { docProps[k] = v; }, deleteProperty: (k) => { delete docProps[k]; } }) };
  vm.runInContext(CODE, sandbox);

  const G = sandbox.module.exports;
  const call = (fn) => vm.runInContext(`${fn}()`, sandbox);
  call('setup');
  const set = tool.getSheetByName('設定');
  const fillLinks = (stores) => STORE_COLS.forEach(([store, col]) => {
    const on = stores.includes(store);
    set.getRange(`${col}4`).setValue(on ? `https://docs.google.com/spreadsheets/d/id-analysis-${CODE_OF[store]}-xxxxxxxxxxxxxxxx/edit` : '');
    set.getRange(`${col}5`).setValue('');
    set.getRange(`${col}6`).setValue(on ? `https://docs.google.com/spreadsheets/d/id-hq-${CODE_OF[store]}-xxxxxxxxxxxxxxxx/edit` : '');
  });
  return { G, call, alerts, docProps, tool, hq, fillLinks, D, hqOf: (store) => hq[`https://docs.google.com/spreadsheets/d/id-hq-${CODE_OF[store]}-xxxxxxxxxxxxxxxx/edit`] };
}
const STORE_COLS = [['四郎吉', 'B'], ['駄目な隣人', 'C'], ['鰻川田', 'D']];

// 期待値：店舗ごとの単独の集計（計算部分は変えていないので、同じ関数で直接計算した値と比べる）
function expected(G, env, store, s, e) {
  const raw = JSON.parse(fs.readFileSync(FILES[store], 'utf8'));
  const sb = { module: { exports: {} } }; vm.createContext(sb); vm.runInContext(CODE, sb);
  const H = sb.module.exports; const DC = vm.runInContext('Date', sb);
  const sheet = (n) => ({ values: raw[n].values.map((r) => r.map((x) => (x && x.__date ? new DC(x.__date + 'T00:00:00') : x))), formulas: raw[n].formulas });
  const dk = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const { layout } = H.findLayout(store);
  const a = sheet('営業分析表');
  const p = H.parseAnalysis(a.values, a.formulas, layout, dk);
  const pb = {};
  for (const n of layout.purchaseSheets) for (const [k, v] of Object.entries(H.parsePurchaseSheet(sheet(n).values, dk).byDate)) pb[k] = (pb[k] || 0) + v;
  return H.aggregate(p.days, pb, s, e, layout).values;
}
const CELL = { periodBudget: 'C14', periodSales: 'C15', periodAchievement: 'C16', periodPurchaseRate: 'C17', periodLaborRate: 'C18', cumPurchaseRate: 'E17', cumLaborRate: 'E18', lunchSales: 'H18', lunchCust: 'I18', dinnerSales: 'H19', dinnerCust: 'I19' };
const cellVal = (ss, week, a1) => { const [r, c] = a1ToRC(a1); return ss.getSheetByName(week).cell(r, c); };

// ── 1. 週の自動選択（関数単体） ───────────────────
{
  const env = makeEnv('2026-11-16');
  const P = [{ week: '1週目', start: '2026-11-01', end: '2026-11-08' }, { week: '2週目', start: '2026-11-09', end: '2026-11-15' }, { week: '3週目', start: '2026-11-16', end: '2026-11-22' }, { week: '4週目', start: '', end: '' }];
  eq(env.G.pickWeek(P, '2026-11-14').week, '1週目', '11/14（土）は1週目');
  eq(env.G.pickWeek(P, '2026-11-15').week, '2週目', '11/15（日）の営業後は2週目');
  eq(env.G.pickWeek(P, '2026-11-16').week, '2週目', '11/16（月）の朝も2週目');
  eq(env.G.pickWeek(P, '2026-11-22').week, '3週目', '11/22は3週目');
  eq(env.G.pickWeek(P, '2026-10-31'), null, '月の前は選べない');
  eq(env.G.pickWeek(P, '2026-12-05').week, '3週目', '報告期間が空欄の週は選ばない');
}

// ── 2. 3店舗まとめて集計 → 書き込み（11/16 の朝、自動で2週目） ───────
{
  const env = makeEnv('2026-11-16');
  env.fillLinks(['四郎吉', '駄目な隣人', '鰻川田']);
  // 1週目はすでに提出済み（値が入っている）とする。2週目の C17 は数式の欄とする（書き込まないこと）
  for (const store of Object.keys(FILES)) {
    const w2 = env.hqOf(store).getSheetByName('2週目');
    const [r, c] = a1ToRC('C17'); w2.f[r][c] = '=C16/C15';
  }
  env.call('runAggregate');
  const msg = env.alerts.pop();
  ok(/四郎吉：2週目（11-09〜11-15）/.test(msg), `集計のメッセージ：${msg}`);
  ok(/駄目な隣人：2週目/.test(msg) && /鰻川田：2週目/.test(msg), '3店舗とも2週目');
  const res = env.tool.getSheetByName('集計結果').v.map((r) => r.join('|')).join('\n');
  ok(res.includes('■ 四郎吉（2週目）') && res.includes('■ 駄目な隣人（2週目）') && res.includes('■ 鰻川田（2週目）'), '集計結果に3店舗の表');
  ok(res.includes('数式の欄のため書き込まない'), '数式の欄は書き込まない');
  const chk = env.tool.getSheetByName('チェック結果').v;
  ok(String(chk[0][0]).includes('四郎吉') && String(chk[0][0]).includes('鰻川田'), 'チェック結果に店舗ごとの件数');
  ok(chk.slice(3).every((r) => ['四郎吉', '駄目な隣人', '鰻川田'].includes(r[0])), 'チェック結果の各行に店舗名');

  if (process.env.SHOW) {
    console.log(msg);
    env.tool.getSheetByName('集計結果').v.forEach((r) => console.log(r.filter((x) => x !== '').join(' | ')));
    env.tool.getSheetByName('チェック結果').v.forEach((r) => console.log(r.filter((x) => x !== '').join(' | ')));
  }
  env.call('runWrite');
  const done = env.alerts.pop();
  ok(/四郎吉：10か所を書き込みました/.test(done), `書き込みのメッセージ：${done}`);
  for (const store of Object.keys(FILES)) {
    const exp = expected(env.G, env, store, '2026-11-09', '2026-11-15');
    const ss = env.hqOf(store);
    for (const [k, a1] of Object.entries(CELL)) {
      if (a1 === 'C17') { eq(cellVal(ss, '2週目', a1), '', `${store}：数式の欄（C17）は書き込まない`); continue; }
      eq(cellVal(ss, '2週目', a1), exp[k], `${store}：2週目 ${a1}（${k}）`);
    }
    eq(ss.getSheetByName('1週目').writes.length, 0, `${store}：1週目には触れない`);
    eq(cellVal(ss, '2週目', 'C8'), '', `${store}：2週目には1週目だけの欄（C8）を書かない`);
  }
  // 書き込んだ後は計画が消えている（2回押しても二重に書かない）
  env.call('runWrite');
  ok(/先に「① 3店舗まとめて集計する」/.test(env.alerts.pop()), '書き込み後にもう一度押すと止まる');

  // もう一度集計すると「同じ値（変更なし）」になる
  env.call('runAggregate'); env.alerts.pop();
  const statuses = env.tool.getSheetByName('集計結果').v.filter((r) => /^[A-Z]+\d+$/.test(String(r[1]))).map((r) => r[4]);
  ok(statuses.length === 33 && statuses.every((x) => x === '同じ値（変更なし）' || x === '数式の欄のため書き込まない'), '2回目の集計では書き込む欄がない');
  env.call('runWrite');
  ok(/書き込む欄がありません/.test(env.alerts.pop()), '変更がなければ書き込まない');
}

// ── 3. 11/15（日）の営業後でも2週目、11/14（土）なら1週目 ─────
{
  let env = makeEnv('2026-11-15');
  env.fillLinks(['四郎吉', '駄目な隣人', '鰻川田']);
  env.call('runAggregate');
  ok(/四郎吉：2週目/.test(env.alerts.pop()), '11/15は2週目');
  env = makeEnv('2026-11-14');
  env.fillLinks(['四郎吉', '駄目な隣人', '鰻川田']);
  env.call('runAggregate');
  const m = env.alerts.pop();
  ok(/四郎吉：1週目/.test(m), '11/14は1週目');
  const res = env.tool.getSheetByName('集計結果').v.map((r) => r.join('|')).join('\n');
  ok(res.includes('今月予算売上') && res.includes('先月の営業分析表のリンクがないため'), '1週目は1週目だけの欄も対象（先月リンクなしは注意を表示）');
}

// ── 4. 週を手で指定（1週目を書き直したいとき）と、指定後に週を変えたとき ─────
{
  const env = makeEnv('2026-11-16');
  env.fillLinks(['四郎吉', '駄目な隣人', '鰻川田']);
  env.tool.getSheetByName('実行').getRange('B3').setValue('1週目');
  env.call('runAggregate');
  ok(/四郎吉：1週目/.test(env.alerts.pop()), '指定した週を使う');
  const exp = expected(env.G, env, '鰻川田', '2026-11-01', '2026-11-08');
  const res = env.tool.getSheetByName('集計結果').v;
  const row = res.find((r, i) => r[0] === '期間売上' && res.slice(0, i).some((x) => x[0] === '■ 鰻川田（1週目）'));
  eq(row[3], exp.periodSales.toLocaleString('ja-JP'), '川田 1週目の期間売上');
  env.tool.getSheetByName('実行').getRange('B3').setValue('2週目');
  env.call('runWrite');
  ok(/週が変わっています/.test(env.alerts.pop()), '集計後に週を変えたら書き込まない');
}

// ── 5. 1店舗だけ失敗しても、他の店舗は集計できる／リンクが空欄の店舗は飛ばす ─────
{
  const env = makeEnv('2026-11-16');
  env.fillLinks(['四郎吉', '駄目な隣人']);
  env.tool.getSheetByName('設定').getRange('C4').setValue('https://docs.google.com/spreadsheets/d/id-broken-xxxxxxxxxxxxxxxxxxxx/edit');
  env.call('runAggregate');
  const m = env.alerts.pop();
  ok(/四郎吉：2週目/.test(m), '四郎吉は集計できる');
  ok(/✖ 駄目な隣人：集計できませんでした/.test(m), '隣人は失敗を表示');
  ok(/集計しなかった店舗：鰻川田（リンクが空欄）/.test(m), '川田は飛ばす');
  env.call('runWrite');
  const d = env.alerts.pop();
  ok(/四郎吉：\d+か所を書き込みました/.test(d) && !/駄目な隣人/.test(d), '失敗した店舗は書き込まない');
}

// ── 6. 集計した後にリンクを変えたら書き込まない ─────
{
  const env = makeEnv('2026-11-16');
  env.fillLinks(['四郎吉', '駄目な隣人', '鰻川田']);
  env.call('runAggregate'); env.alerts.pop();
  env.tool.getSheetByName('設定').getRange('D6').setValue('https://docs.google.com/spreadsheets/d/id-hq-shiro-xxxxxxxxxxxxxxxx/edit');
  env.call('runWrite');
  ok(/鰻川田のリンクが変わっています/.test(env.alerts.pop()), 'リンク変更を検出');
  eq(env.hqOf('四郎吉').getSheetByName('2週目').writes.length, 0, '何も書き込まない');
}


// ── 7. 原価（仕入れ率）に消耗品を入れない／営業分析表の仕入欄との照合は消耗品込みで行う ─────
{
  const env = makeEnv('2026-11-16');
  env.fillLinks(['四郎吉', '駄目な隣人', '鰻川田']);
  env.call('runAggregate'); env.alerts.pop();
  for (const store of Object.keys(FILES)) {
    const { layout } = env.G.findLayout(store);
    eq(layout.purchaseSheets.includes('消耗品'), false, `${store}：消耗品は原価に入れない`);
    eq(layout.suppliesSheets.includes('消耗品'), true, `${store}：消耗品は照合用`);
    // 自分で FOOD・DRINK だけを足した仕入れ率と、ツールの値が一致すること
    const raw = JSON.parse(fs.readFileSync(FILES[store], 'utf8'));
    const sb = { module: { exports: {} } }; vm.createContext(sb); vm.runInContext(CODE, sb);
    const H = sb.module.exports; const DC = vm.runInContext('Date', sb);
    const sheet = (n) => ({ values: raw[n].values.map((r) => r.map((x) => (x && x.__date ? new DC(x.__date + 'T00:00:00') : x))), formulas: raw[n].formulas });
    const dk = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const a = sheet('営業分析表');
    const days = H.parseAnalysis(a.values, a.formulas, layout, dk).days;
    const sum = (names) => { const o = {}; for (const n of names) for (const [k, v] of Object.entries(H.parsePurchaseSheet(sheet(n).values, dk).byDate)) o[k] = (o[k] || 0) + v; return o; };
    const fd = sum(['FOOD', 'DRINK']); const all = sum(['FOOD', 'DRINK', '消耗品']);
    const g = H.aggregate(days, fd, '2026-11-09', '2026-11-15', layout);
    const res = env.tool.getSheetByName('集計結果').v;
    const start = res.findIndex((r) => r[0] === `■ ${store}（2週目）`);
    const row = res.slice(start).find((r) => r[0] === '期間仕入れ率');
    eq(row[3], `${Math.round(g.values.periodPurchaseRate * 1000) / 10}%`, `${store}：仕入れ率は FOOD・DRINK のみ`);
    // 照合：消耗品込みの合計と比べるので、前と同じ件数しか出ない（消耗品のせいで毎日ずれが出ない）
    // 照合：Z列が「消耗品込み」でも「消耗品抜き」でも合っていればOK。どちらとも合わない日だけ出る
    const sup = {}; for (const [k, v] of Object.entries(all)) sup[k] = v - (fd[k] || 0);
    const both = days.filter((d) => Math.abs((+d.purchaseZ || 0) - (all[d.key] || 0)) >= 1 && Math.abs((+d.purchaseZ || 0) - (fd[d.key] || 0)) >= 1).length;
    const chk = env.tool.getSheetByName('チェック結果').v.filter((r) => r[0] === store && String(r[3]).includes('FOOD・DRINK・消耗品シートの合計')).length;
    eq(chk, both, `${store}：仕入欄の照合（込み・抜きのどちらとも合わない日だけ：${chk}件）`);
    // 12月のように Z列が消耗品抜きになった日は、ずれとして出ない
    const dz = days.map((d) => Object.assign({}, d, { purchaseZ: fd[d.key] || 0 }));
    eq(H.checkDays(dz, fd, layout, { suppliesByDate: sup }).filter((x) => x.msg.includes('仕入が')).length, 0, `${store}：Z列が消耗品抜きでも照合でずれが出ない`);
  }
}

// ── 8. 棚卸の「区分」列：消耗品は月末棚卸（原価）から除く／空欄は食材扱いでチェックに出す ─────
{
  const sb = { module: { exports: {} } }; vm.createContext(sb); vm.runInContext(CODE, sb);
  const H = sb.module.exports;
  const head = ['業者', '商品名', '単価', '単位', '個数', '金額', 'メモ', '区分'];
  const v = [head,
    ['A', '豚ロース', 1000, 'kg', 3, 3000, '', '食材'],
    ['B', 'ダスター', 500, '袋', 2, 1000, '', '消耗品'],
    ['C', 'パン粉', 200, '袋', 5, 1000, '', ''],
    ['', '', '', '', '', 5000, '', '']];
  const f = v.map((r, i) => r.map((x, j) => (i === 4 && j === 5 ? '=SUM(F2:F4)' : (j === 5 && i > 0 ? `=C${i + 1}*E${i + 1}` : ''))));
  const r = H.parseInventory(v, f);
  eq(r.total, 4000, '区分あり：食材＋空欄だけを合計（消耗品を除く）');
  eq(r.supplies, 1000, '区分あり：消耗品の金額');
  eq(r.hasCategory, true, '区分列を見つける');
  eq(r.issues.filter((x) => x.cell === 'H4').length, 1, '区分が空欄の行はチェックに出す');
  const old = H.parseInventory(v.map((row) => row.slice(0, 7)), f.map((row) => row.slice(0, 7)));
  eq(old.total, 5000, '区分列がないときは前と同じく全商品を合計');
  eq(old.hasCategory, false, '区分列なし');
}

// ── 9. 本部の報告書がOneDriveのExcelの店舗（リンク空欄）：入力する値の一覧だけ出して、書き込まない ─────
{
  const env = makeEnv('2026-11-16');
  env.fillLinks(['四郎吉', '駄目な隣人', '鰻川田']);
  env.tool.getSheetByName('設定').getRange('D6').setValue('');
  const run = env.tool.getSheetByName('実行');
  eq(run.getRange('A9:A13').getValues().map((r) => r[0]), ['1週目', '2週目', '3週目', '4週目', '5週目'], '実行シートに週の期間の表');
  // 期間が空欄なら、川田だけ集計できない（他の2店舗は集計できる）
  env.call('runAggregate');
  let msg = env.alerts.pop();
  ok(/✖ 鰻川田/.test(msg) && /四郎吉：2週目/.test(msg), `期間が空欄：${msg}`);
  ok(env.tool.getSheetByName('集計結果').v.some((r) => String(r[6]).includes('「実行」シートの「週の期間」')), '期間が空欄の理由を表示');
  // 週の期間を入れる（本部のExcelの報告期間を写す）
  [['2026-11-01', '2026-11-08'], ['2026-11-09', '2026-11-15'], ['2026-11-16', '2026-11-22'], ['2026-11-23', '2026-11-29'], ['2026-11-30', '2026-11-30']]
    .forEach(([a, b], i) => run.getRange(9 + i, 2, 1, 2).setValues([[env.D(a), env.D(b)]]));
  env.call('runAggregate');
  msg = env.alerts.pop();
  ok(/鰻川田：2週目（11-09〜11-15）OneDriveのExcelに手で入力11か所/.test(msg), `OneDriveの店舗の集計メッセージ：${msg}`);
  ok(/②では書き込みません/.test(msg), 'OneDriveの店舗は②で書き込まないと案内');
  const res = env.tool.getSheetByName('集計結果').v;
  const start = res.findIndex((r) => r[0] === '■ 鰻川田（2週目）');
  eq(res[start + 1].slice(0, 4), ['項目', 'セル', '入力する値', '状態'], '入力用の見出し');
  const exp = expected(env.G, env, '鰻川田', '2026-11-09', '2026-11-15');
  for (const [k, a1] of Object.entries(CELL)) {
    const row = res.slice(start).find((r) => r[1] === a1);
    eq(row[2], env.G.fmtValue ? env.G.fmtValue(exp[k]) : row[2], `鰻川田：${a1} の入力する値`);
    eq(row[3], 'Excelに入力する', `鰻川田：${a1} は入力する`);
  }
  ok(env.docProps[`WEEKLY_REPORT_PLAN:鰻川田`] === undefined, 'OneDriveの店舗は書き込み計画を保存しない');
  env.call('runWrite');
  const done = env.alerts.pop();
  ok(/四郎吉：\d+か所を書き込みました/.test(done) && !/鰻川田/.test(done), `②はGoogleの店舗だけ：${done}`);
  eq(env.hqOf('鰻川田').getSheetByName('2週目').writes.length, 0, '鰻川田の報告書には書き込まない');
  // 3店舗ともOneDriveなら、②は案内を出して止まる
  env.tool.getSheetByName('設定').getRange('B6').setValue('');
  env.tool.getSheetByName('設定').getRange('C6').setValue('');
  env.call('runAggregate'); env.alerts.pop();
  env.call('runWrite');
  ok(/OneDriveのExcelの店舗は/.test(env.alerts.pop()), '全店OneDriveなら②は案内して止まる');
}

console.log(`OK: ${pass}件のテストに合格しました（3店舗まとめ版）`);
