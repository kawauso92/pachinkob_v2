// 回収状況は貯玉台帳の換金行ごとに記録し、報酬とは相殺しない。
function cashMeta(row) {
 if(row.type!=='換金'||!row.memo?.startsWith('CASH1:'))return null
 try{
   const m=JSON.parse(row.memo.slice(6))
   return typeof m.uchi==='string'&&Number.isSafeInteger(m.extra)&&typeof m.paid==='boolean'?m:null
 }catch{return null}
}
function cashDescription(row) {
 const m=cashMeta(row)
 return !m?row.memo:[m.uchi,'手数料 '+m.fee+'円','持ち帰り '+(m.extra-m.fee)+'円','請求 '+m.extra+'円',m.paid?'回収済':'未回収'].join(' ／ ')
}
function renderCashClaims(){
 const area=document.getElementById('cash-claims')
 const groups=new Map()
 for(const row of stockRows){
   const m=cashMeta(row)
   if(!m||row.status!=='有効'||!m.extra)continue
   if(!groups.has(m.uchi))groups.set(m.uchi,[])
   groups.get(m.uchi).push({row,m})
 }
 area.hidden=!groups.size
 area.replaceChildren()
 for(const [name,items] of groups){
   const title=document.createElement('div')
   title.className='stock-title'
   const due=items.filter(x=>!x.m.paid).reduce((s,x)=>s+x.m.extra,0)
   title.textContent=name+'　未回収 '+due.toLocaleString('ja-JP')+'円'
   area.append(title)
   const paid=document.createElement('details')
   const summary=document.createElement('summary')
   summary.textContent='回収済み '+items.filter(x=>x.m.paid).length+'件'
   paid.append(summary)
   for(const {row,m} of items.reverse()){
     const div=document.createElement('div'),text=document.createElement('span'),btn=document.createElement('button')
     div.className='stock-row'
     text.textContent=row.date+' '+row.registeredAt.slice(11,16)+'　'+row.shop+' ／ '+row.card+'　'+m.extra+'円'
     btn.className='event-add-btn';btn.style.flexShrink='0'
     btn.textContent=m.paid?'未回収に戻す':'回収済にする'
     btn.onclick=()=>showConfirm(name+'　'+text.textContent+'\n'+btn.textContent+'？',async()=>{
       btn.disabled=true
       try{
         await stockApi(GAS_URL,{method:'POST',redirect:'follow',headers:{'Content-Type':'text/plain'},body:JSON.stringify({action:'cashPaid',id:row.id,version:m.version,paid:!m.paid})})
       }catch(error){alert('回収状態を確認してください。'+error.message)}
       finally{await stockReload();btn.disabled=false}
     })
     div.append(text,btn)
     ;(m.paid?paid:area).append(div)
   }
   if(paid.children.length>1)area.append(paid)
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
