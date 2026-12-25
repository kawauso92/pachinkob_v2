// 報酬履歴の計算（buildRewardHistory）のまとめ方と数値扱いのテスト。
// 表示用の報酬履歴は廃止し、精算の「くわしく」でこの計算結果を使う。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const context = vm.createContext({
  window: { addEventListener() {} },
  document: { addEventListener() {}, getElementById() { return {}; }, querySelectorAll() { return []; } },
  console,
  setTimeout() {},
});
vm.runInContext(script, context);
const call = expression => vm.runInContext(expression, context);
const plain = value => JSON.parse(JSON.stringify(value));

// --- まとめる元の記録 ---
context.recs = [
  // 同日・同打ち手の3行。金額は最後の行だけに入り、他は0
  { date: '2026-10-10', uchi: '代1', hoshu: 0,    koujo: 0,    sagitama: 2000, genkinInvest: 0,     row: 11 },
  { date: '2026-10-10', uchi: '代1', hoshu: 0,    koujo: 0,    sagitama: 3000, genkinInvest: 0,     row: 12 },
  { date: '2026-10-10', uchi: '代1', hoshu: 5000, koujo: 1200, sagitama: 0,    genkinInvest: 10000, row: 13 },
  // 報酬0のまとまり（スタート未達）
  { date: '2026-10-09', uchi: '代2', hoshu: 0,    koujo: 0,    sagitama: 1000, genkinInvest: 5000,  row: 14 },
  // 自分の記録は報酬対象外
  { date: '2026-10-10', uchi: '自分', hoshu: 9999, koujo: 0,   sagitama: 1,    genkinInvest: 0,     row: 15 },
  // 打ち手の記入が無い行は自分として除く
  { date: '2026-10-08',              hoshu: 9999, koujo: 0,    sagitama: 1,    genkinInvest: 0,     row: 16 },
  // 別の月
  { date: '2026-09-20', uchi: '代1', hoshu: 2500, koujo: 300,  sagitama: 2500, genkinInvest: 2000,  row: 17 },
];

// --- buildRewardHistory（日付×打ち手でまとめる・新しい日付順） ---
const groups = plain(call('buildRewardHistory(recs)'));
assert.equal(groups.length, 3, '自分と日付なしは除く');
assert.deepEqual(groups.map(g => [g.date, g.uchi]),
  [['2026-10-10', '代1'], ['2026-10-09', '代2'], ['2026-09-20', '代1']], '新しい日付順');
assert.deepEqual(groups[0], {
  date: '2026-10-10', uchi: '代1', month: '2026-10',
  hoshu: 5000, koujo: 1200, sagitama: 5000, genkinInvest: 10000, count: 3,
}, '最後の行にだけ金額が入るケース');
assert.deepEqual(groups[1], {
  date: '2026-10-09', uchi: '代2', month: '2026-10',
  hoshu: 0, koujo: 0, sagitama: 1000, genkinInvest: 5000, count: 1,
}, '全部0のケース（未達）');
assert.equal(call('buildRewardHistory(recs).some(g => g.uchi === "自分")'), false, '自分の記録は除く');
assert.equal(call('buildRewardHistory([{date:"2026-10-01", uchi:"自分", hoshu:5000}]).length'), 0, '自分のみなら空');
assert.deepEqual(plain(call('buildRewardHistory(null)')), []);
assert.deepEqual(plain(call('buildRewardHistory([{uchi:"代1", hoshu:100}])')), [], '日付なしはまとめない');

// --- 数値でない値は0扱い（精算の「くわしく」と同じ計算） ---
const mixed = plain(call(`buildRewardHistory([
  {date:'2026-10-11', uchi:'代1', hoshu:'abc', koujo:'300', sagitama:null, genkinInvest:undefined},
  {date:'2026-10-11', uchi:'代1', hoshu:'500', koujo:NaN, sagitama:4000, genkinInvest:'1200'},
])`));
assert.deepEqual(mixed[0], {
  date: '2026-10-11', uchi: '代1', month: '2026-10',
  hoshu: 500, koujo: 300, sagitama: 4000, genkinInvest: 1200, count: 2,
}, '数値でない値は0として合計する');

// --- 精算1件の「くわしく」値（記録が無い・数値でない場合は0） ---
assert.deepEqual(plain(call('rewardDetailFor(buildRewardHistory(recs), "2026-10-10", "代1")')),
  { sagitama: 5000, koujo: 1200, genkinInvest: 10000, count: 3 });
assert.deepEqual(plain(call('rewardDetailFor(buildRewardHistory(recs), "2026-10-08", "代1")')),
  { sagitama: 0, koujo: 0, genkinInvest: 0, count: 0 }, '記録が無い日は0');

// --- 廃止した報酬履歴の表示部品・保存値は残さない ---
const htmlBody = html.slice(html.indexOf('<body>'), html.indexOf('<script>'));
for (const gone of ['reward-history-list', 'rh-filter-month', 'rh-filter-uchi', 'rewardHistoryFilter', 'renderRewardHistory']) {
  assert.ok(!html.includes(gone), `${gone} は残さない`);
}
assert.ok(!htmlBody.includes('報酬履歴'), '報酬履歴の欄はない');
assert.ok(script.includes('function buildRewardHistory('), '計算の buildRewardHistory は残す');

console.log('PASS: 報酬履歴の計算（日付×打ち手のまとめ、数値以外は0、くわしくの値）');
