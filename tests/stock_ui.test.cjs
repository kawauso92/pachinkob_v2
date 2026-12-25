const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const context = vm.createContext({window:{addEventListener(){}}, document:{addEventListener(){},getElementById(){return {}},querySelectorAll(){return []}}, console, setTimeout(){}});
vm.runInContext(script, context);
const call = expression => vm.runInContext(expression, context);

assert.ok(!html.includes('id="nav-stock"'), '貯玉タブはない');
assert.ok(html.includes('id="tab-stock"'), '貯玉の中身は精算タブの折りたたみ内にある');
assert.ok(html.includes('id="stock-details"') && html.includes('>店・カード別、換金、貯玉の記録</summary>'), '貯玉の詳細は折りたたみ');
// 下部ナビは appa と同じ線のアイコン（絵文字は使わない）
assert.ok(/id="nav-settle"[^>]*><svg class="icon"[\s\S]*?<div>精算<\/div>/.test(html), '精算タブは線のアイコンと日本語ラベル');
assert.ok(!/\p{Extended_Pictographic}/u.test(html), '絵文字を使わない');
assert.equal(call('stockRedemptionPreview(3000, 28)'), 840);
assert.equal(call('stockRedemptionPreview(1000, 27.78)'), 278);
assert.equal(call('stockRedemptionPreview(1000, 27.75)'), 278);
assert.equal(call('stockRedemptionPreview(10500, 28)'), 2940);
assert.throws(() => call('stockRedemptionPreview(1250, 28)'), /500/);
assert.throws(() => call('stockRedemptionPreview(1000, 0)'), /交換率/);
const gasContext = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../gas/StockLedger.gs'), 'utf8'), gasContext);
for (const amount of [1000, 3000, 10000]) {
  for (const rate of [5.6, 27.75, 27.78, 28]) {
    gasContext.amount = amount;
    gasContext.rate = rate;
    assert.equal(call(`stockRedemptionPreview(${amount}, ${rate})`), vm.runInContext('stockRedemptionBalls(amount, rate)', gasContext));
  }
}
context.input = {date:'2026-10-08', shop:'A', card:'自分', type:'手動', balls:'-250', memo:'補正'};
assert.equal(call('stockBuildRequest(input).balls'), -250);
assert.equal(call('stockBuildRequest(input).action'), 'addStockEntry');
console.log('PASS: 精算タブ内の貯玉、換金プレビュー、送信内容');

// 新規カード・移動先の候補は台帳が空でも打ち手設定から取得する。
const elements = new Map();
context.document.getElementById = id => {
  if (!elements.has(id)) elements.set(id, {value:'', innerHTML:''});
  return elements.get(id);
};
call("MASTERS.uchis = [{name:'自分'}, {name:'代1'}, '友達', {name:'ノリうち'}, {name:'自分'}]; stockRows = []; stockUpdateCards()");
assert.equal(elements.get('stock-card-options').innerHTML, '<option value="自分"></option><option value="代1"></option><option value="友達"></option>');
elements.get('stock-shop').value = 'A';
call("stockRows = [{shop:'A',card:'旧カード'}, {shop:'B',card:'別店'}]; MASTERS.uchis.push({name:'<追加>'}); stockUpdateCards()");
assert.ok(elements.get('stock-card-options').innerHTML.includes('value="&lt;追加&gt;"'));
assert.ok(elements.get('stock-card-options').innerHTML.includes('value="旧カード"'));
assert.ok(!elements.get('stock-card-options').innerHTML.includes('別店'));
console.log('PASS: 設定の打ち手を貯玉・移動先カード候補に反映');
