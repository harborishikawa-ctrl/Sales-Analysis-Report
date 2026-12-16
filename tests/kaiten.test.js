// 開店報告Bot：報告文の読み取りと、Botの返信の形を確かめるテスト（データファイル不要）
// 使い方: node tests/kaiten.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const sandbox = { module: { exports: {} }, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../closing-report/Code.gs'), 'utf8'), sandbox);
const G = sandbox.module.exports;
let pass = 0;
const eq = (a, e, label) => { assert.strictEqual(JSON.stringify(a), JSON.stringify(e), label); pass++; };
const has = (text, s, label) => { assert.ok(text.indexOf(s) >= 0, `${label}：「${s}」がありません\n${text}`); pass++; };
const hasNot = (text, s, label) => { assert.ok(text.indexOf(s) < 0, `${label}：「${s}」が入っています\n${text}`); pass++; };

// シートを読む部分は、テスト用の値に差し替える
const ITEMS = [{ n: 'HACCP記録', p: 1, h: '' }, { n: 'お米・味噌汁・フライヤー温度', p: 3, h: '' }, { n: 'エアコン稼働', p: 1, h: '' }];
sandbox.kaitenItems = () => ITEMS;
sandbox.ktGoal = () => ({ sales: 200000, labor: 50000, hours: 33.3 });
sandbox.ktClosed = () => false;
sandbox.ktReports = () => '定時報告 4／4回 ✅\n閉店報告 ✅';
sandbox.ktOrder = () => '発注 ✅\n　在庫入力 16品／注文 3業者';
const S11 = { id: '11', deadline: '11:00' }, S17 = { id: '17', deadline: '17:00' };

// ── 新しい報告文（画面が作る形）
const newText = [
  '定時報告・売上／人件費管理（とんかつ四郎吉）', '④ 開店時チェック｜17:00', '12/12（土）',
  '⭕ HACCP記録📷1', '⭕ お米・味噌汁・フライヤー温度📷3', '✕ エアコン稼働📷1', '　→ 修理を依頼済み', '📷 写真 合計5枚',
].join('\n');
const r1 = G.parseKaiten('shirokichi', '17', newText);
eq(r1.miss, [], '新しい形：抜けなし');
eq(r1.ng.map((x) => [x.n, x.r]), [['エアコン稼働', '修理を依頼済み']], '新しい形：✕と理由');
eq(r1.need, 5, '必要な写真の枚数');

// ── 前の形（画面を貼り替える前のページから送られた報告）も読める
const oldText = [
  '定時報告・売上／人件費管理（とんかつ四郎吉）', '① 開店時チェック｜11:00', '12/12（土）',
  'HACCP記録：⭕（写真1）', 'お米・味噌汁・フライヤー温度：⭕（写真3）', 'エアコン稼働：✕（写真1）', '→ 洗浄中', '確認写真合計5枚',
].join('\n');
const r2 = G.parseKaiten('shirokichi', '11', oldText);
eq(r2.miss, [], '前の形：抜けなし');
eq(r2.ng.map((x) => [x.n, x.r]), [['エアコン稼働', '洗浄中']], '前の形：✕と理由');

// ── 抜けがある報告
const r3 = G.parseKaiten('shirokichi', '17', ['④ 開店時チェック｜17:00', '⭕ お米・味噌汁・フライヤー温度📷3', '✕ エアコン稼働📷1'].join('\n'));
eq(r3.miss, ['HACCP記録'], '抜けの項目');

// ── 返信：問題なし（17時の回）
const ok = G.kaitenReplyText('shirokichi', '2026-12-12', S17, { miss: [], ng: [], need: 13 });
eq(ok, ['✅ 17時の開店報告OK', '', '【今日の目標】', '売上　200,000円', '人件費 50,000円', '（33.3時間まで）', '', '📷 写真13枚を番号順に'].join('\n'), '問題なしの返信');

// ── 返信：抜け1件・✕1件（理由なし）、11時の回は【昨日】も出る
const ng = G.kaitenReplyText('shirokichi', '2026-12-13', S11, { miss: ['HACCP記録'], ng: [{ n: 'エアコン稼働', r: '' }], need: 13 });
has(ng, '⚠️ 11時の開店報告　確認2件', '1行目');
has(ng, '【11:00までに送り直し】\n・HACCP記録：報告なし', '抜け');
has(ng, '【✕の項目】\n・エアコン稼働：理由を書いて\n　送り直してください', '✕（理由なし）');
has(ng, '【昨日】\n定時報告 4／4回 ✅\n閉店報告 ✅\n発注 ✅', '昨日');
hasNot(ok, '【昨日】', '17時の回は昨日を出さない');

// ── 返信：✕に理由があるとき
const ng2 = G.kaitenReplyText('shirokichi', '2026-12-12', S17, { miss: [], ng: [{ n: 'エアコン稼働', r: '修理を依頼済み' }], need: 13 });
has(ng2, '⚠️ 17時の開店報告　確認1件', '1行目（1件）');
has(ng2, '・エアコン稼働\n　→ 修理を依頼済み', '✕（理由あり）');

// ── ページから送信（写真つき）：記録と画面の文
const saved = {}, logs = [], trashed = [];
sandbox.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
sandbox.ktToday = () => '2026-12-13';
sandbox.ktNow = () => '10:52';
sandbox.ktGet = () => null;
sandbox.ktSet = (c, d, sid, r) => { saved[sid] = r; };
sandbox.ktLog = (c, d, S, r, url) => logs.push([S.deadline, r.ph, url]);
const fakeFiles = ['A', 'B', 'OLD', 'C', 'D'].map((id) => ({ getId: () => id, setTrashed: () => trashed.push(id) }));
sandbox.ktPhotoFolder_ = () => ({ getUrl: () => 'https://drive/x', getFiles: () => { let i = 0; return { hasNext: () => i < fakeFiles.length, next: () => fakeFiles[i++] }; } });
const sub = G.apiKaitenSubmit({ code: 'shirokichi', sid: '11', marks: [
  { n: 'HACCP記録', on: true, ph: ['A'] }, { n: 'お米・味噌汁・フライヤー温度', on: true, ph: ['B', 'C', 'D'] }, { n: 'エアコン稼働', on: false, r: '修理を依頼済み', ph: [] }] });
eq(saved['11'].ph, 4, '保存した写真の枚数');
eq(saved['11'].pm, [], '写真不足なし');
eq(trashed, ['OLD'], '撮り直して外した写真だけ消す');
eq(logs[0], ['11:00', 4, 'https://drive/x'], '記録シートに写真フォルダ');
has(sub.text, '⚠️ 11時の開店報告　確認1件', '画面の1行目');
hasNot(sub.text, '番号順に', 'ページから送ったときは「番号順に」を出さない');
eq(sub.ok, false, '✕があるときは注意の色');

// 写真が足りない（ページを通さず送られた場合の保険）
const sub2 = G.apiKaitenSubmit({ code: 'shirokichi', sid: '11', marks: [
  { n: 'HACCP記録', on: true, ph: ['A'] }, { n: 'お米・味噌汁・フライヤー温度', on: true, ph: ['B'] }, { n: 'エアコン稼働', on: true, ph: ['C'] }] });
has(sub2.text, '【写真が足りない】\n・お米・味噌汁・フライヤー温度 1／3枚', '写真不足の表示');
const ok2 = G.apiKaitenSubmit({ code: 'shirokichi', sid: '11', marks: [
  { n: 'HACCP記録', on: true, ph: ['A'] }, { n: 'お米・味噌汁・フライヤー温度', on: true, ph: ['B', 'C', 'D'] }, { n: 'エアコン稼働', on: true, ph: ['E'] }] });
eq(ok2.ok, true, '問題なし');
has(ok2.text, '✅ 11時の開店報告OK', '問題なしの1行目');
has(ok2.text, '📷 写真5枚 保存しました', '写真の保存');

// ── 定時報告を送る回（中休み）
const cfgS = { teijiHoursWeekday: [13, 15, 19, 21], teijiHoursHoliday: [13, 15, 17, 19, 21] };
eq(G.ktTeijiHours(cfgS, '2026-12-11', '平日'), [13, 15, 19, 21], '四郎吉の平日は17時なし');
eq(G.ktTeijiHours(cfgS, '2026-12-12', '土日祝'), [13, 15, 17, 19, 21], '四郎吉の土日祝は17時あり');
eq(G.ktTeijiHours(cfgS, '2026-12-13', ''), [13, 15, 17, 19, 21], '報告がない日曜は土日祝');
eq(G.ktTeijiHours(cfgS, '2026-12-14', ''), [13, 15, 19, 21], '報告がない月曜は平日');
eq(G.ktTeijiHours({ shareWeekday: { 13: 1, 15: 2 }, shareHoliday: { 17: 3 } }, '2026-12-14', ''), [13, 15, 17], '行がないときは前と同じ（着地の割合の時間）');

// ── 川田：ランチは11:30締切。11:20の確認では川田を見ず、11:50の確認で見る
const pushed = [];
sandbox.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => (k === 'ADMIN_ID' ? 'U1' : null) }) };
sandbox.linePush = (to, text) => pushed.push(text);
sandbox.ktToday = () => '2026-12-17';
sandbox.ktGet = () => null;   // どちらの店も未提出
sandbox.ktMark = () => {};
eq(G.KAITEN.kawata.sessions.map((x) => x.deadline), ['11:30', '17:00'], '川田の締切');
sandbox.kaitenCheck('11', '11:00');
has(pushed[0], 'とんかつ四郎吉', '11:20の確認は四郎吉');
hasNot(pushed[0], '鰻 川田', '11:20の確認に川田は入れない（締切前）');
sandbox.kaitenCheck('11', '11:30');
has(pushed[1], '【開店報告 12/17 11:30の確認】\n✕ 鰻 川田\n・未提出（締切11:30）', '11:50の確認は川田だけ');
hasNot(pushed[1], 'とんかつ四郎吉', '11:50の確認に四郎吉は入れない');
sandbox.kaitenCheck('17', '17:00');
has(pushed[2], 'とんかつ四郎吉', '17時は全店');
has(pushed[2], '鰻 川田', '17時は全店');
has(pushed[0], '駄目な隣人', '11:20の確認に隣人も入る（締切11:00）');
hasNot(pushed[1], '駄目な隣人', '11:50の確認に隣人は入れない');
has(pushed[2], '駄目な隣人', '17:20の確認に隣人も入る');
eq(G.KAITEN.rinjin.sessions.map((x) => x.deadline), ['11:00', '17:00'], '隣人の締切');
has(G.kaitenReplyText('kawata', '2026-12-17', G.KAITEN.kawata.sessions[0], { miss: [], ng: [], need: 14 }), '✅ 11:30の開店報告OK', '川田ランチの返信');

// ── 川田の閉店チェック
const SC = G.KAITEN.kawata.closing[0];
eq([SC.id, SC.deadline, SC.close], ['閉店', '23:00', true], '閉店チェックの回');
const CITEMS = [{ n: 'ガス栓', p: 1, h: '' }, { n: '入金写真（あれば）', p: 1, h: '', opt: true }];
sandbox.kaitenItems = () => CITEMS;
sandbox.ktNow = () => '22:48';
logs.length = 0;
const c1 = G.apiKaitenSubmit({ code: 'kawata', sid: '閉店', marks: [{ n: 'ガス栓', on: true, ph: ['A'] }, { n: '入金写真（あれば）', on: true, ph: [] }] });
eq(c1.ok, true, '入金写真がなくても送れる（あれば）');
has(c1.text, '✅ 閉店チェックOK', '閉店チェックの1行目');
hasNot(c1.text, '今日の目標', '閉店チェックに目標は出さない');
hasNot(c1.text, '【昨日】', '閉店チェックに昨日は出さない');
eq(saved['閉店'].need, 1, '必要な写真は「あれば」を数えない');
const c2 = G.apiKaitenSubmit({ code: 'kawata', sid: '閉店', marks: [{ n: 'ガス栓', on: true, ph: [] }, { n: '入金写真（あれば）', on: true, ph: [] }] });
has(c2.text, '⚠️ 閉店チェック　確認1件', '写真がないときは確認');
has(c2.text, '・ガス栓 0／1枚', '写真不足の項目');
eq(G.ktDay(SC), '2026-12-17', '23時前の送信はその日');
sandbox.ktNow = () => '00:15';
eq(G.ktDay(SC), '2026-12-16', '0時すぎの送信は前の日の分');
eq(G.ktDay(G.KAITEN.kawata.sessions[0]), '2026-12-17', '開店チェックは日付をずらさない');
sandbox.ktGet = () => null;
sandbox.heitenCheck();
has(pushed[3], '【閉店チェック 12/17の確認】\n✕ 駄目な隣人\n・未提出（締切23:00）\n✕ 鰻 川田\n・未提出（締切23:00）', '23:20の確認は隣人と川田');
hasNot(pushed[3], 'とんかつ四郎吉', '23:20の確認に四郎吉は入れない（22:30締切）');
sandbox.heitenCheck2230();
has(pushed[4], '【閉店チェック 12/17の確認】\n✕ とんかつ四郎吉\n・未提出（締切22:30）', '22:50の確認は四郎吉だけ');
eq(['shirokichi', 'rinjin', 'kawata'].map((k) => G.KAITEN[k].closing[0].deadline), ['22:30', '23:00', '23:00'], '閉店チェックの締切');
sandbox.ktGet = () => ({ t: '00:10', ng: [], miss: [], pm: [], via: 'page' });
sandbox.heitenCheck();
has(pushed[5], '提出 00:10（締切23:00）', '0時すぎの提出は遅れ');

console.log(`開店報告Botのテスト：${pass}件 すべてOK`);
