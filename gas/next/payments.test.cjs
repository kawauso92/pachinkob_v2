// オフライン専用テスト。認証はダミー、外部通信・実IDは使わない。
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RealDate = Date;
const FIXED_NOW = '2026-12-20T03:00:00+09:00';
class FixedDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(FIXED_NOW);
    else super(...args);
  }
  static now() { return new RealDate(FIXED_NOW).getTime(); }
}

const source = fs.readFileSync(path.join(__dirname, 'Code.next.paste-ready.gs'), 'utf8');
let locked = false, lockCount = 0, opened = 0, inserted = 0, uuidSeq = 0;
const properties = new Map([
  ['APP_TOKEN', 'test-token'],
  ['autoHoshuStartDate_v1', '2026-12-17'],
]);
const sheets = new Map();
const workData = [Array(24).fill('')];

function makeSheet(data) {
  function padRow(index) {
    while (data.length <= index) data.push([]);
  }
  function cell(row, column) {
    const line = data[row - 1] || [];
    const value = line[column - 1];
    return value === undefined || value === null ? '' : value;
  }
  return {
    data,
    getLastRow() {
      for (let i = data.length - 1; i >= 0; i--) {
        if ((data[i] || []).some(v => v !== '' && v !== null && v !== undefined)) return i + 1;
      }
      return 0;
    },
    getMaxColumns() {
      return Math.max(26, ...data.map(row => (row ? row.length : 0)));
    },
    getRange(row, column, height = 1, width = 1) {
      return {
        getValues() {
          const out = [];
          for (let r = 0; r < height; r++) {
            const line = [];
            for (let c = 0; c < width; c++) line.push(cell(row + r, column + c));
            out.push(line);
          }
          return out;
        },
        getValue() { return cell(row, column); },
        setValues(values) {
          assert.equal(locked, true, 'シート書き込みはロック内で行う');
          values.forEach((line, r) => {
            padRow(row - 1 + r);
            line.forEach((value, c) => { data[row - 1 + r][column - 1 + c] = value; });
          });
        },
        setValue(value) { this.setValues([[value]]); },
      };
    },
  };
}
sheets.set('稼働記録', makeSheet(workData));

const context = vm.createContext({
  Date: FixedDate,
  SpreadsheetApp: {
    openById: () => {
      opened++;
      return {
        getSheetByName: name => sheets.get(name) || null,
        insertSheet: name => {
          assert.equal(locked, true, 'シート作成はロック内で行う');
          inserted++;
          const sheet = makeSheet([]);
          sheets.set(name, sheet);
          return sheet;
        },
        flush() {},
      };
    },
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: key => properties.has(key) ? properties.get(key) : null,
      setProperty: (key, value) => properties.set(key, String(value)),
    }),
  },
  LockService: {
    getScriptLock: () => ({
      waitLock() {
        assert.equal(locked, false);
        locked = true;
        lockCount++;
      },
      releaseLock() { locked = false; },
    }),
  },
  Utilities: {
    formatDate: (date, tz, pattern) => {
      const shifted = new RealDate(date.getTime() + 9 * 60 * 60 * 1000);
      const iso = shifted.toISOString();
      if (pattern === 'yyyy-MM-dd') return iso.slice(0, 10);
      if (pattern === 'yyyy-MM-dd HH:mm:ss') return iso.slice(0, 19).replace('T', ' ');
      throw new Error('未対応の日付形式 ' + pattern);
    },
    getUuid: () => `test-id-${++uuidSeq}`,
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    computeDigest: (algorithm, value) => {
      assert.equal(algorithm, 'SHA_256');
      return Array.from(crypto.createHash('sha256').update(String(value)).digest())
        .map(byte => (byte > 127 ? byte - 256 : byte));
    },
    base64EncodeWebSafe: bytes => Buffer.from(Array.from(bytes).map(byte => byte & 255)).toString('base64url'),
  },
  ContentService: {
    MimeType: { JSON: 'json' },
    createTextOutput: value => ({ value, setMimeType() { return this; } }),
  },
});
vm.runInContext(source, context);
vm.runInContext("getMasters = () => ({shops:[], kishus:[{name:'機種A', jikan:1000}]})", context);

const post = (token, data) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ ...data, token }) } }).value);
const get = (token, action) => JSON.parse(context.doGet({ parameter: { token, action } }).value);
const PAYMENT_SHEET = '報酬支払履歴';
const HEADERS = ['日付', '打ち手', '種別', '金額', '登録日時'];
const propKey = (date, uchi) => 'autoHoshuConfirmed_v1_' + encodeURIComponent(date) + '_' + encodeURIComponent(uchi);

function addWork(date, uchi, overrides = {}) {
  const row = Array(24).fill('');
  row[0] = date;
  row[2] = overrides.kishu || '機種A';
  row[4] = uchi;
  row[7] = overrides.kitaiJikyu === undefined ? 2000 : overrides.kitaiJikyu;
  row[10] = overrides.soKaiten === undefined ? 4000 : overrides.soKaiten;
  row[14] = overrides.sagitama === undefined ? 10000 : overrides.sagitama;
  row[15] = 0;
  row[22] = overrides.genkinInvest === undefined ? 0 : overrides.genkinInvest;
  workData.push(row);
  return workData.length;
}

function groupRows(date, uchi) {
  return workData.slice(1).map((row, index) => ({ row, index }))
    .filter(item => String(item.row[0]).slice(0, 10) === date && String(item.row[4] || '') === uchi);
}

function fingerprintFor(date, uchi) {
  const rates = { '機種A': 1000 };
  const records = groupRows(date, uchi).map(item => {
    const r = item.row;
    return [item.index + 2, String(r[0]).slice(0, 10), String(r[4] || ''), String(r[2] || ''),
      r[14], r[22], r[7], r[10], rates[String(r[2] || '')] || 0];
  });
  return crypto.createHash('sha256').update(JSON.stringify(records)).digest('base64url');
}

function saveConfirmed(date, uchi, hoshu) {
  const rows = groupRows(date, uchi);
  assert.ok(rows.length > 0, '確定対象の稼働行が必要');
  properties.set(propKey(date, uchi), JSON.stringify({
    hash: fingerprintFor(date, uchi),
    row: rows[rows.length - 1].index + 2,
    hoshu,
    confirmedAt: '2026-12-19T15:30:00.000Z',
  }));
}

function confirmGroup(date, uchi, hoshu, addOverrides) {
  addWork(date, uchi, addOverrides);
  const rows = groupRows(date, uchi);
  rows.forEach(item => { item.row[15] = 0; });
  rows[rows.length - 1].row[15] = hoshu;
  saveConfirmed(date, uchi, hoshu);
}

function recalcGroup(date, uchi, hoshu, mutateLast) {
  const rows = groupRows(date, uchi);
  if (mutateLast) mutateLast(rows[rows.length - 1].row);
  rows.forEach(item => { item.row[15] = 0; });
  rows[rows.length - 1].row[15] = hoshu;
  saveConfirmed(date, uchi, hoshu);
}

function historyRows() {
  const sheet = sheets.get(PAYMENT_SHEET);
  return sheet ? sheet.data : [];
}

confirmGroup('2026-12-19', '代A', 5000, { sagitama: 10000 });
confirmGroup('2026-12-19', '代B', 2500, { sagitama: 7000 });
confirmGroup('2026-12-18', '代A', 3000, { sagitama: 8000 });
confirmGroup('2026-12-19', '無報酬', 0, { sagitama: 100 });
confirmGroup('2026-12-19', '改ざん', 5000, { sagitama: 10000 });
confirmGroup('2026-12-19', '再確定', 5000, { sagitama: 10000 });
confirmGroup('2026-12-17', '=FORMULA', 4000, { sagitama: 9000 });

// 1. 認証失敗ではロックもシート操作も走らない。
assert.equal(post('wrong', { action: 'setPayment', date: '2026-12-19', uchi: '代A', amount: 5000, paid: true }).error, 'unauthorized');
assert.equal(get('wrong', 'listPayments').error, 'unauthorized');
assert.equal(lockCount, 0);
assert.equal(opened, 0);

// 2. GETはシートを作らず、対応版の一覧を返す。
let listed = get('test-token', 'listPayments');
assert.equal(listed.success, true);
assert.equal(listed.paymentVersion, 1);
assert.equal(listed.startDate, '2026-12-17');
assert.deepEqual(listed.payments, []);
assert.equal(sheets.has(PAYMENT_SHEET), false);
assert.equal(inserted, 0);
assert.equal(locked, false);

// 3. 支払時の各種チェック。失敗時は履歴シートを作らない。
const invalidCases = [
  [{ date: '2026/12/19', uchi: '代A', amount: 5000, paid: true }, /日付/],
  [{ date: '2026-12-21', uchi: '代A', amount: 5000, paid: true }, /未来/],
  [{ date: '2026-12-20', uchi: '代A', amount: 5000, paid: true }, /当日|確定/],
  [{ date: '2026-12-16', uchi: '代A', amount: 5000, paid: true }, /期間外/],
  [{ date: '2026-12-19', uchi: '自分', amount: 5000, paid: true }, /自分/],
  [{ date: '2026-12-19', uchi: '代A', amount: 0, paid: true }, /0円|金額/],
  [{ date: '2026-12-19', uchi: '代A', amount: -100, paid: true }, /金額/],
  [{ date: '2026-12-19', uchi: '代A', amount: 1.5, paid: true }, /金額/],
  [{ date: '2026-12-19', uchi: '未確定', amount: 5000, paid: true }, /確定/],
  [{ date: '2026-12-19', uchi: '代A', amount: 4000, paid: true }, /一致/],
  [{ date: '2026-12-19', uchi: '無報酬', amount: 1000, paid: true }, /0円/],
  [{ date: '2026-12-19', uchi: '代A', amount: 5000, paid: 'yes' }, /真偽値/],
  [{ date: '2026-12-19', uchi: '', amount: 5000, paid: true }, /打ち手/],
  [{ date: '2026-12-19', uchi: '代A', amount: 5000, paid: true, paymentVersion: 0 }, /古い端末/],
];
for (const [input, pattern] of invalidCases) {
  const result = post('test-token', { action: 'setPayment', ...input });
  assert.equal(result.success, false, JSON.stringify(input));
  assert.match(result.error || '', pattern, JSON.stringify(input));
  assert.equal(locked, false);
}
assert.equal(sheets.has(PAYMENT_SHEET), false);

// 確定報酬合計の改ざん（P列）は不一致として拒否する。
const tamperRows = groupRows('2026-12-19', '改ざん');
tamperRows[tamperRows.length - 1].row[15] = 4500;
assert.match(post('test-token', { action: 'setPayment', date: '2026-12-19', uchi: '改ざん', amount: 5000, paid: true }).error, /合計|一致/);
tamperRows[tamperRows.length - 1].row[15] = 5000;

// 確定後に稼働記録が変わるとハッシュ不一致で拒否する。
const staleRows = groupRows('2026-12-19', '再確定');
staleRows[staleRows.length - 1].row[10] = 5000;
assert.match(post('test-token', { action: 'setPayment', date: '2026-12-19', uchi: '再確定', amount: 5000, paid: true }).error, /再確定|変更/);
assert.equal(sheets.has(PAYMENT_SHEET), false);

// 4. 正常な支払いと二重実行防止。
const paidA = post('test-token', { action: 'setPayment', date: '2026-12-19', uchi: '代A', amount: 5000, paid: true });
assert.equal(paidA.success, true);
assert.equal(paidA.paymentVersion, 1);
assert.equal(locked, false);
assert.deepEqual(historyRows()[0], HEADERS);
assert.equal(historyRows().length, 2);
const firstRow = historyRows()[1];
assert.equal(firstRow[0], '2026-12-19');
assert.equal(firstRow[1], '代A');
assert.equal(firstRow[2], '支払');
assert.equal(firstRow[3], 5000);
assert.match(firstRow[4], /^2026-12-20 \d{2}:\d{2}:\d{2}$/);
assert.deepEqual(get('test-token', 'listPayments').payments, [{ date: '2026-12-19', uchi: '代A', amount: 5000 }]);

const duplicate = post('test-token', { action: 'setPayment', date: '2026-12-19', uchi: '代A', amount: 5000, paid: true });
assert.match(duplicate.error, /支払済み/);
assert.equal(historyRows().length, 2);
assert.equal(locked, false);

// 同じ日付でも別の打ち手、同じ打ち手でも別の日付は一意に扱える。
assert.equal(post('test-token', { action: 'setPayment', date: '2026-12-19', uchi: '代B', amount: 2500, paid: true }).success, true);
assert.equal(post('test-token', { action: 'setPayment', date: '2026-12-18', uchi: '代A', amount: 3000, paid: true }).success, true);
assert.deepEqual(get('test-token', 'listPayments').payments, [
  { date: '2026-12-18', uchi: '代A', amount: 3000 },
  { date: '2026-12-19', uchi: '代A', amount: 5000 },
  { date: '2026-12-19', uchi: '代B', amount: 2500 },
]);

// 5. 取消は支払時額のみ。再計算後も元の支払いを残し、新額で再支払できる。
const beforeCancelRows = historyRows().length;
assert.match(post('test-token', { action: 'setPayment', date: '2026-12-19', uchi: '代A', amount: 3000, paid: false }).error, /支払時金額/);
assert.equal(historyRows().length, beforeCancelRows);
recalcGroup('2026-12-19', '代A', 7500);
assert.match(post('test-token', { action: 'setPayment', date: '2026-12-19', uchi: '代A', amount: 7500, paid: false }).error, /支払時金額/);
assert.equal(post('test-token', { action: 'setPayment', date: '2026-12-19', uchi: '代A', amount: 5000, paid: false }).success, true);
assert.equal(historyRows().length, beforeCancelRows + 1);
assert.deepEqual(historyRows().slice(-1)[0].slice(0, 4), ['2026-12-19', '代A', '取消', 5000]);
assert.equal(historyRows().filter(row => row[0] === '2026-12-19' && row[1] === '代A' && row[2] === '支払' && row[3] === 5000).length, 1);
assert.equal(get('test-token', 'listPayments').payments.some(p => p.date === '2026-12-19' && p.uchi === '代A'), false);
assert.match(post('test-token', { action: 'setPayment', date: '2026-12-19', uchi: '代A', amount: 5000, paid: false }).error, /支払済み/);
assert.match(post('test-token', { action: 'setPayment', date: '2026-12-19', uchi: '代A', amount: 5000, paid: true }).error, /一致/);
assert.equal(post('test-token', { action: 'setPayment', date: '2026-12-19', uchi: '代A', amount: 7500, paid: true }).success, true);
assert.deepEqual(historyRows().slice(-1)[0].slice(0, 4), ['2026-12-19', '代A', '支払', 7500]);
assert.equal(get('test-token', 'listPayments').payments.find(p => p.date === '2026-12-19' && p.uchi === '代A').amount, 7500);

// 6. 数式注入防止（打ち手の先頭 = をシートでは無害化し、一覧では元に戻す）。
assert.equal(post('test-token', { action: 'setPayment', date: '2026-12-17', uchi: '=FORMULA', amount: 4000, paid: true }).success, true);
assert.equal(historyRows().slice(-1)[0][1], "'=FORMULA");
assert.equal(get('test-token', 'listPayments').payments.find(p => p.date === '2026-12-17').uchi, '=FORMULA');

// 7. 既存ヘッダ違いは一覧も更新も失敗し、上書きしない。
const mismatchSheet = makeSheet([
  ['日付', '打ち手', '種別', '金額', '別ヘッダ'],
  ['2026-12-19', '保持', '支払', 100, 'keep'],
]);
sheets.set(PAYMENT_SHEET, mismatchSheet);
const mismatchBefore = JSON.stringify(mismatchSheet.data);
const listedMismatch = get('test-token', 'listPayments');
assert.equal(listedMismatch.success, false);
assert.match(listedMismatch.error, /ヘッダ/);
const setMismatch = post('test-token', { action: 'setPayment', date: '2026-12-19', uchi: '代B', amount: 2500, paid: false });
assert.match(setMismatch.error, /ヘッダ/);
assert.equal(JSON.stringify(mismatchSheet.data), mismatchBefore);

// 8. 別シート（貯玉台帳や途中換金）はこのAPIから作られない。
assert.equal(sheets.has('貯玉台帳'), false);

// 9. pay-store.js の契約と旧GAS検出。
(async () => {
const storeSource = fs.readFileSync(path.join(__dirname, '../../pay-store.js'), 'utf8');
const calls = [];
let nextResponse = null;
let nextError = null;
const windowObj = {
  GAS_URL: 'https://example.invalid/exec',
  stockApi: async (url, options) => {
    calls.push({ url, options });
    if (nextError) throw nextError;
    return nextResponse;
  },
};
const clientContext = vm.createContext({ window: windowObj, console });
vm.runInContext(storeSource, clientContext);
const store = windowObj.payStore;
assert.equal(store.startDate, '2026-12-17');
assert.equal(typeof store.list, 'function');
assert.equal(typeof store.set, 'function');

nextResponse = {
  success: true, paymentVersion: 1, startDate: '2026-12-17',
  payments: [{ date: '2026-12-19', uchi: '代A', amount: 5000, ignored: true }],
};
calls.length = 0;
assert.deepEqual(JSON.parse(JSON.stringify(await store.list())), [{ date: '2026-12-19', uchi: '代A', amount: 5000 }]);
assert.equal(calls.length, 1);
assert.equal(calls[0].url, 'https://example.invalid/exec?action=listPayments');
assert.equal(calls[0].options, undefined);

// 旧GASの不明アクションやバージョン欠落は空扱いせず失敗する。
nextResponse = { success: false, error: '不明なアクション' };
await assert.rejects(store.list(), /不明なアクション|更新/);
nextResponse = { success: true, rows: [] };
await assert.rejects(store.list(), /更新/);
nextResponse = { success: true, paymentVersion: 2, payments: [] };
await assert.rejects(store.list(), /更新/);
nextResponse = { success: true, paymentVersion: 1, payments: [{ date: 'bad', uchi: '代A', amount: 5000 }] };
await assert.rejects(store.list(), /日付/);
nextError = new Error('unauthorized');
await assert.rejects(store.list(), /unauthorized/);
nextError = null;

nextResponse = { success: true, paymentVersion: 1 };
calls.length = 0;
const setResult = await store.set({ date: '2026-12-19', uchi: '代A', amount: 5000, paid: true });
assert.equal(setResult, undefined);
assert.equal(calls.length, 1);
assert.equal(calls[0].url, 'https://example.invalid/exec');
assert.equal(calls[0].options.method, 'POST');
assert.equal(calls[0].options.redirect, 'follow');
assert.deepEqual(JSON.parse(JSON.stringify(calls[0].options.headers)), { 'Content-Type': 'text/plain' });
assert.deepEqual(JSON.parse(calls[0].options.body), {
  action: 'setPayment', date: '2026-12-19', uchi: '代A', amount: 5000, paid: true,
});

nextResponse = { success: false, error: '確定報酬が0円のため支払えません' };
await assert.rejects(store.set({ date: '2026-12-19', uchi: '代A', amount: 5000, paid: true }), /0円/);
nextError = new Error('unauthorized');
await assert.rejects(store.set({ date: '2026-12-19', uchi: '代A', amount: 5000, paid: false }), /unauthorized/);
nextError = null;

calls.length = 0;
await assert.rejects(store.set({ date: '2026-12-19', uchi: '代A', amount: 0, paid: true }), /0円/);
await assert.rejects(store.set({ date: '2026-12-19', uchi: '代A', amount: 5000, paid: 'yes' }), /真偽値/);
await assert.rejects(store.set({ date: '2026/12/19', uchi: '代A', amount: 5000, paid: true }), /日付/);
assert.equal(calls.length, 0);

console.log('PASS: 報酬支払API（認証・ロック・一意性・確定検証・取消・数式注入・ヘッダ保護・旧GAS検出）');
})().catch(error => { console.error(error); process.exitCode = 1; });
