// 翌月の営業分析表づくり（Apps Script の部分）を、模擬のスプレッドシートで通しで確かめるテスト
// 使い方: TZ=Asia/Tokyo node tests/nextmonth.gas.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0;
const ok = (v, label) => { assert.ok(v, label); pass++; };
const eq = (a, e, label) => { assert.strictEqual(JSON.stringify(a), JSON.stringify(e), label); pass++; };

let alerts = [], promptAnswer = '', today = new Date(2026, 11, 26, 10);
const RealDate = Date;
class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(today.getTime()); } static now() { return today.getTime(); } }
// 模擬のシートの日付は、ツールの中と同じ Date（FakeDate）で作る

function colIndex(letter) { let n = 0; for (const ch of letter) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }
function a1(a) { const m = /^([A-Z]+)(\d+)$/.exec(a); return [Number(m[2]) - 1, colIndex(m[1])]; }

class Sheet {
  constructor(name, v, f) { this.name = name; this.v = v || []; this.f = f || []; }
  ensure(r, c) { while (this.v.length <= r) this.v.push([]); while (this.f.length <= r) this.f.push([]); }
  width() { return Math.max(0, ...this.v.map((r) => r.length), ...this.f.map((r) => r.length)); }
  getDataRange() { const h = Math.max(this.v.length, this.f.length), w = this.width(); return this.getRange(1, 1, h, w); }
  getLastRow() { return this.v.length; }
  appendRow(row) { this.getRange(this.v.length + 1, 1, 1, row.length).setValues([row]); }
  getRange(r, c, nr, nc) {
    if (typeof r === 'string') {
      const [p1, p2] = r.split(':'); const [rr, cc] = a1(p1); const [r2, c2] = p2 ? a1(p2) : [rr, cc];
      return this.getRange(rr + 1, cc + 1, r2 - rr + 1, c2 - cc + 1);
    }
    const sh = this; nr = nr || 1; nc = nc || 1;
    const cell = (i, j) => [r - 1 + i, c - 1 + j];
    const rg = {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const [y, x] = cell(i, j); const v = (sh.v[y] || [])[x]; return v === undefined ? '' : v; })),
      getFormulas: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const [y, x] = cell(i, j); return (sh.f[y] || [])[x] || ''; })),
      setValues: (data) => {
        assert.strictEqual(data.length, nr, `${sh.name}：setValues の行数`); 
        data.forEach((row, i) => { assert.strictEqual(row.length, nc, `${sh.name}：setValues の列数`); row.forEach((v, j) => {
          const [y, x] = cell(i, j); sh.ensure(y, x);
          if (typeof v === 'string' && v.startsWith('=')) { sh.f[y][x] = v; sh.v[y][x] = '(式)'; }
          else if (typeof v === 'string' && v.startsWith("'")) { sh.f[y][x] = ''; sh.v[y][x] = v.slice(1); }
          // A列（日付の書式）にシリアル値を入れると、読むときは日付になる（本物のスプレッドシートと同じ）
          else if (x === 0 && typeof v === 'number' && v > 40000) { sh.f[y][x] = ''; const u = new FakeDate(Date.UTC(1899, 11, 30) + v * 86400000); sh.v[y][x] = new FakeDate(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate()); }
          else { sh.f[y][x] = ''; sh.v[y][x] = v; }
        }); });
        return rg;
      },
      getValue: () => { const v = (sh.v[r - 1] || [])[c - 1]; return v === undefined ? '' : v; },
      getFormula: () => (sh.f[r - 1] || [])[c - 1] || '',
      setValue: (v) => { sh.ensure(r - 1, c - 1); sh.v[r - 1][c - 1] = v; sh.f[r - 1][c - 1] = ''; return rg; },
      setFormula: (f) => { sh.ensure(r - 1, c - 1); sh.f[r - 1][c - 1] = f; sh.v[r - 1][c - 1] = '(式)'; return rg; },
      clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) { const [y, x] = cell(i, j); sh.ensure(y, x); sh.v[y][x] = ''; sh.f[y][x] = ''; } return rg; },
      setFontWeight: () => rg, setBackground: () => rg,
    };
    return rg;
  }
  setColumnWidth() {}
}
class Book {
  constructor(id, name, sheets) { this.id = id; this.name = name; this.sheets = sheets; }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }
  getUrl() { return `https://docs.google.com/spreadsheets/d/${this.id}/edit`; }
  getId() { return this.id; }
}
const clone = (x) => (x instanceof Date ? new FakeDate(x.getTime()) : Array.isArray(x) ? x.map(clone) : x);
const books = {};
let seq = 0;
const newId = () => `ID${String(++seq).padStart(30, '0')}`;
function addBook(name, sheets) { const id = newId(); books[id] = new Book(id, name, sheets); return books[id]; }

// ── 12月の四郎吉の営業分析表（模擬）
function shiroDecember() {
  const v = [], f = [];
  for (let r = 0; r < 40; r++) { v.push(new Array(44).fill('')); f.push(new Array(44).fill('')); }
  const head = { J4: 'ランチ', K4: 'ディナー', O4: 'ランチ日計', P4: 'ディナー日計', AD4: '現金売上', AE4: 'レジ現金', AF4: '入金', Z2: '前月棚卸', AD2: '前月売上' };
  Object.entries(head).forEach(([k, t]) => { const [y, x] = a1(k); v[y][x] = t; });
  v[1][colIndex('AA')] = 241429; v[1][colIndex('AE')] = 3610133;
  for (let i = 0; i < 31; i++) {
    const r = 4 + i, d = new FakeDate(2026, 11, i + 1), w = d.getDay();
    v[r][0] = d; v[r][1] = '日月火水木金土'[w];
    v[r][colIndex('F')] = w === 5 ? 150000 : (w === 0 || w === 6) ? 200000 : 100000;
    v[r][colIndex('J')] = 40000; v[r][colIndex('K')] = 50000; v[r][colIndex('L')] = 90000;
    f[r][colIndex('L')] = `=J${r + 1}+K${r + 1}`;
    v[r][colIndex('O')] = 20; v[r][colIndex('P')] = 25; v[r][colIndex('V')] = 30000;
    v[r][colIndex('AD')] = 40000; v[r][colIndex('AE')] = 150000 + i; v[r][colIndex('AK')] = 5170;
    f[r][colIndex('AG')] = i ? `=AE${r + 1}-(AE${r}+AD${r + 1})+AF${r + 1}` : `=AE5-(143111 +AD5)+AF5`;
    v[r][colIndex('AG')] = 0;
  }
  v[35][0] = '合計';
  const food = []; const ff = [];
  for (let r = 0; r < 40; r++) { food.push(new Array(10).fill('')); ff.push(new Array(10).fill('')); }
  food[5] = ['取引先', '', '丸食', '', '', '', '', '', '', ''];
  for (let i = 0; i < 31; i++) { food[6 + i][0] = new FakeDate(2026, 11, i + 1); food[6 + i][1] = '火'; food[6 + i][2] = 3000; ff[6 + i][9] = `=SUM(C${7 + i}:H${7 + i})`; }
  const inv = [['業者', '商品名', '単価', '単位', '個数', '金額', '', '区分'], ['A', 'キャベツ', 180, '個', '', 0, '', '食材'], ['', 'おしぼり', 10, '袋', '', 0, '', '消耗品'], ['', '合計', '', '', '', 0, '', '']];
  const invF = inv.map(() => new Array(8).fill(''));
  invF[1][5] = '=C2*E2'; invF[2][5] = '=C3*E3'; invF[3][5] = '=SUM(F2:F3)';
  return addBook('（四郎吉）営業分析表2026年12月', [
    new Sheet('営業分析表', v, f), new Sheet('FOOD', food, ff), new Sheet('DRINK', clone(food), clone(ff)), new Sheet('棚卸', inv, invF),
  ]);
}

const dec = shiroDecember();
const tool = addBook('週次ツール', [
  new Sheet('設定', [['設定'], [], ['店舗名', '四郎吉', '駄目な隣人', '鰻川田'], ['', dec.getUrl(), '', ''], ['', '', '', ''], ['', 'https://docs.google.com/spreadsheets/d/HQSHIRO1234567890123456789/edit', '', '']]),
  new Sheet('実行', [['実行'], [], ['書き込む週', '自動']]),
]);
const closing = addBook('閉店報告', []);

const sandbox = {
  module: { exports: {} }, console, Date: FakeDate,
  Session: { getScriptTimeZone: () => 'Asia/Tokyo' },
  Utilities: { formatDate: (d, tz, fmt) => { const p = (n) => String(n).padStart(2, '0'); return fmt.replace('yyyy', d.getFullYear()).replace('MM', p(d.getMonth() + 1)).replace('dd', p(d.getDate())); } },
  MimeType: { GOOGLE_SHEETS: 'sheets' },
  SpreadsheetApp: {
    getActiveSpreadsheet: () => tool,
    openById: (id) => books[id],
    openByUrl: (url) => books[/\/d\/([A-Za-z0-9_-]+)/.exec(url)[1]],
    flush() {},
    getUi: () => ({ alert: (m) => alerts.push(m), prompt: () => ({ getSelectedButton: () => 'OK', getResponseText: () => promptAnswer }), ButtonSet: {}, Button: { OK: 'OK' } }),
    newDataValidation: () => ({ requireValueInList() { return this; }, requireDate() { return this; }, build() { return {}; } }),
  },
  DriveApp: {
    getFileById: (id) => {
      const b = books[id];
      return {
        getMimeType: () => 'sheets', getName: () => b.name, getId: () => id,
        getParents: () => ({ hasNext: () => false }),
        makeCopy: (name) => { const c = addBook(name, b.sheets.map((s) => new Sheet(s.name, clone(s.v), clone(s.f)))); return { getId: () => c.id }; },
        setTrashed() {},
      };
    },
  },
  PropertiesService: { getDocumentProperties: () => ({ setProperty() {}, deleteProperty() {}, getProperty() { return null; } }) },
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), sandbox);
const G = sandbox;

// ── 初期設定：「設定」の今月・本部のリンクを「月別リンク」に写す
vm.runInContext('setupMonthLinks(SpreadsheetApp.getActiveSpreadsheet(), SpreadsheetApp.getActiveSpreadsheet().getSheetByName("設定"))', sandbox);
const ml = tool.getSheetByName('月別リンク');
eq(ml.v[1].slice(0, 4), ['2026/12', '四郎吉', dec.getUrl(), 'https://docs.google.com/spreadsheets/d/HQSHIRO1234567890123456789/edit'], '月別リンク：12月の四郎吉（ファイル名から月を読む）');
tool.getSheetByName('設定').getRange('B13').setValue(closing.getUrl());

// ── 12/26に作る（12月がまだ終わっていないので、前月の数字は入れない）
promptAnswer = '';
vm.runInContext('runCreateNextMonth()', sandbox);
const msg = alerts.pop();
ok(/「（四郎吉）営業分析表2027年1月」を作りました/.test(msg), `作った：${msg}`);
ok(/まだ：前月売上・前月棚卸・月初の現金：先月（〜12\/31）がまだ終わっていない/.test(msg), '12月がまだ終わっていないので入れない');
ok(/駄目な隣人：2026\/12のリンクがない/.test(msg), 'リンクがない店舗は作らない');
const janRow = ml.v[2];
eq([janRow[0], janRow[1], janRow[3]], ['2027/01', '四郎吉', ''], '月別リンクに1月を追加（本部は空欄）');
const jan = books[/\/d\/([A-Za-z0-9_-]+)/.exec(janRow[2])[1]];
ok(jan && jan.name === '（四郎吉）営業分析表2027年1月', '1月のファイル名');
const a = jan.getSheetByName('営業分析表');
ok(a.v[4][0].getFullYear() === 2027 && a.v[4][0].getMonth() === 0 && a.v[4][0].getDate() === 1, '1日は1/1');
ok(a.v[34][0].getDate() === 31, '31行目は1/31');
eq(a.v[4][1], '金', '1/1は金曜');
eq(a.v[4][colIndex('F')], 150000, '金曜の予算');
eq([a.v[4][colIndex('J')], a.v[4][colIndex('O')], a.v[4][colIndex('V')], a.v[4][colIndex('AE')]], ['', '', '', ''], '入力欄を空にした');
eq(a.f[4][colIndex('L')], '=J5+K5', '数式はそのまま');
eq(a.v[4][colIndex('AK')], 5170, '固定の数字（賃料）は残す');
eq([a.v[1][colIndex('AA')], a.v[1][colIndex('AE')]], ['', ''], '前月棚卸・前月売上は空（12月の値を残さない）');
eq(a.f[4][colIndex('AG')], '=AE5-(143111 +AD5)+AF5', '月初の現金の式はまだ直さない');
eq(jan.getSheetByName('FOOD').v[6][2], '', 'FOODの金額を空にした');
eq(jan.getSheetByName('FOOD').v[6][1], '金', 'FOODの曜日');
eq(jan.getSheetByName('FOOD').f[6][9], '=SUM(C7:H7)', 'FOODの数式はそのまま');
eq(dec.getSheetByName('営業分析表').v[4][colIndex('J')], 40000, '12月のファイルは変えていない');
eq(closing.getSheetByName('月別リンク').v[1].slice(0, 2), ['2027/01', '四郎吉'], '閉店報告の月別リンクにも追加');

// もう一度押しても、同じ月は作らない
promptAnswer = '2027/1';
vm.runInContext('runCreateNextMonth()', sandbox);
ok(/四郎吉：2027\/01のリンクがもう「月別リンク」にある/.test(alerts.pop()), '同じ月は作らない（2027/1と入力）');

// ── 1/1に「前月の締めの数字を入れる」（棚卸がまだ）
today = new FakeDate(2027, 0, 1, 10);
promptAnswer = '';
vm.runInContext('runFillPrevMonth()', sandbox);
let m2 = alerts.pop();
ok(/入れた：前月売上 2,790,000円（AE2）/.test(m2), `前月売上：${m2}`);
ok(/まだ：前月棚卸：先月の棚卸の個数がまだ入っていない/.test(m2), '棚卸がまだ');
ok(/入れた：月初の現金差異の式（AG5）の前月末レジ現金を150,030円（12\/31）に/.test(m2), '月初の現金');
eq(a.v[1][colIndex('AE')], 2790000, '前月売上を入れた');
eq(a.f[4][colIndex('AG')], '=AE5-(150030 +AD5)+AF5', '月初の現金差異の式を直した');

// 棚卸を入れて、もう一度
dec.getSheetByName('棚卸').v[1][4] = 10; dec.getSheetByName('棚卸').v[1][5] = 1800;
dec.getSheetByName('棚卸').v[2][4] = 5; dec.getSheetByName('棚卸').v[2][5] = 50;
vm.runInContext('runFillPrevMonth()', sandbox);
m2 = alerts.pop();
ok(/入れた：前月棚卸 1,800円（AA2・食材のみ。消耗品50円は除く）/.test(m2), `前月棚卸：${m2}`);
eq(a.v[1][colIndex('AA')], 1800, '前月棚卸を入れた（食材のみ）');

// ── 週次ツールの設定：対象の月
const r = tool.getSheetByName('実行');
r.getRange('B4').setValue('自動');
today = new FakeDate(2027, 0, 4, 10);
let cfg = vm.runInContext('readSettings()', sandbox);
eq([cfg.targetYm, cfg.stores.length, cfg.stores[0].hqUrl, cfg.stores[0].prevAnalysisUrl], ['2027-01', 1, '', dec.getUrl()], '1/4：自動で1月（本部はOneDrive、先月は12月）');
ok(cfg.skipped.some((x) => /駄目な隣人（2027\/01のリンク/.test(x)), 'リンクがない店舗は飛ばす');
r.getRange('B4').setValue(new FakeDate(2026, 11, 1));
cfg = vm.runInContext('readSettings()', sandbox);
eq([cfg.targetYm, cfg.stores[0].analysisUrl, cfg.monthAuto], ['2026-12', dec.getUrl(), false], '対象の月を12月にすると12月のリンク');

console.log(`翌月の営業分析表（Apps Script）のテスト：${pass}件 すべてOK`);
