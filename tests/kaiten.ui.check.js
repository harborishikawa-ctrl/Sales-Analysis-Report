// 開店時チェックのページの確認（ブラウザで動かす）：仕込みチェックの切り替え・⭕／△／✕・送信
// 使い方: node tests/kaiten.ui.check.js [送信前の画面の保存先] [送信後の画面の保存先]
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { chromium } = require('playwright');

const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../closing-report/Code.gs'), 'utf8'), sandbox);
const checksSrc = vm.runInContext('buildChecks.toString()', sandbox);
const posSrc = vm.runInContext('posErrors.toString()', sandbox);
const PREP = [
  { g: '毎日の仕込み・補充', n: '米の浸水', q: '', h: '翌日が月～木は5パック、金・土・日・祝は6パック' },
  { g: '毎日の仕込み・補充', n: 'かえし醤油の補充', q: '', h: '' },
  { g: '在庫チェック（⭕明日の分ある　△少ない　✕ない）', n: '青ネギ', q: '', h: '' },
  { g: '仕込み準備・解凍（必要な準備をしたら⭕、不要でも⭕）', n: 'BBチャーシュー', q: '', h: '7本以下→豚バラを冷凍庫から冷蔵庫へ' },
];
const payload = { code: 'rinjin', shop: '駄目な隣人', today: '2026-12-17', sid: '仕込み', sessions: [
  { id: '11', head: '定時報告・売上／人件費管理（駄目な隣人）\n開店時チェック（ランチ）｜11:00', deadline: '11:00', items: [{ n: '券売機', p: 1, h: '' }], day: '2026-12-17' },
  { id: '17', head: '定時報告・売上／人件費管理（駄目な隣人）\n開店時チェック（ディナー）｜17:00', deadline: '17:00', items: [{ n: 'トイレ', p: 1, h: '' }], day: '2026-12-17' },
  { id: '仕込み', head: '駄目な隣人\n仕込みチェック', deadline: '', prep: true, items: PREP, day: '2026-12-17' },
  { id: '閉店', head: '駄目な隣人閉店\n締めの写真チェック', deadline: '', close: true, items: [{ n: 'ガスの元栓（4か所）', p: 4, h: '①ガスローレンジ2台 ②茹で麺機 ③ガス台 ④給湯器' }, { n: '食洗機', p: 1, h: '' }], day: '2026-12-17' },
] };
const stub = `window.__calls=[]; window.google={script:{run:(function(){let ok=null;const api={
  apiPrepSubmit:(a)=>{window.__calls.push(a);return {ok:false,text:'⚠️ 仕込みチェック　確認1件\\n\\n・青ネギ\\n　→ △ 残り半分'};}};
  const r={withSuccessHandler(f){ok=f;return r;},withFailureHandler(){return r;}};
  Object.keys(api).forEach(k=>{r[k]=(...a)=>{const f=ok;setTimeout(()=>f(api[k](...a)),0);};});return r;})()}};`;

(async () => {
  let html = fs.readFileSync(path.join(__dirname, '../closing-report/kaiten.html'), 'utf8');
  html = html.replace('<?!= payload ?>', JSON.stringify(payload)).replace('<?!= checksSrc ?>', checksSrc).replace('<?!= posSrc ?>', posSrc).replace('<script>', `<script>${stub}</script><script>`);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 900 }, deviceScaleFactor: process.argv[2] ? 2 : 1 });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.setContent(html);
  const ok = (c, m) => { if (!c) throw new Error('NG: ' + m); console.log('OK:', m); };
  ok((await p.textContent('#ttl')) === '仕込みチェック', '夜は最初から仕込みチェック');
  ok((await p.$$('#sw a')).length === 3, 'ランチ・ディナー・締めの写真チェックへの切り替えが出る');
  ok((await p.textContent('#sw')).includes('締めの写真チェックはこちら'), '締めの写真チェックのリンク');
  ok(!(await p.isVisible('#pgw')), '写真の枚数は出さない');
  await p.click('#send');
  ok((await p.textContent('#msg')).includes('名前を入れてください'), '名前がないと送れない');
  ok((await p.evaluate(() => window.__calls.length)) === 0, '送信していない');
  await p.fill('#staff', 'テスト');
  const tri = (i, k) => p.locator('#list li[data-i]').nth(i).locator('.tri button').nth(k).click();
  await tri(0, 0); await tri(1, 0); await tri(2, 1); await tri(3, 0);
  await p.click('#send');
  ok((await p.textContent('#msg')).includes('残っていること・理由'), '△は理由がないと送れない');
  await p.locator('#list li[data-i="2"] input[data-note]').fill('残り半分');
  if (process.argv[2]) await p.screenshot({ path: process.argv[2], fullPage: true });
  await p.click('#send');
  await p.waitForSelector('#res.show');
  const call = await p.evaluate(() => window.__calls[0]);
  ok(call.staff === 'テスト' && call.prep['在庫チェック（⭕明日の分ある　△少ない　✕ない）｜青ネギ'].r === '残り半分', '名前と△の理由を送る');
  const pv = await p.textContent('#pv');
  ok(pv.includes('駄目な隣人\n仕込みチェック\n12/17（木）　担当：テスト') && pv.includes('・青ネギ△ 残り半分'), 'LINEの文');
  ok(!(await p.isVisible('#s2')), '写真のボタンは出ない');
  if (process.argv[3]) await p.screenshot({ path: process.argv[3], fullPage: true });
  {
    p.once('dialog', (d) => d.accept());
    await p.click('#sw a:has-text("締めの写真チェック")');
    ok((await p.textContent('#ttl')) === '締めの写真チェック', '締めの写真チェックに切り替えられる');
    ok((await p.textContent('#pc')) === '5' && !(await p.isVisible('#dlw')), '写真5枚・締切なし');
    ok((await p.textContent('#msg')) === '' && (await p.isVisible('#send')), '切り替えたら前の回のメッセージを消して、送信ボタンを出す');
    if (process.argv[4]) await p.screenshot({ path: process.argv[4], fullPage: true });
    await p.click('#sw a:has-text("仕込みチェック")');
  }
  page2: {
    p.once('dialog', (d) => d.accept());
    await p.click('#sw a >> nth=0');
    ok((await p.textContent('#ttl')).includes('開店時チェック'), 'ランチの開店時チェックに切り替えられる');
    ok(await p.isVisible('#pgw'), '開店時チェックでは写真の枚数を出す');
  }
  ok(errs.length === 0, 'ページのエラーなし ' + errs.join(' '));
  await b.close();
})();
