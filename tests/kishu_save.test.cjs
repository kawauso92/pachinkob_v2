// 通信中の連打、失敗後の再試行を仮のマスタで検証する。
const assert = require('node:assert/strict');
const vm = require('node:vm');
const html = require('node:fs').readFileSync(require.resolve('../index.html'),'utf8');
const fields = {};
const field = id => fields[id] ??= {style:{},value:'',textContent:'',setAttribute(){}};
const context = vm.createContext({
  window:{addEventListener(){}},document:{getElementById:field,addEventListener(){},querySelectorAll:()=>[]},
  localStorage:{getItem:()=>null},alert(){},console,setTimeout(){}
});
const run = s => vm.runInContext(s,context);
run(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
const writes = [], cache = [];
context.saveCache = data => cache.push(data.kishus.length);
context.gasFetch = (_,opt) => new Promise(resolve=>{
  writes.push({data:JSON.parse(opt.body).data,finish:success=>resolve({ok:true,json:async()=>({success})})});
});
(async()=>{
  field('kishu-name').value='テスト機';
  field('r-count-0').value='10';
  const first=run('saveKishu()'), second=run('saveKishu()');
  assert.deepEqual(writes.map(w=>w.data.length),[1]);
  assert.equal(run('MASTERS.kishus.length'),0);
  assert.equal(field('kishu-save').disabled,true);
  writes[0].finish(false);
  await Promise.all([first,second]);
  assert.equal(field('kishu-name').value,'テスト機');
  assert.equal(field('r-count-0').value,'10');
  assert.equal(field('kishu-save').disabled,false);
  assert.equal(run('MASTERS.kishus.length'),0);
  assert.deepEqual(cache,[]);
  const retry=run('saveKishu()');
  writes[1].finish(true);
  await retry;
  assert.equal(field('kishu-name').value,'');
  assert.match(field('kishu-save-status').textContent,/テスト機.*保存しました/);
  assert.deepEqual(cache,[1]);
  field('kishu-name').value='テスト機';
  await run('saveKishu()');
  assert.equal(writes.length,2);
  const edit=run('editingKishuIdx=0;saveKishu()');
  writes[2].finish(true);
  await edit;
  assert.deepEqual(cache,[1,1]);
  // 同じ通信待ちの間に再度押しても、送信は1回だけ。
  context.saveCache=()=>{};
  context.renderUchiList=context.renderShopList=context.showRealRate=()=>{};
  context.closeEventModal=context.loadEventData=()=>{};
  context.getUniqueAutoEventNames=()=>['テスト'];
  context.stockLoad=context.loadPayStore=context.stockReload=context.renderSettle=context.renderHome=()=>{};
  context.window.confirm=()=>true;
  const send=()=>context.gasFetch('',{body:'{}'});
  context.window.payStore={set:send};
  context.cashUpdateClaims=context.persistShopList=send;
  async function twice(code,area,success=true){
    const count=writes.length;
    const a=run(code), b=run(code);
    assert.equal(writes.length,count+1,code);
    assert.equal(field(area).inert,true,code);
    assert.match(field('write-status').textContent,/中…/);
    writes[count].finish(success);
    await Promise.all([a,b]);
    assert.equal(field(area).inert,false,code);
    assert.equal(field('write-status').className,success?'done':'failed',code);
  }
  field('uchi-name').value='テスト';
  await twice('saveUchi()','set-uchi',false);
  assert.equal(field('uchi-name').value,'テスト');
  assert.equal(run('MASTERS.uchis.length'),0);
  await twice('saveUchi()','set-uchi');
  assert.equal(run('MASTERS.uchis.length'),1);
  field('shop-name').value='店';
  field('shop-kokan').value='28';
  await twice('saveShop()','set-shop');
  for(const key of ['date','store','name'])field('event-modal-'+key).value='テスト';
  await twice('saveManualEvent()','eventModal');
  field('event-note-input-0').value='説明';
  await twice('saveEventNoteByIndex(0)','set-event-note');
  assert.equal(run("EVENT_NOTES['テスト']"),'説明');
  await twice('setRewardPaid(1,2,500,true)','tab-settle');
  await twice('cashClaimRun([1],true)','appSheet');
  run('stockRows=[{id:1,status:"有効"}]');
  await twice('stockVoid(0)','tab-stock');
  context.showConfirm=(_,callback)=>{context.confirmRedeem=callback};
  context.openSheet=()=>{};
  field('redeem-amount').value='10000';
  for(let i=0;i<2;i++){
    await run('stockRedeem={shop:"店",card:"自分",rate:28,feePct:2,balance:10000};submitRedeem()');
    await twice('confirmRedeem()','tab-stock');
    assert.equal(field('appSheet').inert,false);
  }
})().catch(e=>{console.error(e);process.exitCode=1});
