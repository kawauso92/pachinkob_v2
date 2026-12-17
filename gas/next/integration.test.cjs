const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, 'Code.next.paste-ready.gs'), 'utf8');
assert.ok(source.includes("const APP_TOKEN_DEFAULT = '';"));
assert.ok(source.includes("const SPREADSHEET_ID = 'YOUR_SPREADSHEET_ID';"));
assert.ok(source.includes('公開リポジトリのためIDは載せない'));
const values = [Array(12).fill('')];
const records = [];
let opened = 0, locked = false, lockCount = 0, sequence = 0, failStockAppend = false;
const recordSheet = {
  getLastRow: () => records.length + 1,
  appendRow: row => { assert.equal(locked, true); records.push(row); },
  deleteRow: row => { assert.equal(locked, true); records.splice(row - 2, 1); },
  getMaxColumns:()=>26,getRange: () => ({setNumberFormat(){},getValues:()=>records.map(r=>[r[24]])}),
};
const sheet = {
  getLastRow: () => values.length,
  getRange(row, column, height = 1, width = 1) {
    return {
      getValues: () => values.slice(row - 1, row - 1 + height).map(item => item.slice(column - 1, column - 1 + width)),
      setValues: update => {
        assert.equal(locked, true);
        if (failStockAppend && column === 1 && row > 1) { failStockAppend = false; throw new Error('台帳書込失敗'); }
        update.forEach((item, index) => {
          while (values.length < row + index) values.push(Array(12).fill(''));
          item.forEach((value, offset) => { values[row + index - 1][column + offset - 1] = value; });
        });
      },
    };
  },
};
const context = vm.createContext({
  SpreadsheetApp:{openById:() => { opened++; return {getSheetByName:name => name === '稼働記録' ? recordSheet : sheet}; }},
  PropertiesService:{getScriptProperties:() => ({getProperty:key => key === 'APP_TOKEN' ? 'test-token' : null})},
  LockService:{getScriptLock:() => ({waitLock(){ assert.equal(locked, false); locked = true; lockCount++; }, releaseLock(){ locked = false; }})},
  Utilities:{formatDate:() => '2026-10-08 12:00:00', getUuid:() => `test-id-${++sequence}`},
  ContentService:{MimeType:{JSON:'json'}, createTextOutput:value => ({value, setMimeType(){return this;}})},
});
vm.runInContext(source, context);
vm.runInContext("getMasters = () => ({shops:[{name:'A',kokan:28,feePct:2}]})", context);
vm.runInContext("calcHoshuDetail = () => ({final:0,koujo:0,rate:0,avgKitai:0}); timeToSerial = () => 0", context);
const post = (token, data) => JSON.parse(context.doPost({postData:{contents:JSON.stringify({...data, token})}}).value);
const get = (token, action) => JSON.parse(context.doGet({parameter:{token, action}}).value);

assert.equal(post('wrong', {action:'addStockEntry'}).error, 'unauthorized');
assert.equal(get('wrong', 'stockLedger').error, 'unauthorized');
assert.equal(opened, 0);
assert.equal(lockCount, 0);
assert.equal(post('test-token', {action:'addStockEntry', date:'2026-10-08', shop:'A', card:'自分', type:'手動', balls:500}).success, true);
assert.equal(get('test-token', 'stockBalances').balances[0].balance, 500);
assert.equal(get('test-token', 'stockLedger').rows.length, 1);
assert.equal(post('test-token', {action:'addStockEntry', date:'2026-10-08', shop:'A', card:'自分', type:'換金', amount:1550}).success, false);
assert.equal(lockCount, 4);
assert.equal(locked, false);
const work = {action:'submit', date:'2026-10-08', shop:'A', uchi:'自分', stockCard:'代1',
  stockStart:'1000', stockEnd:'800', stockRecoverRaw:'300', watashita:200, moratta:100, sagitama:50};
assert.equal(post('test-token', work).success, true);
assert.equal(records.length, 1);
assert.equal(records[0][14], 50);
assert.equal(values.at(-1)[4], '代1');
assert.equal(values.at(-1)[5], '稼働');
assert.equal(values.at(-1)[6], 100);
assert.equal(get('test-token', 'stockBalances').balances.find(item => item.card === '代1').balance, 1100);
assert.equal(values.at(-2)[5], '手動');
assert.equal(values.at(-2)[6], 1000);
assert.equal(values.at(-2)[8], '');
assert.equal(values.at(-1)[8], '');
const unchanged = JSON.stringify({values, records});
for (const stockStart of ['', '1.5', '1000']) {
  assert.equal(post('test-token', {...work, stockStart}).success, false);
  assert.equal(JSON.stringify({values, records}), unchanged);
}
// 台帳の項目を持たない旧クライアントの稼働送信は維持する。
assert.equal(post('test-token', {action:'submit', date:work.date, shop:'A', uchi:'自分'}).success, true);
assert.equal(records.length, 2);
failStockAppend = true;
assert.equal(post('test-token', {...work, stockStart:'1100'}).success, false);
assert.equal(records.length, 2);
assert.equal(values.length, 4);
assert.equal(locked, false);
// 新規カードの初回登録も台帳書込失敗時に稼働記録を残さない。
failStockAppend = true;
assert.equal(post('test-token', {...work, stockCard:'新規'}).success, false);
assert.equal(records.length, 2);
assert.equal(values.length, 4);
assert.equal(post('test-token', {...work, stockStart:'1100', stockEnd:'', choTamaInvest:400}).success, true);
assert.equal(values.at(-1)[6], -100);
assert.equal(post('test-token', {...work, stockStart:'1000', stockEnd:'', choTamaInvest:''}).success, true);
assert.equal(values.at(-1)[6], 300);
assert.equal(post('test-token', {...work, stockStart:'1300', stockEnd:'800', choTamaInvest:400}).success, true);
assert.equal(values.at(-1)[6], -200);
// 負残高の補正では過去の行をそのまま残す。
assert.equal(post('test-token', {action:'addStockEntry', date:work.date, shop:'A', card:'負残高', type:'手動', balls:-2400}).success, true);
const history = JSON.stringify(values);
const recordCount = records.length;
assert.match(post('test-token', {...work, stockCard:'負残高'}).error, /棚卸し/);
assert.equal(JSON.stringify(values), history);
assert.equal(records.length, recordCount);
const oldRows = values.length;
assert.equal(post('test-token', {action:'addStockEntry', date:work.date, shop:'A', card:'負残高', type:'棚卸し', actualBalance:7350}).success, true);
assert.equal(JSON.stringify(values.slice(0, oldRows)), history);
assert.equal(values.at(-1)[6], 9750);
assert.equal(get('test-token', 'stockBalances').balances.find(item => item.card === '負残高').balance, 7350);
assert.equal(post('test-token', {...work, stockCard:'負残高', stockStart:'7350', stockEnd:'7000'}).success, true);
console.log('PASS: GAS認証、初回残高、同一ロック、失敗時の巻き戻し、負残高の棚卸し');
const send=data=>post('test-token',data)
const card='代2'
const txn={shop:'A',card,uchi:card,date:'2026-12-31',base:10000,extra:500,feePct:2,kokan:28}
const uid=()=>require('node:crypto').randomUUID()
const balance=()=>get('test-token','stockBalances').balances.find(x=>x.card===card).balance
assert.equal(send({...txn,action:'addStockEntry',type:'手動',balls:20000}).success,true)
const ids=[uid(),uid(),uid()]
for(const id of ids){
 const data={...txn,action:'cashAdd',id}
 assert.equal(post('wrong',data).success,false)
 assert.equal(send(data).success,true)
 assert.equal(send(data).success,true)
 assert.equal(send({action:'voidStockEntry',id}).success,false)
}
assert.equal(balance(),11180)
const historyRows=get('test-token','stockLedger').rows.filter(r=>r.card===card&&r.type==='換金')
assert.equal(historyRows.length,3)
assert.equal(historyRows.reduce((sum,r)=>sum+JSON.parse(r.memo.slice(6)).extra,0),1500)
assert.equal(send({action:'cashPaid',id:ids[0],version:1,paid:true}).success,true)
assert.equal(send({action:'cashEdit',id:ids[0],version:2,base:5000,extra:500}).success,false)
assert.equal(balance(),11180)
const input={...work,submitId:uid(),nominalRate:28,feePct:2,stockCard:card,stockStart:'11180',stockEnd:'6180',stockRecoverRaw:'0'}
assert.equal(send({...input,feePct:0}).success,false)
assert.equal(send(input).success,true)
assert.equal(send(input).duplicate,true)
assert.equal(balance(),6180)
assert.equal(send({...txn,action:'addStockEntry',type:'換金',amount:10500}).success,true)
assert.equal(balance(),3240)
const shopData=[['店名','換金率',''],['大阪A',28,'']]
let feeFormat='General'
const shopSheet={getLastRow:()=>shopData.length,getRange:(row,col,n,w)=>({getNumberFormats:()=>Array.from({length:n},()=>['','',feeFormat]),getValues:()=>shopData.slice(row-1,row+n-1).map(r=>r.slice(col-1,col+w-1)),setValues:x=>shopData.splice(0,shopData.length,...x)})}
assert.equal(context.cashShopRows(shopSheet)[0].feePct,0)
context.cashSaveShops(shopSheet,[{name:'大阪A',kokan:28,feePct:2}])
assert.equal(context.cashShopRows(shopSheet)[0].feePct,2)
context.cashSaveShops(shopSheet,[{name:'大阪A',kokan:28}])
assert.equal(context.cashShopRows(shopSheet)[0].feePct,2)
console.log('PASS: 3回換金・再送・回収・稼働送信・500円単位・手数料設定と旧版の互換性')
// 既存の未設定店が別店舗の手数料変更を妨げないこと。
for(const missing of [0,'','0']){
  shopData.splice(2,1,['未設定',missing,''])
  const shops=[{name:'大阪A',kokan:28,feePct:2},{name:'未設定',kokan:missing,feePct:0}]
  context.cashSaveShops(shopSheet,shops)
  assert.equal(shopData[1][2],2)
  assert.equal(shopData[2][1],missing)
  for(const change of [{name:'新規'},{feePct:2},{kokan:-1},{kokan:'abc'}]){
    assert.throws(()=>context.cashSaveShops(shopSheet,[shops[0],{...shops[1],...change}]),/未設定|新規/)
  }
  assert.throws(()=>context.cashSaveShops(shopSheet,[{...shops[0],kokan:0}]),/大阪A/)
}
console.log('PASS: 未設定店の保持・不正な新規登録と変更の拒否')
// 途中換金は通常の台帳操作から取り消せない。IDの前後に空白がある場合も同様。
const saved=JSON.stringify(values)
assert.equal(send({action:'voidStockEntry',id:' '+ids[0]+' '}).success,false)
assert.equal(JSON.stringify(values),saved)
// 通信切断後に店設定が変わっても、同一受付番号の再送は既存の結果を返す。
vm.runInContext("getMasters = () => ({shops:[{name:'A',kokan:30,feePct:0}]})",context)
assert.equal(send(input).duplicate,true)
assert.equal(send({...input,submitId:uid()}).success,false)
assert.equal(send({...txn,action:'cashAdd',id:ids[1]}).success,true)
assert.equal(send({...txn,action:'cashAdd',id:uid()}).success,false)
assert.equal(JSON.stringify(values),saved)
console.log('PASS: 通常取消の防止・店舗条件変更後の再送と新規の区別')
// シートで2%と入力したセルの内部値、文字列、アプリ保存値の互換性。
for(const fee of [0.02,'2%',2]){
  shopData[1][2]=fee
  assert.equal(context.cashShopRows(shopSheet)[0].feePct,2)
}
feeFormat='0%'
context.cashSaveShops(shopSheet,context.cashShopRows(shopSheet))
assert.equal(shopData[1][2],0.02)
assert.equal(context.cashShopRows(shopSheet)[0].feePct,2)
console.log('PASS: 手数料のパーセント書式での保存と再読込')
