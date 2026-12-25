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
sandbox.posConfig = () => null;   // ポジションのシートがない店（川田以外）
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

// ポジション（シートがある店）：抜けがあると記録しない、そろっていれば記録に残す
sandbox.posConfig = () => ({ names: ['山本', '大矢'], roles: ['責任者', 'キッチン', 'ホール', 'ドリンク'] });
const M3 = [{ n: 'HACCP記録', on: true, ph: ['A'] }, { n: 'お米・味噌汁・フライヤー温度', on: true, ph: ['B', 'C', 'D'] }, { n: 'エアコン稼働', on: true, ph: ['E'] }];
let perr = '';
try { G.apiKaitenSubmit({ code: 'shirokichi', sid: '11', marks: M3, pos: [{ name: '山本', roles: ['責任者', 'キッチン'] }] }); } catch (e) { perr = e.message; }
has(perr, 'ホール・ドリンクの担当がいません', 'ポジションの抜けは送れない');
G.apiKaitenSubmit({ code: 'shirokichi', sid: '11', marks: M3, pos: [{ name: '山本', roles: ['責任者', 'キッチン', 'ドリンク'] }, { name: '大矢', roles: ['ホール'] }] });
eq(saved['11'].pos, '山本（責任者）：キッチン・ドリンク／大矢：ホール', 'ポジションを記録');
sandbox.posConfig = () => null;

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
// 締切のあと15分までは遅れにしない（12/25）
const okRep = (t) => ({ t, ng: [], miss: [], pm: [], ph: 1, need: 1, via: 'page' });
sandbox.ktGet = (c) => (c === 'rinjin' ? okRep('17:15') : c === 'kawata' ? okRep('17:16') : okRep('16:50'));
sandbox.kaitenCheck('17', '17:00');
hasNot(pushed[3], '駄目な隣人', '締切から15分以内（17:15）は遅れにしない');
has(pushed[3], '鰻 川田\n・提出 17:16（締切17:00）', '15分を過ぎたら遅れ');
eq(sandbox.ktAddMin('11:50', 15), '12:05', '時刻の足し算（時をまたぐ）');
pushed.pop();
sandbox.ktGet = () => null;
has(G.kaitenReplyText('kawata', '2026-12-17', G.KAITEN.kawata.sessions[0], { miss: [], ng: [], need: 14 }), '✅ 11:30の開店報告OK', '川田ランチの返信');

// ── 閉店チェック（締切なし。次の日の朝に前の日の分を確認）
const SC = G.KAITEN.kawata.closing[0];
eq(['shirokichi', 'rinjin', 'kawata'].map((k) => [G.KAITEN[k].closing[0].id, G.KAITEN[k].closing[0].deadline]), [['閉店', ''], ['閉店', ''], ['閉店', '']], '閉店チェックは締切なし');
const CITEMS = [{ n: 'ガス栓', p: 1, h: '' }, { n: '入金写真（あれば）', p: 1, h: '', opt: true }];
sandbox.kaitenItems = () => CITEMS;
sandbox.ktNow = () => '22:48';
const c1 = G.apiKaitenSubmit({ code: 'kawata', sid: '閉店', marks: [{ n: 'ガス栓', on: true, ph: ['A'] }, { n: '入金写真（あれば）', on: true, ph: [] }] });
eq(c1.ok, true, '入金写真がなくても送れる（あれば）');
has(c1.text, '✅ 閉店チェックOK', '閉店チェックの1行目');
hasNot(c1.text, '今日の目標', '閉店チェックに目標は出さない');
hasNot(c1.text, '【昨日】', '閉店チェックに昨日は出さない');
eq(saved['閉店'].need, 1, '必要な写真は「あれば」を数えない');
const c2 = G.apiKaitenSubmit({ code: 'kawata', sid: '閉店', marks: [{ n: '入金写真（あれば）', on: true, ph: [] }] });
has(c2.text, '【送り直し】\n・ガス栓：報告なし', '閉店チェックの送り直しに時間を出さない');
eq(G.ktDay(SC), '2026-12-17', '夜の送信はその日');
sandbox.ktNow = () => '00:15';
eq(G.ktDay(SC), '2026-12-16', '0時すぎの送信は前の日の分');
eq(G.ktDay(G.KAITEN.kawata.sessions[0]), '2026-12-17', '開店チェックは日付をずらさない');
// 12/17の朝：12/16の分を確認
sandbox.prepItems = () => []; // 仕込みチェックの確認はあとでまとめて見る
const days = [];
sandbox.ktGet = (c, d) => { days.push(d); return c === 'shirokichi' ? { t: '00:10', ng: [], miss: [], pm: [], via: 'page' } : null; };
sandbox.heitenCheck();
eq([...new Set(days)], ['2026-12-16'], '前の日の分を見る');
sandbox.kaitenItems = (c) => (c === 'rinjin' ? [] : CITEMS);
days.length = 0; sandbox.heitenCheck();
hasNot(pushed[pushed.length - 1], '駄目な隣人', '閉店チェックを止めている店（項目なし）は通知しない');
pushed.pop(); sandbox.kaitenItems = () => CITEMS;
has(pushed[3], '【閉店チェック 12/16の確認】\n✕ 駄目な隣人\n・未提出\n✕ 鰻 川田\n・未提出', '未提出の店だけ');
hasNot(pushed[3], 'とんかつ四郎吉', '0時すぎに出していれば遅れにしない');
hasNot(pushed[3], '締切', '閉店チェックの通知に締切を出さない');

// ── 閉店報告の中の閉店チェック・仕込みチェック（⭕／△／✕）
const CL = [{ n: 'ガス栓（3か所）', p: 3, h: '' }, { n: 'エレベーター7Fオフ', p: 1, h: '' }, { n: '入金写真（あれば）', p: 1, h: '', opt: true }];
const PR = [{ g: '肉カット', n: '並', q: '2', h: '' }, { g: 'パン粉付け(23時では、0でいい)', n: '並', q: '1', h: '' }, { g: '', n: '豚汁', q: '2', h: '' }, { g: '', n: 'お茶', q: '', h: '' }];
const e0 = G.buildChecks(CL, PR, {});
has(e0.errors.join('\n'), '閉店チェックで、まだ押していない項目が3件', '閉店：未入力');
has(e0.errors.join('\n'), '仕込みチェックで、まだ押していない項目が4件', '仕込み：未入力');
eq(G.buildChecks([], [], {}).text, '', 'チェックがない店は何も足さない');
const full = { close: {
  'ガス栓（3か所）': { s: 'o', ph: ['a', 'b', 'c'] }, 'エレベーター7Fオフ': { s: 't', r: '7Fに戻す途中', ph: ['d'] }, '入金写真（あれば）': { s: 'o', ph: [] } },
  prep: { '肉カット｜並': { s: 'o' }, 'パン粉付け(23時では、0でいい)｜並': { s: 'x', r: '23時閉店' }, '｜豚汁': { s: 't', r: '残り1' }, '｜お茶': { s: 'o' } } };
const ck = G.buildChecks(CL, PR, full);
eq(ck.errors, [], '全部押して、写真と理由もある');
eq(ck.text, ['【閉店チェック】', '⭕ ガス栓（3か所）📷3', '△ エレベーター7Fオフ📷1\n　→ 7Fに戻す途中', '⭕ 入金写真（あれば）', '',
  '【仕込みチェック】', '肉カット', '・並(2)⭕', '', 'パン粉付け(23時では、0でいい)', '・並(1)✕ 23時閉店', '', '・豚汁(2)△ 残り1', '・お茶⭕'].join('\n'), 'LINEの文');
eq(ck.ng, [{ n: 'エレベーター7Fオフ', r: '△ 7Fに戻す途中' }], '△は記録に残す');
eq([ck.ph, ck.need], [4, 4], '写真の枚数');
const lack = G.buildChecks(CL, [], { close: { 'ガス栓（3か所）': { s: 'o', ph: ['a'] }, 'エレベーター7Fオフ': { s: 'x', r: '', ph: [] }, '入金写真（あれば）': { s: 'o' } } });
has(lack.errors.join('\n'), '写真が足りない項目が1件', '⭕なのに写真が足りない');
has(lack.errors.join('\n'), '残っていること・理由を書いてください（1件）', '✕の理由なし');
eq(lack.pm, ['ガス栓（3か所） 1／3枚'], '写真不足の記録');
eq(G.storeCode('四郎吉'), 'shirokichi', '店舗名からコード');
const fnSrc = G.buildChecks.toString();
hasNot(fnSrc, 'kt', '画面に渡す関数が外の関数を使っていない');


// ── 仕込みチェック（開店時チェックのページで送る）
const PI = [{ g: '毎日', n: '米の浸水', q: '', h: '' }, { g: '在庫', n: '青ネギ', q: '', h: '' }, { g: '在庫', n: 'ニラ', q: '', h: '' }];
sandbox.prepItems = (st) => (st === '駄目な隣人' ? PI : []);
const psaved = {}, plogs = [];
sandbox.ktGet = (c, d, sid) => psaved[c + d + sid] || null;
sandbox.ktSet = (c, d, sid, r) => { psaved[c + d + sid] = r; };
sandbox.ktLog = (c, d, S, r) => plogs.push([d, G.KAITEN[c].store, S.prep, r.staff]);
sandbox.ktNow = () => '23:40';
assert.throws(() => G.apiPrepSubmit({ code: 'rinjin', staff: '', prep: {} }), /名前/); pass++;
assert.throws(() => G.apiPrepSubmit({ code: 'rinjin', staff: 'A', prep: { '毎日｜米の浸水': { s: 'o' } } }), /まだ押していない項目が2件/); pass++;
assert.throws(() => G.apiPrepSubmit({ code: 'rinjin', staff: 'A', prep: { '毎日｜米の浸水': { s: 'o' }, '在庫｜青ネギ': { s: 't' }, '在庫｜ニラ': { s: 'o' } } }), /残っていること・理由/); pass++;
const pr1 = G.apiPrepSubmit({ code: 'rinjin', staff: 'テスト', prep: { '毎日｜米の浸水': { s: 'o' }, '在庫｜青ネギ': { s: 't', r: '残り半分' }, '在庫｜ニラ': { s: 'x', r: 'なし' } } });
eq(pr1.iso, '2026-12-17', '夜の仕込みチェックはその日の分');
eq(pr1.text, '⚠️ 仕込みチェック　確認2件\n\n・青ネギ\n　→ △ 残り半分\n・ニラ\n　→ ✕ なし', '仕込みチェックの画面の文');
eq(plogs[0], ['2026-12-17', '駄目な隣人', true, 'テスト'], '記録に担当者');
sandbox.ktNow = () => '00:20';
const pr2 = G.apiPrepSubmit({ code: 'rinjin', staff: 'テスト', prep: { '毎日｜米の浸水': { s: 'o' }, '在庫｜青ネギ': { s: 'o' }, '在庫｜ニラ': { s: 'o' } } });
eq([pr2.iso, pr2.text], ['2026-12-16', '✅ 仕込みチェックOK'], '0時すぎは前の日の分');
const pr3 = G.apiPrepSubmit({ code: 'rinjin', staff: 'テスト', prep: { '毎日｜米の浸水': { s: 'o' }, '在庫｜青ネギ': { s: 'o' }, '在庫｜ニラ': { s: 'o' } } });
eq(pr3.text, '✅ 仕込みチェックOK（送り直し）', '送り直し');
// 次の日の朝の確認：12/17の分（△・✕あり）
pushed.length = 0;
sandbox.ktToday = () => '2026-12-18'; sandbox.ktMark = () => {};
sandbox.prepCheck();
eq(pushed, ['【仕込みチェック 12/17の確認】\n✕ 駄目な隣人\n・青ネギ：△ 残り半分\n・ニラ：✕ なし'], '△・✕を朝に知らせる（項目がない店は見ない）');
pushed.length = 0; sandbox.ktToday = () => '2026-12-20'; sandbox.prepCheck();
eq(pushed, ['【仕込みチェック 12/19の確認】\n✕ 駄目な隣人\n・未提出'], '未提出');
pushed.length = 0; sandbox.ktToday = () => '2026-12-17'; sandbox.prepCheck();
eq(pushed, [], '問題がなければ送らない');

// ── 開店時チェックのページ：夜は仕込み → 送ったら締めの写真チェックから出す
let tpl = null;
sandbox.HtmlService = { createTemplateFromFile: () => (tpl = { evaluate() { return { setTitle() { return { addMetaTag() {} }; } }; } }), createHtmlOutput: (h) => h };
const page = (code, sid) => { G.kaitenPage_(code, sid || '', ''); return JSON.parse(tpl.payload); };
sandbox.kaitenItems = (c, sid) => (sid === '閉店' ? CITEMS : ITEMS);
sandbox.ktToday = () => '2026-12-18'; sandbox.ktNow = () => '21:30';
for (const k in psaved) delete psaved[k];
let pg = page('rinjin');
eq(pg.sessions.map((x) => x.id), ['11', '17', '仕込み', '閉店'], '開店・ディナー・仕込み・締めの写真チェックを切り替えられる');
eq(pg.sid, '仕込み', '夜、仕込みを送る前は仕込みチェックから');
psaved['rinjin2026-12-18仕込み'] = { ng: [] };
pg = page('rinjin');
eq(pg.sid, '閉店', '仕込みを送ったあとは締めの写真チェックから');
eq(pg.sessions.find((x) => x.id === '閉店').deadline, '', '締めの写真チェックに締切はない');
sandbox.ktNow = () => '00:30';
pg = page('rinjin');
eq(pg.sid, '仕込み', '0時すぎ：前の日の仕込みを送っていなければ仕込みから');
psaved['rinjin2026-12-17仕込み'] = { ng: [] };
pg = page('rinjin');
eq([pg.sid, pg.today], ['閉店', '2026-12-17'], '0時すぎも前の日の分として締めの写真チェック');
pg = page('kawata');
eq([pg.sessions.map((x) => x.id), pg.sid], [['11', '17', '閉店'], '閉店'], '仕込みがない店は、夜は締めの写真チェックから');
sandbox.ktNow = () => '15:00';
eq(page('rinjin').sid, '17', '昼すぎはディナーの開店時チェック');
eq(page('rinjin', '閉店').sid, '閉店', 'URLで回を指定できる');
sandbox.kaitenItems = (c, sid) => (sid === '閉店' ? [] : ITEMS);
sandbox.ktNow = () => '22:00';
eq(page('kawata').sessions.map((x) => x.id), ['11', '17'], '締めの項目がない店は出さない');

// ── 最新版にする：GitHubの最新ファイルで中身を入れ替えて、今のURLのデプロイを新しいバージョンにする
{
  const reqs = [];
  const NEW = { 'Code.gs': 'function doGet(){}\nfunction updateCode(){} // new', 'index.html': '<p>new index</p>', 'kaiten.html': '<p>new kaiten</p>', 'appsscript.json': '{"new":1}' };
  let apiOff = false;
  sandbox.ScriptApp = { getScriptId: () => 'SID', getOAuthToken: () => 'TOKEN' };
  sandbox.Utilities = { formatDate: () => '2026/12/18 10:00' }; sandbox.Session = { getScriptTimeZone: () => 'Asia/Tokyo' };
  sandbox.UrlFetchApp = { fetch: (url, o) => {
    o = o || {}; const m = (o.method || 'get').toLowerCase(); reqs.push([m, url.replace(/\?t=\d+$/, ''), o.payload ? JSON.parse(o.payload) : null, (o.headers || {}).Authorization]);
    const res = (c, t) => ({ getResponseCode: () => c, getContentText: () => t });
    if (url.indexOf('raw.githubusercontent.com') >= 0) return res(200, NEW[decodeURIComponent(url.split('/').pop().split('?')[0])]);
    if (apiOff) return res(403, '{"error":{"message":"User has not enabled the Apps Script API. Enable it by visiting https://script.google.com/home/usersettings then retry."}}');
    const p = url.replace('https://script.googleapis.com/v1/projects/SID', '');
    if (m === 'get' && p === '/content') return res(200, JSON.stringify({ files: [
      { name: 'コード', type: 'SERVER_JS', source: 'function doGet(){} // old' }, { name: 'index', type: 'HTML', source: 'old' }, { name: 'appsscript', type: 'JSON', source: '{}' }, { name: 'メモ', type: 'SERVER_JS', source: '// keep' }] }));
    if (m === 'put' && p === '/content') return res(200, '{}');
    if (m === 'post' && p === '/versions') return res(200, '{"versionNumber":42}');
    if (m === 'get' && p === '/deployments') return res(200, JSON.stringify({ deployments: [
      { deploymentId: 'HEAD', deploymentConfig: { scriptId: 'SID' }, entryPoints: [{ entryPointType: 'WEB_APP' }] },
      { deploymentId: 'AKfyc', deploymentConfig: { scriptId: 'SID', versionNumber: 41, description: '閉店報告' }, entryPoints: [{ entryPointType: 'WEB_APP' }] }] }));
    if (m === 'put' && p === '/deployments/AKfyc') return res(200, '{}');
    return res(404, 'not found ' + m + ' ' + p);
  } };
  const msgU = G.updateCode_();
  has(msgU, '最新版にしました（バージョン42', '完了のメッセージ');
  const put = reqs.find((r) => r[0] === 'put' && /\/content$/.test(r[1]))[2].files;
  eq(put.map((x) => [x.name, x.source]), [['コード', NEW['Code.gs']], ['index', NEW['index.html']], ['appsscript', NEW['appsscript.json']], ['メモ', '// keep'], ['kaiten', NEW['kaiten.html']]],
    '「コード.gs」の名前のまま入れ替え、ないファイルは足し、ほかのファイルは残す');
  eq(reqs.filter((r) => /deployments\//.test(r[1])).map((r) => [r[1].split('/').pop(), r[2].deploymentConfig.versionNumber, r[2].deploymentConfig.description]), [['AKfyc', 42, '閉店報告']], '今のURLのデプロイだけ新しいバージョンにする（HEADは触らない）');
  eq(reqs.filter((r) => r[1].indexOf('script.googleapis.com') >= 0).every((r) => r[3] === 'Bearer TOKEN'), true, 'Googleのログイン権限で呼ぶ（キーを書かない）');
  NEW['Code.gs'] = '<html>404</html>'; reqs.length = 0;
  assert.throws(() => G.updateCode_(), /正しくないので、入れ替えをやめました/); pass++;
  eq(reqs.some((r) => r[0] === 'put'), false, '読み込んだファイルがおかしいときは何も変えない');
  NEW['Code.gs'] = 'function doGet(){}\nfunction updateCode(){}'; apiOff = true;
  assert.throws(() => G.updateCode_(), /Google Apps Script API」がオフ/); pass++;
}
console.log(`開店報告Botのテスト：${pass}件 すべてOK`);
