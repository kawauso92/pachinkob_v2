// 配置変更（精算タブの山分け・くわしく、マスタタブ、設定、下のタブの導線）のテスト。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function makeClassList() {
  const set = new Set();
  return {
    add(...c) { c.forEach(x => set.add(x)); },
    remove(...c) { c.forEach(x => set.delete(x)); },
    toggle(c, force) {
      const on = force === undefined ? !set.has(c) : !!force;
      if (on) set.add(c); else set.delete(c);
      return on;
    },
    contains(c) { return set.has(c); },
  };
}
function makeEl(id) {
  return {
    id, value: '', textContent: '', innerHTML: '', className: '', hidden: false,
    open: false, disabled: false, inert: false, style: {}, dataset: {}, attrs: {},
    classList: makeClassList(),
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
    removeAttribute(k) { delete this.attrs[k]; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    addEventListener() {}, scrollIntoView() {}, focus() {}, appendChild() {}, remove() {},
  };
}

const elements = new Map();
const listeners = {};
const windowObj = {
  scrollY: 123,
  _scrollCalls: [],
  addEventListener() {},
  scrollTo(...args) { this._scrollCalls.push(args); },
};
const documentObj = {
  body: makeEl('body'),
  documentElement: makeEl('html'),
  scrollingElement: { scrollTop: 123 },
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, makeEl(id));
    return elements.get(id);
  },
  querySelectorAll() { return []; },
  createElement(tag) { return makeEl('new-' + tag); },
  addEventListener(type, fn) { (listeners[type] || (listeners[type] = [])).push(fn); },
};
const store = new Map();
const context = vm.createContext({
  window: windowObj,
  document: documentObj,
  localStorage: {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  },
  console,
  setTimeout() {},
  alert() {},
  confirm() { return true; },
  prompt() { return null; },
});
vm.runInContext(script, context);
const call = expression => vm.runInContext(expression, context);
const el = id => documentObj.getElementById(id);
const plain = value => JSON.parse(JSON.stringify(value));
call('showRealRate = () => {};');

// =============================================
// 1. 下のタブ・精算タブ・マスタタブ・設定の形
// =============================================
const navBlock = html.slice(html.indexOf('<div class="bottom-nav">'), html.indexOf('</div>', html.indexOf('id="nav-master"')));
const navIds = [...navBlock.matchAll(/id="(nav-[a-z]+)"/g)].map(m => m[1]);
assert.deepEqual(navIds, ['nav-home', 'nav-records', 'nav-settle', 'nav-events', 'nav-master'],
  '下のタブはホーム・記録・精算・イベント・マスタの5つ');
assert.ok(!html.includes('id="nav-stock"'), '貯玉タブはない');
assert.ok(html.includes('id="home-stock-link"') && html.includes("onclick=\"switchTab('stock')\""), 'ホームから貯玉への導線');
assert.ok(html.includes('id="home-pay-unpaid"') && html.includes('onclick="openSettlement()"'), 'ホームから精算への導線');

const settleBlock = html.slice(html.indexOf('id="tab-settle"'), html.indexOf('id="tab-hoshu"'));
assert.ok(settleBlock.indexOf('id="stock-total"') < settleBlock.indexOf('id="stock-details"'), '精算の上に貯玉のまとめ');
assert.ok(settleBlock.indexOf('id="stock-details"') < settleBlock.indexOf('id="settle-list"'), '貯玉の詳細の下に精算一覧');
assert.ok(/<details class="set-details stock-details" id="stock-details"[^>]*>/.test(settleBlock), '貯玉の詳細は折りたたみ');
assert.ok(!/<details class="set-details stock-details"[^>]*\sopen(?:\s|=|>)/.test(settleBlock), '貯玉の詳細は最初は閉じる');
assert.ok(settleBlock.includes('<summary>店・カード別、換金、貯玉の記録</summary>'));
for (const id of ['stock-total', 'stock-estimate', 'tab-stock', 'stock-group-seg', 'stock-filters', 'stock-balances', 'stock-date', 'stock-save', 'stock-reload-btn']) {
  assert.ok(settleBlock.includes(`id="${id}"`), `貯玉の ${id} が精算タブにある`);
}
const masterBlock = html.slice(html.indexOf('id="tab-master"'), html.indexOf('id="tab-settle"'));
const setTabs = [...masterBlock.matchAll(/data-set-tab="([^"]+)"/g)].map(m => m[1]);
assert.deepEqual(setTabs, ['kishu', 'shop', 'uchi', 'event-note'], 'マスタは機種・店・打ち手・イベントの順');
assert.ok(masterBlock.includes('id="set-kishu-search"') && masterBlock.includes('id="set-kishu-maker-filter"'), '機種名検索とメーカー絞り込み');
for (const id of ['set-shop-form', 'set-kishu-form', 'set-uchi-form']) {
  assert.ok(new RegExp(`id="${id}"[^>]*\\bhidden\\b`).test(masterBlock), `${id} は最初は隠す`);
}
for (const id of ['shop-name', 'kishu-name', 'kishu-maker', 'uchi-name']) {
  assert.ok(masterBlock.includes(`id="${id}"`), `入力欄 ${id} のIDを変えない`);
}
assert.ok(script.includes('id="r-balls-${i}"') && script.includes('id="r-count-${i}"'), 'ラウンド別出玉の入力欄IDを変えない');
const settingsBlock = html.slice(html.indexOf('id="tab-hoshu"'), html.indexOf('<div class="bottom-nav">'));
for (const id of ['auto-hoshu-status', 'hoshu-confirm-btn', 'theme-seg', 'wall-seg', 'night-toggle']) {
  assert.ok(settingsBlock.includes(`id="${id}"`), `設定に ${id} がある`);
}
for (const gone of ['reward-history-list', 'rh-filter-month', 'rh-filter-uchi', 'set-shop']) {
  assert.ok(!settingsBlock.includes(gone), `設定から ${gone} をなくす`);
}
assert.ok(html.includes('body.settings-open .bottom-nav{display:none;}'), '設定中は下のタブを出さない');
assert.ok(/document\.addEventListener\('keydown',[\s\S]*?Escape[\s\S]*?closeSettings\(\)/.test(script), 'Escapeで設定を閉じる');
assert.ok(!/font-size:\s*(?:[0-9]|1[01])px/.test(html.slice(html.indexOf('<style>'), html.indexOf('</style>'))), '文字は12px以上');

// =============================================
// 2. 精算タブ：月のまとめ・くわしくの値・開閉を保つ
// =============================================
const settleRecords = [
  { date: '2026-12-10', uchi: '代1', hoshu: 5000, koujo: 1200, sagitama: 4000, genkinInvest: 10000, shop: '店A' },
  { date: '2026-12-10', uchi: '代1', hoshu: 'x', koujo: '300', sagitama: 'abc', genkinInvest: null, shop: '店A' },
  { date: '2026-12-09', uchi: '代2', hoshu: 3000, koujo: 500, sagitama: 6000, genkinInvest: 1000, shop: '店B' },
  { date: '2026-11-20', uchi: '代1', hoshu: 2000, koujo: 300, sagitama: 5000, genkinInvest: 0, shop: '店A' },
  { date: '2026-10-15', uchi: '代2', hoshu: 1000, koujo: 100, sagitama: 3000, genkinInvest: 0, shop: '店B' },
  { date: '2026-12-10', uchi: '自分', hoshu: 9999, koujo: 0, sagitama: 1, genkinInvest: 0, shop: '店A' },
];
call(`ALL_RECORDS = ${JSON.stringify(settleRecords)};
  PAY_STATE = { status: 'ready', startDate: '2026-01-01', paid: [], error: '' };
  stockRows = []; stockLoadState = 'ready'; stockBalances = [];
  settleStatus = 'すべて'; settleUchi = 'all';
  settleMonthOpen.clear(); settleDetailOpen.clear();
  renderSettle();`);
let settleHtml = el('settle-list').innerHTML;
const monthTags = [...settleHtml.matchAll(/<details class="settle-month"([^>]*)>/g)];
assert.equal(monthTags.length, 3, 'すべては月ごとの折りたたみ');
const hasOpen = attr => /\sopen(?:\s|=|$)/.test(attr);
assert.ok(hasOpen(monthTags[0][1]) && !hasOpen(monthTags[1][1]) && !hasOpen(monthTags[2][1]),
  '最初は最新の月だけ開く');
assert.ok(settleHtml.includes('2026年12月') && settleHtml.includes('2件') && settleHtml.includes('8,000 円'),
  '見出しに最新月の件数と報酬の合計');
assert.ok(settleHtml.includes('2026年11月') && settleHtml.includes('1件') && settleHtml.includes('2,000 円'));

// 開いた月は、支払いや絞り込みで描き直しても保つ
call("settleMonthToggle('2026-11', true); renderSettle();");
settleHtml = el('settle-list').innerHTML;
let tags = [...settleHtml.matchAll(/<details class="settle-month"([^>]*)>/g)];
assert.ok(hasOpen(tags[0][1]) && hasOpen(tags[1][1]), '開いた月は残る');
call("settleMonthToggle('2026-12', false); setSettleUchi('代1');");
settleHtml = el('settle-list').innerHTML;
tags = [...settleHtml.matchAll(/<details class="settle-month"([^>]*)>/g)];
assert.equal(tags.length, 2, '打ち手の絞り込みで月が減る');
assert.ok(!hasOpen(tags[0][1]) && hasOpen(tags[1][1]), '閉じた月・開いた月の状態を保つ');

// 「未精算」は月にまとめず今のまま並べる
call("settleUchi = 'all'; settleStatus = '未精算'; renderSettle();");
settleHtml = el('settle-list').innerHTML;
assert.ok(!settleHtml.includes('class="settle-month"'), '未精算は月の折りたたみにしない');
assert.ok(settleHtml.includes('class="stock-panel settle-panel"'), '未精算はそのまま並べる');
assert.ok(settleHtml.includes('<summary>くわしく<small>'), '精算1件に「くわしく」');
assert.ok(settleHtml.includes('openPayConfirm(') && settleHtml.includes('支払う'), '支払いのボタンとは別に押せる');

// くわしくの値（buildRewardHistory と同じ計算・数値でない値は0）
assert.deepEqual(plain(call('rewardDetailFor(buildRewardHistory(ALL_RECORDS), "2026-12-10", "代1")')),
  { sagitama: 4000, koujo: 1500, genkinInvest: 10000, count: 2 });
const detailHtml = call('settleDetailHtml({date:"2026-12-10", uchi:"代1"}, buildRewardHistory(ALL_RECORDS))');
for (const expected of ['くわしく', '+4,000玉', '¥1,500', '¥10,000', '2台']) {
  assert.ok(detailHtml.includes(expected), `くわしくに ${expected} が出る`);
}
assert.ok(!detailHtml.includes('openPayConfirm('), 'くわしくは支払いボタンを含まない');

// 貯玉の詳細の開閉は精算を描き直しても保つ
call("stockDetailsOpen = true; applyStockDetailsOpen(); renderSettle();");
assert.equal(el('stock-details').open, true, '貯玉の詳細を開いたまま');
call("stockDetailsOpen = false; stockDetailsToggle(true); renderSettle();");
assert.equal(el('stock-details').open, true, '開閉の状態を描き直しでも保つ');

// =============================================
// 3. マスタ：検索・メーカー絞り込み後も元の配列の位置で編集・削除
// =============================================
call(`MASTERS = {
  shops: [],
  kishus: [
    { name: '機種A', maker: 'SANKYO', hatsua: 1, heiren: 1, heikin: 1 },
    { name: '機種B', maker: 'SanseiR&D', hatsua: 1, heiren: 1, heikin: 1 },
    { name: '機種C', maker: '', hatsua: 1, heiren: 1, heikin: 1 },
    { name: '機種D', maker: 'その他', hatsua: 1, heiren: 1, heikin: 1 },
    { name: '別名A', maker: '未知', hatsua: 1, heiren: 1, heikin: 1 },
  ],
  uchis: [],
};
kishuSearchTerm = ''; kishuMakerFilter = new Set(); renderKishuList();`);
const makerFilterHtml = el('set-kishu-maker-filter').innerHTML;
assert.ok(makerFilterHtml.includes('aria-pressed="false"') && makerFilterHtml.includes('Sansei</button>'), 'メーカーはボタンとaria-pressed、Sansei表示');
assert.ok(!makerFilterHtml.includes('>SanseiR&D<'), 'SanseiR&Dは表示だけSansei');
assert.ok(makerFilterHtml.includes('>未設定<') && makerFilterHtml.includes('>その他<') && makerFilterHtml.includes('>未知<'), '未設定やその他のメーカーも選べる');
assert.ok(html.includes('.maker-filter-row{display:flex;gap:6px 4px;flex-wrap:wrap;margin-top:8px;}'), 'メーカーは横並びで折り返す');
let kishuListHtml = el('set-kishu-list').innerHTML;
for (let i = 0; i < 5; i++) {
  assert.ok(kishuListHtml.includes(`editKishu(${i})`) && kishuListHtml.includes(`deleteKishu(${i})`), `全件の編集・削除（${i}）`);
}

// 機種名で検索してから編集・削除しても、元の配列の位置（1）を指す
call("onKishuSearch('機種B');");
kishuListHtml = el('set-kishu-list').innerHTML;
assert.ok(kishuListHtml.includes('editKishu(1)') && kishuListHtml.includes('deleteKishu(1)'));
assert.ok(!kishuListHtml.includes('editKishu(0)') && !kishuListHtml.includes('editKishu(2)'));

// 登録していない候補も同じ一覧に出し、登録済みと同じ名前は二重に出さない
call(`onKishuSearch(''); CANDIDATES = [{ id: 'c1', name: '候補だけの台', maker: 'SANKYO' }, { id: 'c2', name: '機種B', maker: 'SanseiR&D' }].map(c => ({ hatsua: 319, heiren: 3, balls: 4000, total1R: 9, border: 17, jikan: 200, intro: '2026-01-01', rounds: [], judge: '', note: '', hint: '', ...c })); renderKishuList();`);
kishuListHtml = el('set-kishu-list').innerHTML;
assert.ok(kishuListHtml.includes('全6台（登録済み5・未登録1）') && kishuListHtml.includes("registerCandidate('c1')") && !kishuListHtml.includes("registerCandidate('c2')"));
assert.ok(kishuListHtml.includes('editKishu(4)'), '登録済みの編集はそのまま');
call('CANDIDATES = []; renderKishuList();');

// メーカーを複数選べる・何も選ばなければ全部
call("onKishuSearch(''); toggleKishuMaker(encodeActionArg('SanseiR&D'));");
kishuListHtml = el('set-kishu-list').innerHTML;
assert.ok(kishuListHtml.includes('editKishu(1)') && !kishuListHtml.includes('editKishu(0)'));
assert.ok(el('set-kishu-maker-filter').innerHTML.includes('aria-pressed="true"'));
call("toggleKishuMaker(encodeActionArg('SANKYO'));");
kishuListHtml = el('set-kishu-list').innerHTML;
assert.ok(kishuListHtml.includes('editKishu(0)') && kishuListHtml.includes('editKishu(1)'), '複数選択で両方出る');
call("toggleKishuMaker(encodeActionArg('SANKYO')); toggleKishuMaker(encodeActionArg('SanseiR&D'));");
kishuListHtml = el('set-kishu-list').innerHTML;
assert.ok(kishuListHtml.includes('editKishu(0)') && kishuListHtml.includes('editKishu(4)'), '何も選ばなければ全部');
assert.ok(!el('set-kishu-maker-filter').innerHTML.includes('aria-pressed="true"'));
call("toggleKishuMaker(encodeActionArg(''));");
assert.ok(el('set-kishu-list').innerHTML.includes('editKishu(2)'), '未設定の機種を探せる');
call("toggleKishuMaker(encodeActionArg('その他'));");
assert.ok(el('set-kishu-list').innerHTML.includes('editKishu(3)'), 'その他の機種を探せる');

// =============================================
// 4. マスタ：保存失敗で入力欄と内容を残す・キャンセルで閉じる
// =============================================
(async () => {
  call(`currentTab = 'master';`);
  el('set-kishu-form').hidden = true;
  call('newKishu();');
  assert.equal(el('set-kishu-form').hidden, false, '＋追加で入力欄を出す');
  el('kishu-name').value = '残す機種';
  el('kishu-maker').value = 'SANKYO';
  el('r-count-0').value = '10';
  el('r-balls-0').value = '1500';
  call("postChange = () => Promise.reject(new Error('失敗')); saveCache = () => {};");
  await call('saveKishu()');
  assert.equal(el('set-kishu-form').hidden, false, '保存失敗でも入力欄を残す');
  assert.equal(el('kishu-name').value, '残す機種', '保存失敗でも機種名を残す');
  assert.equal(el('r-count-0').value, '10', '保存失敗でもラウンドを残す');
  assert.ok(el('kishu-save-status').textContent.includes('入力は残して'));
  call("cancelSetEdit('kishu');");
  assert.equal(el('set-kishu-form').hidden, true, 'キャンセルで閉じる');
  assert.equal(el('kishu-name').value, '', 'キャンセルで入力をクリア');

  for (const type of ['shop', 'uchi']) {
    const formId = 'set-' + type + '-form';
    el(formId).hidden = true;
    call(type === 'shop' ? 'newShop();' : 'newUchi();');
    assert.equal(el(formId).hidden, false, `${type} も＋追加で入力欄を出す`);
    call(`cancelSetEdit('${type}');`);
    assert.equal(el(formId).hidden, true, `${type} もキャンセルで閉じる`);
  }

  // =============================================
  // 5. 設定：下のタブを隠す・閉じたら画面とスクロール位置へ戻る・Escape
  // =============================================
  call("refreshHoshuStatus = () => {}; currentTab = 'master'; window.scrollY = 321;");
  call('openSettings();');
  assert.ok(el('tab-hoshu').classList.contains('show'), '設定を開く');
  assert.ok(documentObj.body.classList.contains('settings-open'), '設定中は下のタブを隠すクラス');
  assert.equal(call('currentTab'), 'master', '設定を開いても元の画面');
  call('closeSettings();');
  assert.ok(!el('tab-hoshu').classList.contains('show'), '設定を閉じる');
  assert.ok(!documentObj.body.classList.contains('settings-open'));
  assert.equal(call('currentTab'), 'master', '閉じたら元の画面のまま');
  const scrollCalls = windowObj._scrollCalls;
  assert.deepEqual(scrollCalls[scrollCalls.length - 1], [0, 321], '閉じたら元のスクロール位置へ戻る');

  call('openSettings();');
  const keydowns = listeners.keydown || [];
  assert.ok(keydowns.length > 0, 'Escapeのキーリスナーがある');
  keydowns.forEach(fn => fn({ key: 'Escape' }));
  assert.ok(!el('tab-hoshu').classList.contains('show'), 'Escapeで閉じる');

  // =============================================
  // 6. stock/master の導線と、精算を開いたときの読み込み
  // =============================================
  let payLoads = 0, stockLoads = 0;
  call(`refreshHoshuStatus = () => {};
    loadPayStore = () => { __pay = (__pay || 0) + 1; };
    stockLoad = () => { __stock = (__stock || 0) + 1; };
    stockDetailsOpen = false; applyStockDetailsOpen();
    currentTab = 'home';`);
  context.__pay = 0; context.__stock = 0;
  call("switchTab('stock');");
  assert.equal(call('currentTab'), 'settle', "switchTab('stock') は精算タブを開く");
  assert.equal(call('stockDetailsOpen'), true, 'switchTab stock で貯玉の詳細を開く');
  assert.equal(el('stock-details').open, true);
  assert.ok(el('tab-settle').classList.contains('active'));
  assert.ok(el('nav-settle').classList.contains('active'));
  assert.ok(!el('tab-stock').classList.contains('active'), '貯玉をタブとして開かない');
  assert.equal(context.__pay, 1, '精算を開くと支払状況を読み込む');
  assert.equal(context.__stock, 1, '精算を開くと貯玉も読み込む');
  const beforePay = context.__pay, beforeStock = context.__stock;
  call('ensureSettleData();');
  assert.equal(context.__pay, beforePay + 1, 'ensureSettleData でも支払状況を読み込む');
  assert.equal(context.__stock, beforeStock + 1, 'ensureSettleData でも貯玉を読み込む');

  call("switchTab('master');");
  assert.equal(call('currentTab'), 'master');
  assert.ok(el('tab-master').classList.contains('active'));
  assert.ok(el('nav-master').classList.contains('active'));
  assert.equal(el('header-title').textContent, 'マスタ');
  assert.ok(!el('tab-settle').classList.contains('active'));

  console.log('PASS: 精算の月まとめ・くわしく、マスタ検索と編集対象、保存失敗、設定とタブ、stock/masterの導線');
})().catch(error => { console.error(error); process.exitCode = 1; });
