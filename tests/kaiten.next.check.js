// 開店時チェックの「次を撮る」ボタンの確認（ブラウザで動かす）
// 使い方: node tests/kaiten.next.check.js [画面の保存先]
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { chromium } = require('playwright');

const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../closing-report/Code.gs'), 'utf8'), sandbox);
const checksSrc = vm.runInContext('buildChecks.toString()', sandbox);
const posSrc = vm.runInContext('posErrors.toString()', sandbox);
const payload = { code: 'rinjin', shop: '駄目な隣人', today: '2026-12-17', sid: '11', sessions: [
  { id: '11', head: '定時報告・売上／人件費管理（駄目な隣人）\n開店時チェック（ランチ）｜11:00', deadline: '11:00', day: '2026-12-17', items: [
    { n: '券売機', p: 1, h: 'お釣りと札の補充' }, { n: 'メニュー表', p: 0, h: '' }, { n: 'ホール床', p: 2, h: '入口からレジまで' }, { n: '看板', p: 1, h: '', opt: true }, { n: 'トイレ', p: 1, h: '' }] },
] };
const stub = `window.google={script:{run:(function(){let ok=null;const api={apiKaitenPhoto:(a)=>'id'+a.i+'_'+a.k};
  const r={withSuccessHandler(f){ok=f;return r;},withFailureHandler(){return r;}};
  Object.keys(api).forEach(k=>{r[k]=(...a)=>{const f=ok;setTimeout(()=>f(api[k](...a)),0);};});return r;})()}};`;
// 1x1 の JPEG
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=', 'base64');

(async () => {
  let html = fs.readFileSync(path.join(__dirname, '../closing-report/kaiten.html'), 'utf8');
  html = html.replace('<?!= payload ?>', JSON.stringify(payload)).replace('<?!= checksSrc ?>', checksSrc).replace('<?!= posSrc ?>', posSrc).replace('<script>', `<script>${stub}</script><script>`);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.setContent(html);
  const ok = (c, m) => { if (!c) throw new Error('NG: ' + m); console.log('OK:', m); };
  const shoot = async () => {
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#nxb')]);
    await fc.setFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: JPG });
    await p.waitForTimeout(300);
  };
  ok(await p.isVisible('#nx'), '「次を撮る」が出る');
  ok((await p.textContent('#nxt')) === '次：1. 券売機（1/1枚目）', '最初は1番');
  ok((await p.textContent('#nxh')) === '撮るもの：お釣りと札の補充', '撮るものも出る');
  await shoot();
  ok(await p.evaluate(() => st[0].on && st[0].ph.length === 1), '撮った項目にチェックと写真が入る');
  ok((await p.textContent('#nxt')) === '次：3. ホール床（1/2枚目）', '写真がない項目と1枚撮れた項目は飛ばして次へ');
  ok((await p.textContent('#nxh')) === '撮るもの：入口からレジまで', '次の撮るもの');
  await shoot();
  ok((await p.textContent('#nxt')) === '次：3. ホール床（2/2枚目）', '2枚の項目は2枚目へ');
  await p.click('#nxs');
  ok((await p.textContent('#nxt')) === '次：5. トイレ（1/1枚目）', '飛ばすと次へ（「あれば」の項目は出さない）');
  if (process.argv[2]) await p.screenshot({ path: process.argv[2] });
  await shoot();
  ok(!(await p.isVisible('#nx')), '全部撮ったらボタンは消える');
  ok(await p.evaluate(() => st[4].on && st[4].ph[0].id === 'id4_0'), '写真は送信される');
  ok(!errs.length, 'ページのエラーなし ' + errs.join(' '));
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
