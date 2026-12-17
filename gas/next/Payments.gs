// App B専用の報酬支払状態（支払/取消の追記履歴）を扱う。
// 認証済みの doGet / doPost から AutoHoshu.withLock 内で呼ばれる前提。
const PAYMENT_START_DATE = '2026-12-17';
const PAYMENT_VERSION = 1;
const PAYMENT_SHEET_NAME = '報酬支払履歴';
const PAYMENT_HEADERS = ['日付', '打ち手', '種別', '金額', '登録日時'];
const PAYMENT_CONFIRMED_PREFIX = 'autoHoshuConfirmed_v1_';
const PAYMENT_AUTO_START_KEY = 'autoHoshuStartDate_v1';

function paymentToday() {
  return Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
}

function paymentText(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new Error(label + 'は1〜' + max + '文字で入力してください');
  }
  return value.trim();
}

function paymentDate(value) {
  const date = paymentText(value, '日付', 10);
  const parsed = new Date(date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error('日付が不正です');
  }
  return date;
}

function paymentAmount(value) {
  const number = typeof value === 'number' ? value
    : (typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN);
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error('金額は0円より大きい整数で入力してください');
  return number;
}

// シートの数式解釈を防ぎ、読み出し時は入力どおりの文字列へ戻す。
function paymentSheetText(value) {
  return /^[=+\-@']/.test(value) ? "'" + value : value;
}

function paymentDisplayText(value) {
  const text = String(value || '');
  return /^'[=+\-@']/.test(text) ? text.slice(1) : text;
}

// create=false（GETや取消）では新規シートを作らない。
function paymentOpenSheet(create) {
  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = spreadsheet.getSheetByName(PAYMENT_SHEET_NAME);
  if (!sheet) {
    if (!create) return null;
    sheet = spreadsheet.insertSheet(PAYMENT_SHEET_NAME);
    sheet.getRange(1, 1, 1, PAYMENT_HEADERS.length).setValues([PAYMENT_HEADERS]);
    return sheet;
  }
  const last = sheet.getLastRow();
  if (last === 0) {
    if (!create) return null;
    sheet.getRange(1, 1, 1, PAYMENT_HEADERS.length).setValues([PAYMENT_HEADERS]);
    return sheet;
  }
  const header = sheet.getRange(1, 1, 1, PAYMENT_HEADERS.length).getValues()[0] || [];
  const own = PAYMENT_HEADERS.every((name, index) => String(header[index] || '') === name);
  if (!own) throw new Error('報酬支払履歴のヘッダが一致しません。上書きせず中止しました');
  return sheet;
}

function paymentHistoryRow(row) {
  const rawDate = row[0] instanceof Date
    ? Utilities.formatDate(row[0], 'Asia/Tokyo', 'yyyy-MM-dd')
    : String(row[0] || '').slice(0, 10);
  const date = paymentDate(rawDate);
  const uchi = paymentDisplayText(row[1]).trim();
  if (!uchi) throw new Error('報酬支払履歴の打ち手が不正です');
  const kind = String(row[2] || '');
  if (kind !== '支払' && kind !== '取消') throw new Error('報酬支払履歴の種別が不正です');
  const amount = Number(row[3]);
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('報酬支払履歴の金額が不正です');
  return {date, uchi, kind, amount};
}

function paymentHistoryRows(sheet) {
  if (!sheet) return [];
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const rows = sheet.getRange(2, 1, last - 1, PAYMENT_HEADERS.length).getValues();
  return rows
    .filter(row => row.some(value => value !== '' && value !== null && value !== undefined))
    .map(paymentHistoryRow);
}

// 履歴を追記順に再生し、現在支払済みの日付+打ち手だけを返す。
function paymentActiveMap(rows) {
  const active = new Map();
  rows.forEach(row => {
    const key = JSON.stringify([row.date, row.uchi]);
    if (row.kind === '支払') {
      if (active.has(key)) throw new Error('報酬支払履歴に重複した支払があります');
      active.set(key, {date: row.date, uchi: row.uchi, amount: row.amount});
      return;
    }
    const current = active.get(key);
    if (!current) throw new Error('報酬支払履歴の取消に対応する支払がありません');
    if (current.amount !== row.amount) throw new Error('報酬支払履歴の取消金額が支払金額と一致しません');
    active.delete(key);
  });
  return active;
}

function paymentList() {
  const sheet = paymentOpenSheet(false);
  const active = paymentActiveMap(paymentHistoryRows(sheet));
  const payments = Array.from(active.values())
    .sort((a, b) => a.date.localeCompare(b.date) || a.uchi.localeCompare(b.uchi))
    .map(item => ({date: item.date, uchi: item.uchi, amount: item.amount}));
  return {success: true, paymentVersion: PAYMENT_VERSION, startDate: PAYMENT_START_DATE, payments};
}

function paymentRecordRows(sheet) {
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, 24).getValues().map((r, index) => ({
    row: index + 2,
    date: r[0] instanceof Date
      ? Utilities.formatDate(r[0], 'Asia/Tokyo', 'yyyy-MM-dd')
      : String(r[0] || '').slice(0, 10),
    uchi: String(r[4] || ''),
    kishu: String(r[2] || ''),
    sagitama: r[14], genkinInvest: r[22], kitaiJikyu: r[7], soKaiten: r[10], hoshu: r[15]
  })).filter(r => r.date && r.uchi && r.uchi !== '自分');
}

function paymentHourlyRateMap(kishus) {
  const map = {};
  (kishus || []).forEach(k => {
    if (!k || !k.name) return;
    const rate = Number(k.jikan);
    map[k.name] = Number.isFinite(rate) && rate > 0 ? rate : 0;
  });
  return map;
}

function paymentHasExpectedHash(saved, records, kishus) {
  if (!saved || typeof saved.hash !== 'string') return false;
  if (!Utilities.DigestAlgorithm || typeof Utilities.computeDigest !== 'function' ||
      typeof Utilities.base64EncodeWebSafe !== 'function') return false;
  const rates = paymentHourlyRateMap(kishus || []);
  const value = JSON.stringify(records.map(r => [r.row, r.date, r.uchi, r.kishu, r.sagitama,
    r.genkinInvest, r.kitaiJikyu, r.soKaiten, rates[r.kishu] || 0]));
  const hash = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value));
  return hash === saved.hash;
}

// 既存の自動確定と同じキー・指紋・金額確認で、対象日の確定報酬合計を返す。
function paymentConfirmedTotal(date, uchi) {
  const props = PropertiesService.getScriptProperties();
  const autoStart = props.getProperty(PAYMENT_AUTO_START_KEY);
  if (!autoStart || date < autoStart) throw new Error('自動確定の対象期間外です');
  const raw = props.getProperty(PAYMENT_CONFIRMED_PREFIX + encodeURIComponent(date) + '_' + encodeURIComponent(uchi));
  if (!raw) throw new Error('この日付と打ち手の報酬はまだ確定していません');
  let saved;
  try { saved = JSON.parse(raw); } catch (error) { throw new Error('報酬の確定情報が不正です'); }
  if (!saved || typeof saved !== 'object') throw new Error('報酬の確定情報が不正です');
  const spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = spreadsheet.getSheetByName('稼働記録');
  if (!sheet) throw new Error('稼働記録が見つかりません');
  const today = paymentToday();
  const records = paymentRecordRows(sheet).filter(r => r.date === date && r.uchi === uchi && r.date < today);
  if (!records.length) throw new Error('対象の稼働記録がありません');
  const kishus = (getMasters() || {}).kishus;
  if (!paymentHasExpectedHash(saved, records, kishus)) {
    throw new Error('確定後に稼働記録が変更されています。再確定してください');
  }
  const total = records.reduce((sum, r) => sum + Number(r.hoshu || 0), 0);
  if (!Number.isFinite(total) || total < 0) throw new Error('確定報酬合計が不正です');
  const savedHoshu = Number(saved.hoshu || 0);
  const amountsMatch = records.every(r => Number(r.hoshu || 0) === (r.row === saved.row ? savedHoshu : 0));
  if (!amountsMatch || total !== savedHoshu) throw new Error('稼働の確定報酬合計と確定情報が一致しません');
  return total;
}

function paymentAppend(sheet, date, uchi, kind, amount) {
  const now = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
  const values = [date, paymentSheetText(uchi), kind, amount, now];
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, PAYMENT_HEADERS.length).setValues([values]);
}

function paymentPay(date, uchi, amount) {
  const today = paymentToday();
  if (date < PAYMENT_START_DATE) throw new Error('支払管理の期間外です（開始日 ' + PAYMENT_START_DATE + '）');
  if (date > today) throw new Error('未来の日付の報酬は支払えません');
  if (date === today) throw new Error('当日の報酬はまだ確定していません');
  const total = paymentConfirmedTotal(date, uchi);
  if (total === 0) throw new Error('確定報酬が0円のため支払えません');
  if (amount !== total) throw new Error('確定報酬合計（' + total + '円）と支払金額が一致しません');
  const sheet = paymentOpenSheet(true);
  const key = JSON.stringify([date, uchi]);
  if (paymentActiveMap(paymentHistoryRows(sheet)).has(key)) {
    throw new Error('この日付と打ち手は既に支払済みです');
  }
  paymentAppend(sheet, date, uchi, '支払', amount);
  return {success: true, paymentVersion: PAYMENT_VERSION};
}

// 取消は再計算後の金額ではなく、支払時の履歴金額と一致する場合だけ追記する。
function paymentCancel(date, uchi, amount) {
  const sheet = paymentOpenSheet(false);
  if (!sheet) throw new Error('支払済みの記録がありません');
  const key = JSON.stringify([date, uchi]);
  const current = paymentActiveMap(paymentHistoryRows(sheet)).get(key);
  if (!current) throw new Error('支払済みの記録がありません');
  if (current.amount !== amount) {
    throw new Error('支払時金額（' + current.amount + '円）と一致しません。再読み込みしてください');
  }
  paymentAppend(sheet, date, uchi, '取消', current.amount);
  return {success: true, paymentVersion: PAYMENT_VERSION};
}

function paymentSet(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('入力が不正です');
  if (data.paymentVersion !== undefined && data.paymentVersion !== PAYMENT_VERSION) {
    throw new Error('古い端末の操作です。画面を再読み込みしてください');
  }
  const date = paymentDate(data.date);
  const uchi = paymentText(data.uchi, '打ち手', 80);
  if (uchi === '自分') throw new Error('自分には報酬を支払えません');
  if (typeof data.paid !== 'boolean') throw new Error('支払状態は真偽値で指定してください');
  const amount = paymentAmount(data.amount);
  return data.paid ? paymentPay(date, uchi, amount) : paymentCancel(date, uchi, amount);
}
