// 既存の認証、イベント収集、報酬確定コードを引き継ぐ。旧本番用ファイルは変更しない。
const fs=require('node:fs'),path=require('node:path')
const file=n=>path.join(__dirname,n)
let source=fs.readFileSync(file('../Code.events.paste-ready.gs'),'utf8').replaceAll('\r\n','\n')
function patch(from,to){
 const next=source.replace(from,to)
 if(source===next)throw Error('挿入位置が見つかりません '+from)
 source=next
}
patch(/const shopLast = shopSheet\.getLastRow\(\);[\s\S]+?: \[\];/,'const shops = cashShopRows(shopSheet);')
patch(/(if \(key === 'shops'\) \{\n    const sheet = ss.getSheetByName\('店マスタ'\);)[\s\S]*?\n  }/,'$1\n    cashSaveShops(sheet,arr);\n  }')
patch("if (data.action==='reconfirmHoshu')",`if (['cashAdd','cashEdit','cashVoid','cashPaid'].includes(data.action)) {
      return AutoHoshu.withLock(()=>res(cashHandle(data)));
    }
    if (data.action==='reconfirmHoshu')`)
patch("    if (data.action==='reconfirmHoshu') return res(AutoHoshu.run(data.date,true));",
`    if (data.action==='setPayment') return AutoHoshu.withLock(()=>res(paymentSet(data)));
    if (data.action==='reconfirmHoshu') return res(AutoHoshu.run(data.date,true));`)
patch("  if (e.parameter.action==='stockBalances') return res(AutoHoshu.withLock(stockGetBalances));",
`  if (e.parameter.action==='stockBalances') return res(AutoHoshu.withLock(stockGetBalances));
  if (e.parameter.action==='listPayments') {
    try { return res(AutoHoshu.withLock(paymentList)); }
    catch (error) { return res({success:false, error:error.message}); }
  }`)
patch('return {success:true, rows:stockReadRows(stockSheet())}', 'return {success:true, cashVersion:1, rows:stockReadRows(stockSheet())}')
patch('return {success: true, shops, kishus, uchis}', 'return {success: true, cashVersion:1, shops, kishus, uchis}')
patch("if (data.action === 'voidStockEntry') {",`if (String(data.memo||'').trim().startsWith('CASH1:')||rows.some(r=>r.id===String(data.id||'').trim()&&r.memo.startsWith('CASH1:'))) {
    throw new Error('途中換金は専用画面から操作してください');
  }
  if (data.action === 'voidStockEntry') {`)
patch("yen % 1000 !== 0) throw new Error('換金額は1000円","yen % 500 !== 0) throw new Error('換金額は500円")
patch('const balls = Math.round(yen * kokan / 100);',`const balls = Math.round(yen * kokan / 100);
  if(yen%1000 && Math.abs(balls-yen*kokan/100)>1e-7) throw new Error('端玉が発生します。交換額を変更してください');`)
patch('  const hoshuDetail = calcHoshuDetail(',`  if(data.submitId && hasSubmission(sheet,data.submitId)) return res({success:true,duplicate:true});
  if(data.nominalRate!==undefined){
    const shop=getMasters().shops.find(s=>s.name===data.shop);
    if(!shop||Number(shop.kokan)!==data.nominalRate||shop.feePct!==data.feePct)
      throw new Error('店の交換条件が変わりました。最新の設定で再確認してください');
    if(String(data.memo||'').trim().startsWith('CASH1:'))throw new Error('メモの先頭は予約済みです');
  }
  const hoshuDetail = calcHoshuDetail(`)
patch('  sheet.appendRow(row);',`  if(data.submitId)row.push(cashId(data.submitId));
  sheet.appendRow(row);`)
patch("  sheet.getRange(newRow, 7).setNumberFormat", "  try {\n  sheet.getRange(newRow, 7).setNumberFormat")
patch("    try { stockAppendEntries(stockSheet(), stockEntries); }\n    catch (error) { sheet.deleteRow(newRow); throw error; }\n  }", "    stockAppendEntries(stockSheet(), stockEntries);\n  }\n  } catch (error) { sheet.deleteRow(newRow); throw error; }")
source+='\n' +fs.readFileSync(file('Cash.gs'),'utf8')
source+='\n' +fs.readFileSync(file('Payments.gs'),'utf8')
new Function(source)
fs.writeFileSync(file('Code.next.paste-ready.gs'),source)
