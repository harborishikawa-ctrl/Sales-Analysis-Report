// 入力画面の確認（ブラウザで動かす）：その他現金入金の確認・送り直しの【訂正】・定時報告の土日祝チェック・閉店チェックと仕込みチェック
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
    apiKaitenPhoto: (a) => { window.__calls.push(['apiKaitenPhoto', a]); return 'ph' + window.__calls.length; },
    apiContext: (s) => ({ code: s === '四郎吉' ? 'shirokichi' : '',
      closeItems: s === '四郎吉' ? [{ n: 'ガス栓（3か所）', p: 3, h: '' }, { n: 'ALSOK警備中', p: 1, h: '' }, { n: '入金写真（あれば）', p: 1, h: '', opt: true }] : [],
      prepItems: s === '四郎吉' ? [{ g: '肉カット', n: '並', q: '2', h: '' }, { g: '', n: '豚汁', q: '2', h: '' }] : [],
      cfg: ${JSON.stringify(cfg)}, budget: 100000, laborBudget: 30000, monthBudget: 3000000, opening: 221290,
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
    .replace('<?!= computeSrc ?>', src('computeReport')).replace('<?!= teijiSrc ?>', src('computeTeiji')).replace('<?!= checksSrc ?>', src('buildChecks'))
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

  // ── 閉店報告の中の閉店チェック・仕込みチェック（四郎吉）
  await p.close();
  p = await b.newPage({ viewport: { width: 390, height: 900 } });
  p.on('pageerror', (e) => errs.push(e.message));
  await p.setContent(html);
  await p.click('button[data-s="四郎吉"]');
  await p.fill('#pin', '0000');
  await p.click('#open');
  await p.waitForSelector('#closeList .ci');
  for (const [sel, v] of [['staff', 'テスト'], ['sales', '107080'], ['pays.現金', '41900'], ['pays.クレジット', '65180'], ['deposit', '70000'], ['cashPlaces.食券機の釣り銭', '35450'], ['cashPlaces.金庫（棒金含む）', '213420']]) await p.fill(`input[data-path="${sel}"]`, v);
  if (await p.isVisible('[data-path="reason"]')) await p.fill('[data-path="reason"]', '不明');
  await p.click('#send');
  await p.waitForTimeout(100);
  ok((await p.textContent('#errs')).includes('閉店チェックで、まだ押していない項目が3件'), '閉店チェックを押していないと送れない');
  ok((await p.textContent('#errs')).includes('仕込みチェックで、まだ押していない項目が2件'), '仕込みチェックを押していないと送れない');
  ok((await p.locator('#closeList .ci.need').count()) === 3, '押していない項目が赤くなる');
  const img = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
  const ci = (i) => p.locator('#closeList .ci').nth(i);
  // 「次を撮る」：1枚目はボタンから撮る → ⭕が付く
  ok((await p.textContent('#cnt')) === '次：1. ガス栓（3か所）（1/3枚目）', '「次を撮る」に次の項目が出る');
  { const fc = p.waitForEvent('filechooser'); await p.click('#cnb'); await (await fc).setFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: img }); await p.waitForTimeout(150); }
  ok((await ci(0).locator('[data-s="o"]').getAttribute('aria-pressed')) === 'true', '「次を撮る」で撮った項目は⭕になる');
  ok((await p.textContent('#cnt')) === '次：1. ガス栓（3か所）（2/3枚目）', '同じ項目の2枚目へ');
  for (let k = 0; k < 2; k++) { const fc = p.waitForEvent('filechooser'); await ci(0).locator('.shot[data-add]').first().click(); await (await fc).setFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: img }); await p.waitForTimeout(150); }
  await ci(1).locator('[data-s="x"]').click();
  ok((await ci(1).locator('.shot').count()) === 0, '✕のときは写真を出さない');
  ok(await p.isHidden('#cnext'), '残りが✕と「あれば」だけなら「次を撮る」は消える');
  await ci(1).locator('input[data-note]').fill('理由のテスト');
  await ci(2).locator('[data-s="o"]').click();
  const pi = (i) => p.locator('#prepList .ci').nth(i);
  await pi(0).locator('[data-s="o"]').click();
  await pi(1).locator('[data-s="t"]').click();
  await pi(1).locator('input[data-note]').fill('残り1');
  await p.waitForTimeout(300);
  const pv = await p.textContent('#preview');
  ok(pv.includes('【閉店チェック】\n⭕ ガス栓（3か所）📷3\n✕ ALSOK警備中\n　→ 理由のテスト'), '見本に閉店チェックが入る');
  ok(pv.includes('【仕込みチェック】\n肉カット\n・並(2)⭕\n\n・豚汁(2)△ 残り1'), '見本に仕込みチェックが入る');
  await p.click('#send');
  for (let t = 0; t < 5 && !(await p.isVisible('#done')); t++) {
    for (const id of ['#bigok', '#otherok', '#ow']) if (await p.isVisible(id)) { await p.click(id); break; }
    await p.waitForTimeout(150);
  }
  await p.waitForSelector('#done:not([hidden])');
  const sent = await p.evaluate(() => window.__calls.filter((c) => c[0] === 'apiSubmit').pop()[1].chk);
  ok(sent.close['ガス栓（3か所）'].ph.length === 3 && sent.close['ALSOK警備中'].s === 'x' && sent.prep['｜豚汁'].r === '残り1', '送る内容にチェックと写真IDが入る');
  ok(await p.isVisible('#sharePh'), '完了画面に「写真をLINEで送る」が出る');
  ok((await p.evaluate(() => window.__calls.filter((c) => c[0] === 'apiKaitenPhoto').map((c) => c[1].sid + c[1].date))).every((x) => x === '閉店2026-12-03'), '写真は閉店の分として、その日の日付で保存');

  ok(errs.length === 0, 'ページのエラーなし ' + errs.join(' / '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
