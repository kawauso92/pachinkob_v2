// 回収状況は貯玉台帳の換金行ごとに記録し、報酬とは相殺しない。
// 精算タブでは全履歴の台帳（stockRows）から有効なCASH1行をすべて使う。
function cashMeta(row) {
 if(!row||row.type!=='換金'||typeof row.memo!=='string'||!row.memo.startsWith('CASH1:'))return null
 try{
   const m=JSON.parse(row.memo.slice(6))
   return m&&typeof m.uchi==='string'&&Number.isSafeInteger(m.extra)&&typeof m.paid==='boolean'?m:null
 }catch{return null}
}
function cashDescription(row) {
 const m=cashMeta(row)
 return !m?(row&&row.memo?row.memo:''):[m.uchi,'手数料 '+m.fee+'円','持ち帰り '+(m.extra-m.fee)+'円','請求 '+m.extra+'円',m.paid?'回収済':'未回収'].join(' ／ ')
}
// 全履歴から途中換金の請求を拾う（取消行・請求0は除く）
function collectCashClaims(rows){
 const out=[]
 ;(Array.isArray(rows)?rows:[]).forEach(row=>{
   if(!row||row.status!=='有効')return
   const m=cashMeta(row)
   if(!m||!m.extra)return
   out.push({row,m,id:row.id!=null?row.id:row.rowNumber,date:String(row.date||'').slice(0,10),uchi:m.uchi,extra:Number(m.extra),fee:Number(m.fee)||0,paid:!!m.paid,shop:row.shop||'',card:row.card||''})
 })
 return out
}
// 日付×打ち手でまとめる
function cashClaimsByDay(rows){
 const map=new Map()
 collectCashClaims(rows).forEach(item=>{
   const key=item.date+'\u0001'+item.uchi
   if(!map.has(key))map.set(key,{date:item.date,uchi:item.uchi,claims:[],unpaid:0,total:0})
   const g=map.get(key)
   g.claims.push(item)
   g.total+=item.extra
   if(!item.paid)g.unpaid+=item.extra
 })
 return [...map.values()]
}
// 個別・まとめての回収／取消。失敗時は例外を投げる（呼び出し側で再読込）
async function cashSetClaimsPaid(ids,paid,rows){
 const items=collectCashClaims(rows!==undefined?rows:stockRows)
 for(const id of ids){
   const item=items.find(x=>String(x.id)===String(id))
   if(!item)throw new Error('請求が見つかりません')
   await stockApi(GAS_URL,{method:'POST',redirect:'follow',headers:{'Content-Type':'text/plain'},body:JSON.stringify({action:'cashPaid',id:item.row.id,version:item.m.version,paid:!!paid})})
 }
}
async function cashUpdateAndReload(ids,paid){
 try{
   await cashSetClaimsPaid(ids,paid)
 }catch(error){
   alert('回収状態を確認してください。'+(error&&error.message?error.message:''))
 }finally{
   await stockReload()
   if(typeof renderSettle==='function')renderSettle()
 }
}
// 旧・貯玉タブ内の請求表示（#cash-claims がある場合のみ）。精算タブでは index.html 側で描画する。
function renderCashClaims(){
 const area=document.getElementById('cash-claims')
 if(!area)return
 const groups=cashClaimsByDay(stockRows)
 area.hidden=!groups.length
 area.replaceChildren()
 for(const group of groups){
   const name=group.uchi
   const title=document.createElement('div')
   title.className='stock-title'
   title.textContent=name+'　未回収 '+group.unpaid.toLocaleString('ja-JP')+'円'
   area.append(title)
   for(const item of group.claims.slice().reverse()){
     const div=document.createElement('div'),text=document.createElement('span'),btn=document.createElement('button')
     div.className='stock-row'
     const time=item.row.registeredAt?String(item.row.registeredAt).slice(11,16):''
     text.textContent=item.date+' '+time+'　'+item.shop+' ／ '+item.card+'　'+item.extra+'円'
     btn.className='event-add-btn';btn.style.flexShrink='0'
     btn.textContent=item.paid?'未回収に戻す':'回収済にする'
     btn.onclick=()=>showConfirm(name+'　'+text.textContent+'\n'+btn.textContent+'？',async()=>{
       btn.disabled=true
       await cashUpdateAndReload([item.id],!item.paid)
       btn.disabled=false
     },{title:'回収状況の確認',ok:'保存',danger:false})
     div.append(text,btn)
     area.append(div)
   }
   const unpaid=group.claims.filter(c=>!c.paid).map(c=>c.id)
   const paid=group.claims.filter(c=>c.paid).map(c=>c.id)
   const batch=document.createElement('div')
   batch.className='stock-actions'
   if(unpaid.length>1){const b=document.createElement('button');b.textContent='この日の '+group.unpaid.toLocaleString('ja-JP')+'円をまとめて回収済みにする';b.onclick=()=>showConfirm(group.date+'　'+name+'　まとめて回収済みにしますか？',()=>cashUpdateAndReload(unpaid,true),{title:'回収状況の確認',ok:'回収済にする',danger:false});batch.append(b)}
   if(paid.length>1){const b=document.createElement('button');b.textContent='この日の回収をまとめて未回収に戻す';b.onclick=()=>showConfirm(group.date+'　'+name+'　まとめて未回収に戻しますか？',()=>cashUpdateAndReload(paid,false),{title:'回収状況の確認',ok:'未回収に戻す',danger:false});batch.append(b)}
   if(batch.children.length)area.append(batch)
 }
}
function showRealRate(){
 const shop=document.getElementById('shop-kokan'),fee=document.getElementById('shop-fee')
 document.getElementById('shop-effective').textContent=Number(shop.value)>0?'実質 '+(Number(shop.value)/(1-Number(fee.value)/100)).toFixed(3)+'玉 ／ 100円':''
}
async function persistShopList(shops){
 try{
   const result=await stockApi(GAS_URL+'?action=masters')
   if(result.cashVersion!==1&&shops.some(s=>Number(s.feePct)))throw Error('換金手数料に対応したサーバーに更新してください')
   if(JSON.stringify(result.shops.map(shopKey))!==JSON.stringify(MASTERS.shops.map(shopKey)))throw Error('他の変更があります。更新後にやり直してください')
   await stockApi(GAS_URL,{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify({action:'saveMaster',key:'shops',data:shops})})
   MASTERS.shops=result.cashVersion===1?shops:shops.map(({name,kokan})=>({name,kokan}))
   saveCache({...MASTERS,records:ALL_RECORDS})
   stockUpdateShops()
   return true
 }catch(error){alert('店マスタの保存結果を確認してください。'+error.message);return false}
}
function shopKey(s){return [s.name,Number(s.kokan),Number(s.feePct||0)]}
