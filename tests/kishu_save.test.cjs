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
// --- 機種候補（大リスト）：表の1行の読み取り、新台の判定、登録する形 ---
const candStart = '// ==== 機種候補（大リスト）の純関数（ここから）', candEnd = '// ==== 機種候補（大リスト）の純関数（ここまで）';
const cand = new Function(html.slice(html.indexOf(candStart), html.indexOf(candEnd)) + `
  return { parseCandidate, parseCandidates, candidateStage, sortCandidates, candidateToKishu, kishuDoubt, kishuCheckCode, CHECKED_KISHU, UNSURE_KISHU };`)();
const sheetRow = (over = {}) => ({ '機種ID': 1, '正式名': 'テスト機', 'メーカー': '京楽', '導入日': '2026-12-01', '初当たり': 319.7, '平均連': 4,
  '1Rトータル': 9.5, '総出玉(初当たり1回)': 4800, 'ラウンド内訳(JSON)': [[420, 3], [1400, 10]], '時間効率(仮)': 220, '判定': '一致', ...over });
const one = cand.parseCandidate(sheetRow());
assert.deepEqual(cand.candidateToKishu(one), { name: 'テスト機', maker: '京楽', heikin: 1200, total: 79.925, total1R: 9.5, jikan: 220,
  hatsua: 319.7, heiren: 4, rounds: [{ balls: 420, name: '3R' }, { balls: 1400, name: '10R' }] });
assert.equal(one.border.toFixed(2), (250 * 319.7 / 4800).toFixed(2));
assert.equal(cand.parseCandidates([sheetRow(), sheetRow({ '平均連': '' }), sheetRow({ '正式名': '' }), null]).length, 1, '計算に使えない行は出さない');
const stage = intro => cand.candidateStage({ intro }, '2026-12-25');
assert.deepEqual(['2026-12-26', '2026-12-25', '2026-11-25', '2026-11-24', ''].map(stage), ['soon', 'new', 'new', '', '']);
const doubtful = cand.parseCandidate(sheetRow({ '判定': '要確認' }));
const doubtKishu = cand.candidateToKishu(doubtful), sameKishu = cand.candidateToKishu(one);
assert.match(cand.kishuDoubt(doubtKishu, [doubtful]), /仮の値/);
assert.equal(cand.kishuDoubt(sameKishu, [one]), '');
assert.match(cand.kishuDoubt({ ...sameKishu, heikin: sameKishu.heikin * 0.97, total1R: sameKishu.total1R * 1.03 }, [one]), /ボーダーが\d+\.\d%ちがう/);
assert.equal(cand.kishuDoubt({ ...sameKishu, heikin: sameKishu.heikin * 0.97 }, [one]), '', '出玉の見積もりだけの差には付けない');
assert.equal(cand.kishuDoubt({ name: '候補に無い', total1R: 9 }, [one]), '');
cand.UNSURE_KISHU.add(cand.kishuCheckCode(sameKishu));
assert.match(cand.kishuDoubt(sameKishu, [one]), /公表されていない/, '差が無くても印を残す');
cand.UNSURE_KISHU.delete(cand.kishuCheckCode(sameKishu));
cand.CHECKED_KISHU.add(cand.kishuCheckCode(doubtKishu));
assert.equal(cand.kishuDoubt(doubtKishu, [doubtful]), '', '裏どり済みなら付けない');
assert.notEqual(cand.kishuDoubt({ ...doubtKishu, total1R: doubtKishu.total1R + 0.01 }, [doubtful]), '', '値を変えたらまた付く');

// 出玉の見積もりだけの差は「ちがう台」に入れない
const large = (hatsua,heikin,heiren,total1R) => { context.k={hatsua,heikin,heiren,total1R}; return run("candidateDiff({border:16.65,total1R:9.32},k)").large; };
assert.equal(large(319.7,1370,3.42,9.35),false);
assert.equal(large(319.7,1150,4.05,9.6),true);
assert.equal(run('candidateDiff({border:16},undefined)'),null);
const writes = [], cache = [];
context.saveCache = data => cache.push(data.kishus.length);
let server = [{name:'試し打ち'}]; // シートにある機種一覧
const readMasters = async()=>({ok:true,json:async()=>({success:true,kishus:server})});
context.gasFetch = (url,opt) => /action=masters/.test(url) ? readMasters() : new Promise(resolve=>{
  const data=JSON.parse(opt.body).data;
  writes.push({data,finish:success=>{if(success&&Array.isArray(data)&&data.some(k=>k.name==='テスト機'))server=data;resolve({ok:true,json:async()=>({success})})}});
});
const tick = () => new Promise(resolve=>setImmediate(resolve)); // 保存前の読み直しを待つ
run('MASTERS.kishus=ensureTrialKishuMasters([])');
(async()=>{
  field('kishu-name').value='テスト機';
  field('r-count-0').value='10';
  const first=run('saveKishu()'), second=run('saveKishu()');
  await tick();
  assert.deepEqual(writes.map(w=>w.data.length),[2]);
  assert.equal(run('MASTERS.kishus.length'),1);
  assert.equal(field('kishu-save').disabled,true);
  writes[0].finish(false);
  await Promise.all([first,second]);
  assert.equal(field('kishu-name').value,'テスト機');
  assert.equal(field('r-count-0').value,'10');
  assert.equal(field('kishu-save').disabled,false);
  assert.equal(run('MASTERS.kishus.length'),1);
  assert.deepEqual(cache,[]);
  const retry=run('saveKishu()');
  await tick();
  writes[1].finish(true);
  await retry;
  assert.equal(field('kishu-name').value,'');
  assert.match(field('kishu-save-status').textContent,/テスト機.*保存しました/);
  assert.deepEqual(cache,[2]);
  field('kishu-name').value='テスト機';
  await run('saveKishu()');
  assert.equal(writes.length,2);
  const edit=run('editingKishuIdx=0;saveKishu()');
  await tick();
  writes[2].finish(true);
  await edit;
  assert.deepEqual(cache,[2,2]);
  // App Aで台が増えていたら、送らずに読み直す。編集中の台は新しい位置へ移し、次の保存は通る。
  server=[{name:'App Aで足した台'},...server];
  field('kishu-name').value='テスト機';
  field('kishu-heikin').value='1200';
  await run('editingKishuIdx=0;saveKishu()');
  assert.equal(writes.length,3,'古い一覧で上書きしない');
  assert.match(field('write-status').textContent,/読み直しました/);
  assert.equal(run('MASTERS.kishus[0].name'),'App Aで足した台');
  assert.equal(run('MASTERS.kishus[editingKishuIdx].name'),'テスト機');
  const again=run('saveKishu()');
  await tick();
  assert.deepEqual(Array.from(writes[3].data,k=>k.name).sort(),['App Aで足した台','テスト機','試し打ち'].sort());
  writes[3].finish(true);
  await again;
  // 一覧を読めないときは保存しない
  const keep=server;server=[];
  field('kishu-name').value='別の台';
  await run('editingKishuIdx=null;saveKishu()');
  assert.equal(writes.length,4);
  assert.equal(run('MASTERS.kishus.length'),3);
  server=keep;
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
