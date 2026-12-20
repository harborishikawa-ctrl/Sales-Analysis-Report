// 開店時チェックのポジション（川田）：人数の増減・名前と担当・抜けチェック・報告文
// 使い方: node tests/kaiten.pos.check.js [送信前の画面の保存先] [送信後の画面の保存先]
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { chromium } = require('playwright');

const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../closing-report/Code.gs'), 'utf8'), sandbox);
const src = (f) => vm.runInContext(f + '.toString()', sandbox);
const POS = { names: ['山本', '大矢', '小西', '藤井'], roles: ['責任者', 'キッチン', 'ホール', 'ドリンク'] };
const payload = { code: 'kawata', shop: '鰻 川田', today: '2026-12-21', sid: '11', sessions: [
  { id: '11', head: '鰻 川田\n開店時チェック（ランチ）｜11:30', deadline: '11:30', items: [{ n: 'テイクアウト表', p: 0, h: '' }], day: '2026-12-21', pos: Object.assign({ n: 2 }, POS) },
  { id: '17', head: '鰻 川田\n開店時チェック（ディナー）｜17:00', deadline: '17:00', items: [{ n: '暖簾・玄関', p: 0, h: '' }], day: '2026-12-21', pos: Object.assign({ n: 3 }, POS) },
] };
const stub = `window.__calls=[]; window.google={script:{run:(function(){let ok=null;const api={
  apiKaitenSubmit:(a)=>{window.__calls.push(a);return {ok:true,text:'✅ OK'};}};
  const r={withSuccessHandler(f){ok=f;return r;},withFailureHandler(){return r;}};
  Object.keys(api).forEach(k=>{r[k]=(...a)=>{const f=ok;setTimeout(()=>f(api[k](...a)),0);};});return r;})()}};`;

(async () => {
  let html = fs.readFileSync(path.join(__dirname, '../closing-report/kaiten.html'), 'utf8');
  html = html.replace('<?!= payload ?>', JSON.stringify(payload)).replace('<?!= checksSrc ?>', src('buildChecks')).replace('<?!= posSrc ?>', src('posErrors')).replace('<script>', `<script>${stub}</script><script>`);
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: process.argv[2] ? 2 : 1 });
  const p = await ctx.newPage();
  await p.route('http://pos.test/', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://pos.test/');
  const ok = (c, m) => { if (!c) throw new Error('NG: ' + m); console.log('OK:', m); };
  const pp = (i) => p.locator('.posbox .pp').nth(i);
  ok((await p.$$('.posbox .pp')).length === 2, 'ランチは最初2人');
  await p.click('#list li:not(.posbox) .cb');
  await p.click('#send');
  ok((await p.textContent('#msg')).includes('名前を選んでください'), '名前がないと送れない');
  ok((await p.evaluate(() => window.__calls.length)) === 0, '送信していない');
  await pp(0).locator('[data-name="山本"]').click();
  ok((await pp(1).locator('[data-name="山本"]').count()) === 0, '選んだ名前は2人目に出ない');
  await pp(1).locator('[data-name="大矢"]').click();
  await pp(0).locator('[data-role="責任者"]').click();
  await pp(0).locator('[data-role="キッチン"]').click();
  await pp(1).locator('[data-role="ホール"]').click();
  await p.click('#send');
  ok((await p.textContent('#msg')).includes('ドリンクの担当がいません'), '担当の抜けを止める');
  await pp(0).locator('[data-role="ドリンク"]').click();
  await pp(1).locator('[data-role="責任者"]').click();
  ok((await pp(0).locator('[data-role="責任者"].on').count()) === 0, '責任者は1人だけ（選び直すと移る）');
  await pp(0).locator('[data-role="責任者"]').click();
  if (process.argv[2]) await p.screenshot({ path: process.argv[2], fullPage: true });
  await p.click('#send');
  await p.waitForSelector('#res.show');
  const call = await p.evaluate(() => window.__calls[0]);
  ok(call.pos.length === 2 && call.pos[0].name === '山本' && call.pos[0].roles.join() === '責任者,キッチン,ドリンク', 'ポジションを送る');
  const pv = await p.textContent('#pv');
  ok(pv.includes('12/21（月）\n\n【ポジション】2人\n山本（責任者）：キッチン・ドリンク\n大矢：ホール\n\n⭕ テイクアウト表'), '報告文の最初にポジション');
  ok(sandbox.module.exports.posErrors(call.pos, POS.roles).length === 0, 'サーバーの確認もOK');
  ok(sandbox.module.exports.posLine(call.pos) === '山本（責任者）：キッチン・ドリンク／大矢：ホール', '記録シートの書き方');
  if (process.argv[3]) await p.screenshot({ path: process.argv[3], fullPage: true });
  // 2回目：前回の名前と担当が残る。17時は3人
  await p.goto('http://pos.test/');
  ok((await pp(0).locator('.chip.on').first().textContent()) === '山本', '前回の名前が残る');
  await p.click('#sw a');
  ok((await p.$$('.posbox .pp')).length === 3, '17時は最初3人');
  await p.click('.pcnt [data-n="-1"]');
  ok((await p.$$('.posbox .pp')).length === 2, '［－］で2人に減らせる');
  ok(!errs.length, 'ページのエラーなし ' + errs.join(' '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
