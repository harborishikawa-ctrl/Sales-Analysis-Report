// 入力画面の確認（ブラウザで動かす）：その他現金入金の確認・送り直しの【訂正】・定時報告の土日祝チェック
// 使い方: node tests/ui.check.js   （Playwright が入っている環境で）
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { chromium } = require('playwright');

const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
const code = fs.readFileSync(path.join(__dirname, '../closing-report/Code.gs'), 'utf8');
vm.runInContext(code, sandbox);
const G = sandbox.module.exports;
const src = (name) => vm.runInContext(`${name}.toString()`, sandbox);

const cfg = {
  store: '駄目な隣人', displayName: '駄目な隣人', salesBasis: '税込', places: ['金庫（棒金含む）', '食券機の釣り銭'],
  pays: ['現金', 'クレジット', '電子マネー', 'Uber Eats', 'Rocket Now'], outside: ['Uber Eats', 'Rocket Now'], checks: ['営業分析表'],
  items: ['ぼっかけまぜそば'], weather: 'なし', refund: true, itemUnit: '個', cashDetail: false, counts: [], itemGroups: [],
  inPosDelivery: [], depositLabel: '今日の銀行入金', lunchTime: '', dinnerTime: '', salesLabel: '', cashNote: '', openingNote: '',
  teijiBasis: '税込', teijiSalesLabel: 'SalesViewの「税込対象売上」', teijiCounts: [], wage: 1357, decideFrom: 15, pushLine: 90, resvHours: [],
  shareWeekday: G.parseShares('13:20.0,15:42.7,17:52.1,19:65.2,21:84.4'), shareHoliday: G.parseShares('13:17.6,15:46.8,17:59.8,19:71.6,21:87.8'),
};
const stub = `
window.__calls = [];
window.google = { script: { run: (function () {
  let ok = null;
  const api = {
    apiInit: () => ({ stores: ['四郎吉', '駄目な隣人', '鰻川田'], today: '2026-12-03' }),
    apiContext: () => ({ cfg: ${JSON.stringify(cfg)}, budget: 100000, laborBudget: 30000, monthBudget: 3000000, opening: 221290,
      prevDate: '2026-12-02', cumBefore: 0, missing: [], existing: true, existingInput: null, editedInSheet: false }),
    apiTeijiContext: () => ({ cfg: ${JSON.stringify(cfg)}, budget: 100000, laborBudget: 30000, sent: [] }),
    apiSubmit: (s, p, input, ow) => { window.__calls.push(['apiSubmit', input, ow]); return { ok: true, lineText: (ow ? '【訂正】' : '') + 'テスト', corrected: !!ow, warnings: [] }; },
    apiTeijiSubmit: (s, p, input) => { window.__calls.push(['apiTeijiSubmit', input]); return { ok: true, lineText: 'テスト' }; },
  };
  const runner = { withSuccessHandler(f) { ok = f; return runner; }, withFailureHandler() { return runner; } };
  Object.keys(api).forEach((k) => { runner[k] = (...a) => { const f = ok; setTimeout(() => f(api[k](...a)), 0); }; });
  return runner;
})() } };
`;

(async () => {
  let html = fs.readFileSync(path.join(__dirname, '../closing-report/index.html'), 'utf8');
  html = html.replace('<?!= denomsSrc ?>', JSON.stringify(G.DENOMS)).replace('<?!= placeSrc ?>', src('placeAmounts'))
    .replace('<?!= computeSrc ?>', src('computeReport')).replace('<?!= teijiSrc ?>', src('computeTeiji'))
    .replace('<script>', `<script>${stub}</script><script>`);
  const b = await chromium.launch();
  let p = await b.newPage({ viewport: { width: 390, height: 900 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.setContent(html);
  const ok = (c, m) => { if (!c) { throw new Error('NG: ' + m); } console.log('OK:', m); };

  // ── 閉店報告：その他現金入金 → 確認 → 上書き（【訂正】の説明）→ 完了画面の「訂正版です」
  await p.click('button[data-s="駄目な隣人"]');
  await p.fill('#pin', '0000');
  await p.click('#open');
  await p.waitForSelector('#formArea:not([hidden])');
  const fill = async (sel, v) => { await p.fill(sel, String(v)); };
  await fill('input[data-path="staff"]', 'テスト');
  await fill('input[data-path="sales"]', '107080');
  await fill('input[data-path="pays.現金"]', '41900');
  await fill('input[data-path="pays.クレジット"]', '65180');
  await fill('input[data-path="deposit"]', '70000');
  await fill('input[data-path="otherIn"]', '27500');
  await fill('input[data-path="cashPlaces.食券機の釣り銭"]', '35450');
  await fill('input[data-path="cashPlaces.金庫（棒金含む）"]', '185920');
  await fill('[data-path="reason"]', '不明');
  await p.click('#send');
  await p.waitForSelector('#otherok');
  ok((await p.textContent('#errs')).includes('棒金をくずして釣銭に補充した分は'), 'その他現金入金に入れると、送信前に確認が出る');
  ok((await p.evaluate(() => window.__calls.length)) === 0, '確認の前は送信しない');
  await p.click('#otherok');
  await p.waitForSelector('#ow');
  ok((await p.textContent('#errs')).includes('【訂正】が付きます'), '送り直すときに【訂正】が付くと説明する');
  await p.click('#ow');
  await p.waitForSelector('#done:not([hidden])');
  ok((await p.textContent('#out')).startsWith('【訂正】'), '送り直した文章の先頭が【訂正】');
  ok((await p.textContent('#doneWarn')).includes('訂正版です'), '完了画面に「グループにも流す」の表示');
  await p.screenshot({ path: process.env.SHOT_DIR ? path.join(process.env.SHOT_DIR, 'ui_done.png') : '/dev/null' }).catch(() => {});

  // ── 定時報告：平日（12/3 木）に土日祝チェック → 注意 → 送信前に確認
  await p.close();
  p = await b.newPage({ viewport: { width: 390, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.setContent(html);
  await p.click('button[data-s="駄目な隣人"]');
  await p.fill('#pin', '0000');
  await p.click('#openT');
  await p.waitForSelector('#teijiArea:not([hidden])');
  ok((await p.textContent('#tHolHint')).trim() === '', '平日・チェックなしなら注意は出ない');
  await p.check('#tHoliday');
  ok((await p.textContent('#tHolHint')).includes('平日（木曜日）'), 'チェックを入れると、その場で注意が出る');
  await p.fill('input[data-tpath="staff"]', 'テスト');
  await p.fill('input[data-tpath="sales"]', '20000');
  await p.fill('input[data-tpath="labor"]', '8000');
  await p.click('#tsend');
  await p.waitForSelector('#holok');
  ok((await p.evaluate(() => window.__calls.length)) === 0, '確認の前は送信しない');
  await p.click('#holok');
  await p.waitForSelector('#done:not([hidden])');
  ok((await p.evaluate(() => window.__calls[0][1].holiday)) === true, '祝日と確認したら、そのまま送信する');

  ok(errs.length === 0, 'ページのエラーなし ' + errs.join(' / '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
