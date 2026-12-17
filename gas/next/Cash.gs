// 貯玉台帳の途中換金（CASH1専用行）を扱う。認証とロック取得後に cashHandle が呼ばれる前提。
const CASH_MEMO_PREFIX = 'CASH1:';

function cashId(value) {
  const id = stockText(value, 'ID', 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('IDはUUID形式で入力してください');
  }
  return id;
}

function cashVersion(value) {
  const version = stockInteger(value, 'バージョン', false);
  if (version < 1) throw new Error('バージョンが不正です');
  return version;
}

function cashDate(value) {
  const date = stockText(value, '日付', 10);
  const parsed = new Date(date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error('日付が不正です');
  }
  return date;
}

// 店マスタの手数料率・交換率と入力値の一致を確認する。
function cashShopConfig(shops, data) {
  if (!Array.isArray(shops)) throw new Error('店マスタが不正です');
  const shop = stockText(data.shop, '店', 80);
  const master = shops.find(item => item && item.name === shop);
  if (!master) throw new Error('店マスタにない店です');
  const feePct = stockInteger(data.feePct, '手数料率', true);
  if ((feePct !== 0 && feePct !== 2) || feePct !== Number(master.feePct)) {
    throw new Error('手数料率が店設定と一致しません');
  }
  let kokan;
  if (typeof data.kokan === 'number') kokan = data.kokan;
  else if (typeof data.kokan === 'string' && /^\d+(\.\d+)?$/.test(data.kokan.trim())) kokan = Number(data.kokan.trim());
  else throw new Error('交換率が不正です');
  const masterKokan = Number(master.kokan);
  if (!Number.isFinite(kokan) || kokan <= 0 || kokan !== masterKokan) {
    throw new Error('交換率が店設定と一致しません');
  }
  return {shop, feePct, kokan};
}

// base は1000円単位の正の整数、extra は手数料0なら0も許可する。
function cashAmounts(baseInput, extraInput, feePct) {
  const base = stockInteger(baseInput, '遊技資金', false);
  if (base <= 0 || base % 1000 !== 0) throw new Error('遊技資金は1000円単位の正の整数で入力してください');
  const extra = stockInteger(extraInput, '追加金額', true);
  const allowed = feePct === 0 ? [0, 500, 1000] : [500, 1000];
  if (!allowed.includes(extra)) {
    throw new Error(feePct === 0 ? '追加金額は0・500・1000円のいずれかです' : '追加金額は500円または1000円です');
  }
  const total = base + extra;
  if (!Number.isSafeInteger(total)) throw new Error('金額が大きすぎます');
  return {base, extra, total};
}

function cashFee(total, feePct) {
  const fee = total * feePct / 100;
  if (!Number.isSafeInteger(fee) || fee < 0) throw new Error('手数料が不正です');
  return fee;
}

// 店設定の実質レートではなく、額面総額と交換率から引く玉数を計算する。
function cashBalls(total, kokan) {
  const raw = total * kokan;
  if (!Number.isFinite(raw)) throw new Error('換金玉数が大きすぎます。交換率を確認してください');
  const balls = Math.round(raw / 100);
  if (Math.abs(raw / 100 - balls) > 1e-7) throw new Error('端玉が発生します。追加金額を変更してください');
  if (!Number.isSafeInteger(balls) || balls <= 0) throw new Error('換金玉数が大きすぎます。交換率を確認してください');
  return balls;
}

function cashEncodeMemo(state) {
  return CASH_MEMO_PREFIX + JSON.stringify({
    uchi: state.uchi, kokan: state.kokan, base: state.base, extra: state.extra, feePct: state.feePct,
    fee: state.fee, paid: state.paid, version: state.version
  });
}

function cashParseMemo(memo) {
  if (typeof memo !== 'string' || !memo.startsWith(CASH_MEMO_PREFIX)) return null;
  let value;
  try {
    value = JSON.parse(memo.slice(CASH_MEMO_PREFIX.length));
  } catch (error) {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (typeof value.uchi !== 'string' || !value.uchi.trim() || !(value.kokan>0)) return null;
  if (!Number.isSafeInteger(value.base) || value.base <= 0 || value.base % 1000 !== 0) return null;
  if (value.feePct !== 0 && value.feePct !== 2) return null;
  const allowedExtra = value.feePct === 0 ? [0, 500, 1000] : [500, 1000];
  if (!allowedExtra.includes(value.extra)) return null;
  const total = value.base + value.extra;
  if (!Number.isSafeInteger(total)) return null;
  const expectedFee = total * value.feePct / 100;
  if (!Number.isSafeInteger(value.fee) || value.fee !== expectedFee) return null;
  if (typeof value.paid !== 'boolean') return null;
  if (!Number.isSafeInteger(value.version) || value.version < 1) return null;
  return value;
}

function cashDedicatedMemo(row) {
  if (!row || row.type !== '換金' || row.relatedId) return null;
  return cashParseMemo(row.memo);
}

function cashTarget(rows, id) {
  const row = rows.find(item => item.id === id);
  if (!row || row.status !== '有効') throw new Error('有効な換金行が見つかりません');
  const memo = cashDedicatedMemo(row);
  if (!memo) throw new Error('専用の換金行ではありません');
  return {row, memo};
}

function cashAvailable(rows, shop, card, excludeId) {
  const targets = excludeId ? rows.filter(row => row.id !== excludeId) : rows;
  const found = stockBalancesFromRows(targets).find(item => item.shop === shop && item.card === card);
  return found ? found.balance : 0;
}

function cashAdd(data) {
  const id = cashId(data.id);
  const sheet = stockSheet();
  const rows = stockReadRows(sheet);
  const existing = rows.find(row => row.id === id);
  // 再送だけは登録時の条件で照合し、店設定変更後も同じ受付結果を返す。
  const memoBefore = existing && cashDedicatedMemo(existing);
  if (existing && existing.status !== '有効') throw new Error('取消済みのIDは再利用できません');
  if (existing && !memoBefore) throw new Error('同じIDの別の台帳行が既に存在します');
  const config = cashShopConfig(existing
    ? [{name:existing.shop, kokan:memoBefore.kokan, feePct:memoBefore.feePct}]
    : (getMasters() || {}).shops, data);
  const card = stockText(data.card, 'カード', 80);
  const date = cashDate(data.date);
  const amounts = cashAmounts(data.base, data.extra, config.feePct);
  const fee = cashFee(amounts.total, config.feePct);
  const uchi = stockText(data.uchi, '打ち手', 80);
  if (uchi === '自分' || uchi === 'ノリうち') throw new Error('代打ちを選択してください');
  if (amounts.total - fee < amounts.base) throw new Error('手取りが遊技資金に不足しています');
  const deduct = cashBalls(amounts.total, config.kokan);
  if (existing) {
    const memo = memoBefore;
    const same = existing.shop === config.shop && existing.card === card && existing.date === date &&
      existing.amount === amounts.total && existing.balls === -deduct && memo.uchi === uchi &&
      memo.base === amounts.base && memo.extra === amounts.extra &&
      memo.feePct === config.feePct && memo.fee === fee;
    if (!same) throw new Error('同じIDで内容が異なる換金が既に存在します');
    return {success: true, id};
  }
  if (cashAvailable(rows, config.shop, card) < deduct) throw new Error('有効残高を超える換金はできません');
  const now = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
  const memo = cashEncodeMemo({
    uchi, kokan:config.kokan, base: amounts.base, extra: amounts.extra, feePct: config.feePct,
    fee, paid: false, version: 1
  });
  const values = [id, now, date, config.shop, stockSheetText(card), '換金',
    -deduct, amounts.total, '', stockSheetText(memo), '有効', ''];
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, 12).setValues([values]);
  return {success: true, id};
}

function cashEdit(data) {
  const id = cashId(data.id);
  const version = cashVersion(data.version);
  const sheet = stockSheet();
  const rows = stockReadRows(sheet);
  const target = cashTarget(rows, id);
  const row = target.row;
  const memo = target.memo;
  if (memo.version !== version) throw new Error('バージョンが一致しません。再読み込みしてください');
  if (memo.paid) throw new Error('回収済みの換金は編集できません');
  const amounts = cashAmounts(data.base, data.extra, memo.feePct);
  const fee = cashFee(amounts.total, memo.feePct);
  if (amounts.total - fee < amounts.base) throw new Error('手取りが遊技資金に不足しています');
  const oldTotal = memo.base + memo.extra;
  const oldDeduct = -row.balls;
  if (!Number.isSafeInteger(oldDeduct) || oldDeduct <= 0 || row.amount !== oldTotal) {
    throw new Error('換金行のデータが不正です');
  }
  const deduct = cashBalls(amounts.total, memo.kokan);
  if (cashAvailable(rows, row.shop, row.card, id) < deduct) {
    throw new Error('有効残高を超える換金はできません');
  }
  const newMemo = cashEncodeMemo({
    uchi: memo.uchi, kokan:memo.kokan, base: amounts.base, extra: amounts.extra, feePct: memo.feePct,
    fee, paid: memo.paid, version: version + 1
  });
  sheet.getRange(row.rowNumber, 7, 1, 4).setValues([[-deduct, amounts.total, row.relatedId, stockSheetText(newMemo)]]);
  return {success: true, id};
}

function cashVoid(data) {
  const id = cashId(data.id);
  const version = cashVersion(data.version);
  const sheet = stockSheet();
  const rows = stockReadRows(sheet);
  const target = cashTarget(rows, id);
  const row = target.row;
  const memo = target.memo;
  if (memo.version !== version) throw new Error('バージョンが一致しません。再読み込みしてください');
  if (memo.paid) throw new Error('回収済みの換金は取り消せません');
  const newMemo = cashEncodeMemo({
    uchi: memo.uchi, kokan:memo.kokan, base: memo.base, extra: memo.extra, feePct: memo.feePct,
    fee: memo.fee, paid: memo.paid, version: version + 1
  });
  const now = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
  sheet.getRange(row.rowNumber, 10, 1, 3).setValues([[stockSheetText(newMemo), '取消', now]]);
  return {success: true, id};
}

function cashPaid(data) {
  const id = cashId(data.id);
  const version = cashVersion(data.version);
  if (typeof data.paid !== 'boolean') throw new Error('回収状態は真偽値で指定してください');
  const sheet = stockSheet();
  const rows = stockReadRows(sheet);
  const target = cashTarget(rows, id);
  const row = target.row;
  const memo = target.memo;
  if (memo.version !== version) throw new Error('バージョンが一致しません。再読み込みしてください');
  const newMemo = cashEncodeMemo({
    uchi: memo.uchi, kokan:memo.kokan, base: memo.base, extra: memo.extra, feePct: memo.feePct,
    fee: memo.fee, paid: data.paid, version: version + 1
  });
  sheet.getRange(row.rowNumber, 10, 1, 1).setValues([[stockSheetText(newMemo)]]);
  return {success: true, id};
}

function cashHandle(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('入力が不正です');
  if (data.action === 'cashAdd') return cashAdd(data);
  if (data.action === 'cashEdit') return cashEdit(data);
  if (data.action === 'cashVoid') return cashVoid(data);
  if (data.action === 'cashPaid') return cashPaid(data);
  throw new Error('不明なアクション');
}

// シートのパーセント入力とアプリの整数表記を同じ単位で渡す。
function cashShopFee(value) {
  if (value === 0.02 || value === '2%') return 2;
  if (value === '0%') return 0;
  return Number(value || 0);
}

// 専用の列であることを確認してから店名、額面、手数料を一括保存する。
function cashShopRows(sheet) {
  const rows=sheet.getRange(1,1,Math.max(1,sheet.getLastRow()),3).getValues();
  const own=rows[0][2]==='換金手数料(%)';
  if (!own && rows.some(row=>row[2]!=='')) throw new Error('店マスタのC列が使用中です。上書きせず中止しました');
  return rows.slice(1).filter(r=>r[0]).map(r=>({name:r[0],kokan:r[1],feePct:cashShopFee(r[2])}));
}

function cashSaveShops(sheet,arr) {
  const before=cashShopRows(sheet);
  const old=new Map(before.map(item=>[item.name,item]));
  const names=new Set();
  const rows=arr.map(s=>{
    const name=stockText(s.name,'店名',120);
    const rate=Number(s.kokan),pct=Number(s.feePct??old.get(name)?.feePct??0);
    if(names.has(name)||/^[=+@-]/.test(name))throw new Error('店名が重複または不正です');
    names.add(name);
    // 既存の未設定店だけ元の空欄・0を保持する。新規や手数料変更には正の交換率が必要。
    const prev=old.get(name);
    if(![0,2].includes(pct))throw new Error(name+'の手数料が不正です');
    if(prev && ['',0,'0'].includes(prev.kokan) && s.kokan===prev.kokan && pct===prev.feePct){
      return [name,prev.kokan,pct];
    }
    if(!Number.isFinite(rate)||rate<=0)throw new Error(name+'の交換率を確認してください');
    return [name,rate,pct];
  });
  const header=sheet.getRange(1,1,1,2).getValues()[0];
  rows.unshift([header[0],header[1],'換金手数料(%)']);
  while(rows.length<sheet.getLastRow())rows.push(['','','']);
  // パーセント書式のセルに整数2を書くと200%と表示される。
  const range=sheet.getRange(1,1,rows.length,3);
  const formats=range.getNumberFormats();
  rows.forEach((row,i)=>{
    if(i && row[2]===2 && formats[i][2].includes('%'))row[2]=0.02;
  });
  range.setValues(rows);
}

// 新版の稼働送信だけ、Y列の受付番号を照合する。照合と追記は同じロック内。
function hasSubmission(sheet,id) {
  const key=cashId(id);
  if(sheet.getMaxColumns()<25)throw new Error('稼働記録に受付番号用のY列が必要です');
  const n=sheet.getLastRow();
  if(n<2)return false;
  return sheet.getRange(2,25,n-1,1).getValues().some(r=>r[0]===key);
}
