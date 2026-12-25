// 見た目（appb）の表示用の純関数と、CSSの切り替えのテスト。
// 既存の tests/event_view.test.cjs と同じ方式で script 全体を vm に読み込む。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

// --- <html> のクラスとlocalStorageの代わり（見た目の読み書きを確認する） ---
const htmlClass = new Set();
const htmlData = {};
const store = new Map();
const elStub = () => ({
  dataset: {}, style: {}, textContent: '', innerHTML: '',
  setAttribute() {}, getAttribute() { return null; },
  querySelectorAll() { return []; },
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
});
const context = vm.createContext({
  window: { addEventListener() {} },
  document: {
    addEventListener() {},
    documentElement: {
      dataset: htmlData,
      classList: {
        add: (...c) => c.forEach(x => htmlClass.add(x)),
        remove: (...c) => c.forEach(x => htmlClass.delete(x)),
        contains: c => htmlClass.has(c),
        toggle: (c, on) => { on ? htmlClass.add(c) : htmlClass.delete(c); },
      },
    },
    getElementById() { return elStub(); },
    querySelectorAll() { return []; },
  },
  localStorage: {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  },
  console,
  setTimeout() {},
});
vm.runInContext(script, context);
const call = expression => vm.runInContext(expression, context);
const plain = value => JSON.parse(JSON.stringify(value));

// =============================================
// 期待時給の段階（保留の色）
// =============================================
assert.deepEqual(plain(call('KITAI_THRESHOLDS')),
  { warn: 1500, ok: 1800, good: 2200, great: 2600, rainbow: 3000 }, '段階の金額は appa の初期値と同じ');
assert.deepEqual(plain(call('KITAI_TIER_NAMES')),
  ['見送り', '及第', '合格', '良台', '神台', '虹']);

for (const [v, expected] of [
  [1499, 0], [1500, 1], [1799, 1], [1800, 2], [2199, 2], [2200, 3],
  [2599, 3], [2600, 4], [2999, 4], [3000, 5], [9999, 5], [0, 0], [-500, 0],
]) {
  assert.equal(call(`kitaiTier(${v}, KITAI_THRESHOLDS)`), expected, `kitaiTier(${v})`);
}
for (const v of ['', 'abc', undefined, null]) {
  assert.equal(call(`kitaiTier(${JSON.stringify(v)}, KITAI_THRESHOLDS)`), -1, `kitaiTier(${JSON.stringify(v)}) は -1`);
}
assert.equal(call("kitaiTier('2400', KITAI_THRESHOLDS)"), 3, '文字列の数字も見る');

// kitaiTierStyle（appa と同じ形：color＝帯、number＝数字、rainbow＝虹）
assert.deepEqual(plain(call('kitaiTierStyle(-1)')), { color: 'var(--fg2)', number: 'var(--fg2)', label: '—', rainbow: false });
assert.deepEqual(plain(call('kitaiTierStyle(0)')), { color: 'var(--t0)', number: 'var(--fg2)', label: '見送り', rainbow: false });
assert.deepEqual(plain(call('kitaiTierStyle(1)')), { color: 'var(--t1)', number: 'var(--fg)', label: '及第', rainbow: false });
assert.deepEqual(plain(call('kitaiTierStyle(2)')), { color: 'var(--t2)', number: 'var(--t2)', label: '合格', rainbow: false });
assert.deepEqual(plain(call('kitaiTierStyle(3)')), { color: 'var(--t3)', number: 'var(--t3)', label: '良台', rainbow: false });
assert.deepEqual(plain(call('kitaiTierStyle(4)')), { color: 'var(--t4)', number: 'var(--t4)', label: '神台', rainbow: false });
assert.deepEqual(plain(call('kitaiTierStyle(5)')), { color: 'var(--rainbow)', number: 'var(--rainbow)', label: '虹', rainbow: true });

// kitaiCls（数字に付けるクラス）
assert.equal(call('kitaiCls(2400)'), 'tier-3');
assert.equal(call('kitaiCls(3200)'), 'tier-5', '虹は tier-5');
assert.equal(call('kitaiCls(1000)'), 'tier-0');
assert.equal(call('kitaiCls(null)'), '');
assert.equal(call("kitaiCls('')"), '');

// =============================================
// 見た目（スターレイル／沖ドキ）と、沖ドキの背景の選択
// =============================================
assert.deepEqual(plain(call("['oki','race','meter','なにか',null].map(parseThemeStyle)")), ['oki', 'race', 'race', 'race', 'race'], '前の見た目2や不正な値はスターレイル');
assert.deepEqual(plain(call("['night','resort','sunset','x',null].map(parseThemeWall)")), ['night', 'resort', 'sunset', 'sunset', 'sunset']);
assert.ok(html.includes('<html lang="ja" data-skin="rail">'), '初期はスターレイル');
call("setThemeStyle('oki')");
call("setThemeWall('night')");
assert.deepEqual(htmlData, { skin: 'oki', wall: 'night' });
assert.deepEqual([store.get('theme_style'), store.get('oki_wall')], ['oki', 'night']);
call("applyTheme('race','sunset')");
call('loadTheme()');
assert.deepEqual(htmlData, { skin: 'oki', wall: 'night' }, '保存値から復元する');
store.set('theme_style', 'meter');
call('loadTheme()');
assert.equal(htmlData.skin, 'rail');

// 「さらに暗く」
call('loadNightMode()');
assert.equal(htmlClass.has('night'), false, '保存が無ければ暗くしない');
call('toggleNightMode()');
assert.equal(htmlClass.has('night'), true);
assert.equal(store.get('night_mode'), '1');
call('toggleNightMode()');
assert.equal(htmlClass.has('night'), false);
assert.equal(store.get('night_mode'), '0');
store.set('night_mode', '1');
call('loadNightMode()');
assert.equal(htmlClass.has('night'), true, '保存値から復元する');

// =============================================
// CSS（appa と同じトークン・書体・部品）
// =============================================
const styleBlock = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
for (const token of ['--ink', '--panel', '--rule', '--line', '--raise', '--fg', '--fg2', '--fg3',
  '--t0', '--t1', '--t2', '--t3', '--t4', '--rainbow', '--plus', '--minus', '--warn', '--focus']) {
  assert.ok(styleBlock.includes(token + ':') || styleBlock.includes(token + ' :'), `${token} を持っている`);
}
// 古い色のトークンは残っていない
for (const old of ['--surface2', '--surface3', '--accent', '--magenta', '--bg:']) {
  assert.ok(!styleBlock.includes(old + ':'), `${old} は使わない`);
}
for (const oldVar of ['var(--bg)', 'var(--surface', 'var(--accent', 'var(--text2', 'var(--text3', 'var(--green', 'var(--red', 'var(--magenta', 'var(--border', 'var(--radius']) {
  assert.ok(!html.includes(oldVar), `${oldVar} は使わない`);
}
assert.ok(html.includes('Saira+Semi+Condensed') && html.includes('IBM+Plex+Sans+JP'), '基本の書体');
assert.ok(!html.includes('Rajdhani') && !html.includes('JetBrains Mono'), 'Rajdhani と JetBrains Mono は使わない');
assert.ok(!html.includes('body::before'), '方眼の背景はない');
assert.ok(!html.includes('backdrop-filter'), '光る効果（ぼかし）はない');
for (const file of ['base', 'rail', 'oki']) {
  assert.ok(html.includes(`href="assets/skins/${file}.css"`), file + '.css を読み込む');
  const css = fs.readFileSync(path.join(__dirname, `../assets/skins/${file}.css`), 'utf8');
  for (const [, url] of css.matchAll(/url\(([a-zA-Z.][^)"']+)\)/g)) assert.ok(fs.existsSync(path.join(__dirname, '../assets/skins', url)), url + ' がある');
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, file + '.css のかっこが合う');
}
const roles = ['--pane', '--btn', '--sel', '--sheet'];
for (const file of ['rail', 'oki']) {
  const css = fs.readFileSync(path.join(__dirname, `../assets/skins/${file}.css`), 'utf8');
  for (const role of [...roles, '--plus', '--minus', '--ok', '--g-net', '--g-work', '--bar', '--nav']) assert.ok(css.includes(role + ':'), `${file} に ${role} がある`);
}
assert.ok(styleBlock.includes('.tier-5{') && styleBlock.includes('-webkit-background-clip:text'), '虹は文字の中のグラデーション');
// appa の部品（板・行・チップ・入力欄・スイッチ）
assert.ok(styleBlock.includes('.chip.active'), 'チップは選択中に反転する');
assert.ok(styleBlock.includes('.switch[aria-pressed="true"]'), '切り替えスイッチがある');
assert.ok(styleBlock.includes('.seg button[aria-pressed="true"]'), 'セグメントがある');
assert.ok(styleBlock.includes('.set-input[type=number]'), '入力欄は appa の形（数字は font-num）');

// 設定（報酬・設定タブ）に見た目・書体・さらに暗くの切り替えがある
assert.ok(html.includes('id="theme-seg"') && html.includes('id="wall-seg"') && html.includes('id="night-toggle"'));
// 下部ナビは線のアイコン（絵文字なし）
assert.equal((html.match(/class="nav-btn/g) || []).length, 5);
assert.equal((html.match(/class="nav-btn[^>]+><svg class="icon"/g) || []).length, 5, 'ナビは線のアイコン5つ');
assert.ok(!/\p{Extended_Pictographic}/u.test(html), '絵文字を使わない');
// 英大文字のラベルを消す
const htmlBody = html.slice(0, html.indexOf('<script>'));
for (const label of ['SESSIONS', 'TOTAL', 'WIN RATE', 'LOADING', 'EVENTS', 'REWARD SUMMARY']) {
  assert.ok(!htmlBody.includes(label), `${label} のラベルはない`);
}
for (const label of ["'ALL'", 'Avg mochi', 'OWNER', 'JetBrains']) {
  assert.ok(!script.includes(label), `表示に ${label} を使わない`);
}

console.log('PASS: 期待時給の段階の色、見た目・書体・さらに暗くの切り替えと保存、appa と同じ色のトークン');
