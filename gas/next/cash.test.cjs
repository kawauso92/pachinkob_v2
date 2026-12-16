// Cash.gs のオフラインテスト。外部依存なしで node cash.test.cjs で実行する。
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const HEADERS = ['ID', '登録日時', '日付', '店', 'カード', '種別', '増減玉', '金額(円)', '関連ID', 'メモ', '状態', '取消日時'];

class MockSheet {
  constructor() {
    this.rows = [HEADERS.slice()];
    this.setValuesCalls = [];
  }

  getLastRow() {
    let last = 0;
    this.rows.forEach((row, index) => {
      if (row.some(value => value !== '' && value !== null && value !== undefined)) last = index + 1;
    });
    return last;
  }

  getRange(row, col, numRows = 1, numCols = 1) {
    const sheet = this;
    return {
      getValues() {
        const result = [];
        for (let r = 0; r < numRows; r++) {
          const source = sheet.rows[row - 1 + r] || [];
          const line = [];
          for (let c = 0; c < numCols; c++) line.push(source[col - 1 + c] ?? '');
          result.push(line);
        }
        return result;
      },
      setValues(values) {
        // vm境界をまたぐ配列をテスト側の通常配列へ正規化する。
        const copied = Array.isArray(values) ? Array.from(values, line => Array.from(line)) : [];
        if (!Array.isArray(values) || copied.length !== numRows) throw new Error('setValuesの行数が一致しません');
        copied.forEach(line => {
          if (!Array.isArray(line) || line.length !== numCols) throw new Error('setValuesの列数が一致しません');
        });
        sheet.setValuesCalls.push({row, col, numRows, numCols, values: copied});
        copied.forEach((line, r) => {
          const index = row - 1 + r;
          if (!sheet.rows[index]) sheet.rows[index] = Array(12).fill('');
          while (sheet.rows[index].length < col - 1 + numCols) sheet.rows[index].push('');
          line.forEach((value, c) => { sheet.rows[index][col - 1 + c] = value; });
        });
      }
    };
  }
}

let sheet;
let shops;

function reset() {
  sheet = new MockSheet();
  shops = [
    {name: 'A店', kokan: 28, feePct: 2},
    {name: 'B店', kokan: 30, feePct: 0}
  ];
}

function formatDate(date, timeZone, format) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  if (format === 'yyyy-MM-dd') return `${map.year}-${map.month}-${map.day}`;
  if (format === 'yyyy-MM-dd HH:mm:ss') return `${map.year}-${map.month}-${map.day} ${hour}:${map.minute}:${map.second}`;
  throw new Error('未対応の日付形式です: ' + format);
}

const context = {
  console, Date, Math, JSON, Map, Array, Number, String, Object, RegExp, Error, isNaN,
  SPREADSHEET_ID: 'test-spreadsheet',
  getMasters: () => ({shops}),
  SpreadsheetApp: {
    openById() {
      return {
        getSheetByName(name) { return name === '貯玉台帳' ? sheet : null; },
        insertSheet() { return sheet; }
      };
    }
  },
  Utilities: {
    formatDate,
    getUuid: () => crypto.randomUUID()
  }
};
vm.createContext(context);
for (const file of ['StockLedger.gs', 'Cash.gs']) {
  const source = fs.readFileSync(path.join(__dirname, file==='StockLedger.gs'?'../StockLedger.gs':file), 'utf8');
  vm.runInContext(source, context, {filename: file});
}

function seedBalls(shop, card, balls, date = '2026-12-01') {
  context.stockHandlePost({action: 'addStockEntry', shop, card, date, type: '手動', balls, memo: ''});
}

function validAdd(overrides = {}) {
  return {
    action: 'cashAdd', id: crypto.randomUUID(), shop: 'A店', card: 'カード1',
    date: '2026-12-16', uchi: '代1', base: 10000, extra: 500, feePct: 2, kokan: 28,
    ...overrides
  };
}

function lastRow() {
  return sheet.rows[sheet.getLastRow() - 1].slice();
}

function parseMemoCell(cell) {
  const text = String(cell);
  assert.ok(text.startsWith('CASH1:'), 'CASH1メモではありません');
  return JSON.parse(text.slice(6));
}

function balanceOf(shop, card) {
  const found = context.stockGetBalances().balances.find(item => item.shop === shop && item.card === card);
  return found ? found.balance : 0;
}

function assertResult(result, id) {
  assert.equal(result.success, true);
  assert.equal(result.id, id);
  assert.deepEqual(Array.from(Object.keys(result)).sort(), ['id', 'success']);
}

let passed = 0;
const failures = [];

function test(name, fn) {
  reset();
  try {
    fn();
    passed++;
    console.log('ok - ' + name);
  } catch (error) {
    failures.push({name, error});
    console.error('not ok - ' + name);
    console.error(error);
  }
}

test('cashAdd: 10500円・手数料210・28玉で2940玉引き、CASH1メモを1行追加する', () => {
  seedBalls('A店', 'カード1', 5000);
  const data = validAdd();
  sheet.setValuesCalls = [];
  const result = context.cashHandle(data);
  assertResult(result, data.id);
  assert.equal(sheet.rows.length, 3);
  assert.equal(sheet.setValuesCalls.length, 1);
  assert.deepEqual(sheet.setValuesCalls[0].row, 3);
  assert.equal(sheet.setValuesCalls[0].col, 1);
  assert.equal(sheet.setValuesCalls[0].numCols, 12);

  const row = lastRow();
  assert.equal(row[0], data.id);
  assert.match(row[1], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(row[2], '2026-12-16');
  assert.equal(row[3], 'A店');
  assert.equal(row[4], 'カード1');
  assert.equal(row[5], '換金');
  assert.equal(row[6], -2940);
  assert.equal(row[7], 10500);
  assert.equal(row[8], '');
  assert.equal(row[9], 'CASH1:' + JSON.stringify({
    uchi: '代1', kokan: 28, base: 10000, extra: 500, feePct: 2, fee: 210, paid: false, version: 1
  }));
  assert.equal(row[10], '有効');
  assert.equal(row[11], '');
  assert.equal(balanceOf('A店', 'カード1'), 2060);
});

test('cashAdd: 手数料0の店はextra=0も許可し、手数料0で額面から引く', () => {
  seedBalls('B店', 'カード2', 1000);
  const data = validAdd({shop: 'B店', card: 'カード2', uchi: '代1', base: 2000, extra: 0, feePct: 0, kokan: 30});
  const result = context.cashHandle(data);
  assertResult(result, data.id);
  const row = lastRow();
  assert.equal(row[6], -600);
  assert.equal(row[7], 2000);
  const memo = parseMemoCell(row[9]);
  assert.deepEqual(memo, {kokan: 30, uchi: '代1', base: 2000, extra: 0, feePct: 0, fee: 0, paid: false, version: 1});
  assert.equal(balanceOf('B店', 'カード2'), 400);
});

test('cashAdd: 入力・店設定・残高・手取り不足を検証し、失敗時は書き込まない', () => {
  seedBalls('A店', 'カード1', 5000);
  seedBalls('A店', '少額', 1000);
  const cases = [
    [{id: 'not-a-uuid'}, /UUID/],
    [{shop: '存在しない店'}, /店マスタ/],
    [{card: '   '}, /カード/],
    [{date: '2026-02-30'}, /日付/],
    [{base: 1500}, /1000円単位/],
    [{base: 0}, /遊技資金/],
    [{extra: 0}, /追加金額/],
    [{extra: 600}, /追加金額/],
    [{feePct: 0}, /手数料率/],
    [{feePct: 1}, /手数料率/],
    [{kokan: 30}, /交換率/],
    [{base: 30000}, /手取り/],
    [{uchi: 0}, /打ち手/],
    [{uchi: -1}, /打ち手/],
    [{card: '少額'}, /残高/]
  ];
  const before = sheet.rows.length;
  cases.forEach(([override, pattern]) => {
    const data = validAdd(override);
    sheet.setValuesCalls = [];
    assert.throws(() => context.cashHandle(data), pattern);
    assert.equal(sheet.setValuesCalls.length, 0);
  });
  assert.equal(sheet.rows.length, before);
});

test('cashAdd: 同ID・同内容の再送は二重追加せず、内容違いや取消後・別行とのID重複はエラー', () => {
  seedBalls('A店', 'カード1', 10000);
  const data = validAdd();
  const first = context.cashHandle(data);
  assertResult(first, data.id);
  const rowCount = sheet.rows.length;
  const balance = balanceOf('A店', 'カード1');

  sheet.setValuesCalls = [];
  const second = context.cashHandle({...data});
  assertResult(second, data.id);
  assert.equal(sheet.rows.length, rowCount);
  assert.equal(sheet.setValuesCalls.length, 0);
  assert.equal(balanceOf('A店', 'カード1'), balance);

  assert.throws(() => context.cashHandle({...data, base: 20000}), /内容が異なる/);
  assert.throws(() => context.cashHandle({...data, card: '別カード'}), /内容が異なる/);
  assert.equal(sheet.rows.length, rowCount);

  const seedRowId = sheet.rows[1][0];
  assert.throws(() => context.cashHandle(validAdd({id: seedRowId})), /別の台帳行/);

  const data2 = validAdd({card: 'カード1'});
  context.cashHandle(data2);
  context.cashHandle({action: 'cashVoid', id: data2.id, version: 1});
  assert.throws(() => context.cashHandle(data2), /取消済み/);
});

test('cashEdit: base/extraだけを1回のsetValuesで更新し、元の手数料率・レートを維持する', () => {
  seedBalls('A店', 'カード1', 12000);
  const data = validAdd();
  context.cashHandle(data);
  const before = lastRow();
  // 店設定を変更しても、既存行の元レート28玉・手数料2%を維持する。
  shops = [{name: 'A店', kokan: 30, feePct: 0}];
  sheet.setValuesCalls = [];

  const result = context.cashHandle({action: 'cashEdit', id: data.id, version: 1, base: 20000, extra: 1000});
  assertResult(result, data.id);
  assert.equal(sheet.setValuesCalls.length, 1);
  assert.equal(sheet.setValuesCalls[0].col, 7);
  assert.equal(sheet.setValuesCalls[0].numCols, 4);

  const after = lastRow();
  assert.deepEqual(after.slice(0, 6), before.slice(0, 6));
  assert.equal(after[6], -5880);
  assert.equal(after[7], 21000);
  assert.equal(after[8], '');
  assert.deepEqual(parseMemoCell(after[9]), {
    kokan: 28, uchi: '代1', base: 20000, extra: 1000, feePct: 2, fee: 420, paid: false, version: 2
  });
  assert.equal(after[10], '有効');
  assert.equal(after[11], '');
  assert.equal(balanceOf('A店', 'カード1'), 6120);

  sheet.setValuesCalls = [];
  assert.throws(() => context.cashHandle({action: 'cashEdit', id: data.id, version: 1, base: 10000, extra: 500}), /バージョン/);
  assert.throws(() => context.cashHandle({action: 'cashEdit', id: data.id, version: 2, base: 10000, extra: 0}), /追加金額/);
  assert.throws(() => context.cashHandle({action: 'cashEdit', id: data.id, version: 2, base: 30000, extra: 500}), /手取り/);
  assert.throws(() => context.cashHandle({action: 'cashEdit', id: data.id, version: 2, base: 49000, extra: 1000}), /残高/);
  assert.equal(sheet.setValuesCalls.length, 0);
});

test('cashEdit: 減額でも元レートで玉数を再計算し、回収済・取消・非専用行は拒否する', () => {
  seedBalls('A店', 'カード1', 30000);
  const data = validAdd({uchi: '代1'});
  context.cashHandle(data);
  context.cashHandle({action: 'cashEdit', id: data.id, version: 1, base: 1000, extra: 500});
  assert.equal(lastRow()[6], -420);
  assert.equal(lastRow()[7], 1500);
  assert.deepEqual(parseMemoCell(lastRow()[9]), {
    kokan: 28, uchi: '代1', base: 1000, extra: 500, feePct: 2, fee: 30, paid: false, version: 2
  });

  // 回収済は編集不可。
  context.cashHandle({action: 'cashPaid', id: data.id, version: 2, paid: true});
  assert.throws(() => context.cashHandle({action: 'cashEdit', id: data.id, version: 3, base: 2000, extra: 500}), /回収済/);
  // 回収済は取消不可。
  assert.throws(() => context.cashHandle({action: 'cashVoid', id: data.id, version: 3}), /回収済/);

  const data2 = validAdd();
  context.cashHandle(data2);
  context.cashHandle({action: 'cashVoid', id: data2.id, version: 1});
  assert.throws(() => context.cashHandle({action: 'cashVoid', id: data2.id, version: 2}), /有効な換金行/);
  assert.throws(() => context.cashHandle({action: 'cashEdit', id: data2.id, version: 2, base: 20000, extra: 1000}), /有効な換金行/);

  const seedId = sheet.rows[1][0];
  assert.throws(() => context.cashHandle({action: 'cashEdit', id: seedId, version: 1, base: 2000, extra: 500}), /専用/);
});

test('cashPaid: paidの真偽値だけを更新してversionを進め、古いversionや不正値は拒否する', () => {
  seedBalls('A店', 'カード1', 10000);
  const data = validAdd();
  context.cashHandle(data);
  const before = lastRow();
  sheet.setValuesCalls = [];

  const result = context.cashHandle({action: 'cashPaid', id: data.id, version: 1, paid: true});
  assertResult(result, data.id);
  assert.equal(sheet.setValuesCalls.length, 1);
  assert.equal(sheet.setValuesCalls[0].col, 10);
  assert.equal(sheet.setValuesCalls[0].numCols, 1);
  const after = lastRow();
  assert.deepEqual(after.slice(0, 9), before.slice(0, 9));
  assert.deepEqual(parseMemoCell(after[9]), {
    kokan: 28, uchi: '代1', base: 10000, extra: 500, feePct: 2, fee: 210, paid: true, version: 2
  });
  assert.equal(after[10], '有効');
  assert.equal(after[11], '');

  sheet.setValuesCalls = [];
  assert.throws(() => context.cashHandle({action: 'cashPaid', id: data.id, version: 1, paid: false}), /バージョン/);
  assert.throws(() => context.cashHandle({action: 'cashPaid', id: data.id, version: 2, paid: 'true'}), /真偽値/);
  assert.throws(() => context.cashHandle({action: 'cashPaid', id: data.id, version: 2, paid: 1}), /真偽値/);
  assert.equal(sheet.setValuesCalls.length, 0);

  // 未回収へ戻せる。
  context.cashHandle({action: 'cashPaid', id: data.id, version: 2, paid: false});
  assert.deepEqual(parseMemoCell(lastRow()[9]), {
    kokan: 28, uchi: '代1', base: 10000, extra: 500, feePct: 2, fee: 210, paid: false, version: 3
  });
  assert.doesNotThrow(() => context.cashHandle({action: 'cashPaid', id: data.id, version: 3, paid: true}));

  const data2 = validAdd();
  context.cashHandle(data2);
  context.cashHandle({action: 'cashVoid', id: data2.id, version: 1});
  assert.throws(() => context.cashHandle({action: 'cashPaid', id: data2.id, version: 2, paid: true}), /有効な換金行/);
  const seedId = sheet.rows[1][0];
  assert.throws(() => context.cashHandle({action: 'cashPaid', id: seedId, version: 1, paid: true}), /専用/);
});

test('cashVoid: 1回のsetValuesで状態と取消日時・メモを更新し、残高を戻す', () => {
  seedBalls('A店', 'カード1', 5000);
  const data = validAdd();
  context.cashHandle(data);
  const before = lastRow();
  assert.equal(balanceOf('A店', 'カード1'), 2060);
  sheet.setValuesCalls = [];

  const result = context.cashHandle({action: 'cashVoid', id: data.id, version: 1});
  assertResult(result, data.id);
  assert.equal(sheet.setValuesCalls.length, 1);
  assert.equal(sheet.setValuesCalls[0].col, 10);
  assert.equal(sheet.setValuesCalls[0].numCols, 3);
  const after = lastRow();
  assert.deepEqual(after.slice(0, 9), before.slice(0, 9));
  assert.deepEqual(parseMemoCell(after[9]), {
    kokan: 28, uchi: '代1', base: 10000, extra: 500, feePct: 2, fee: 210, paid: false, version: 2
  });
  assert.equal(after[10], '取消');
  assert.match(after[11], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(balanceOf('A店', 'カード1'), 5000);

  const data2 = validAdd();
  context.cashHandle(data2);
  assert.throws(() => context.cashHandle({action: 'cashVoid', id: data2.id, version: 2}), /バージョン/);
  assert.throws(() => context.cashHandle({action: 'cashVoid', id: data2.id, version: 0}), /バージョン/);
  const seedId = sheet.rows[1][0];
  assert.throws(() => context.cashHandle({action: 'cashVoid', id: seedId, version: 1}), /専用/);
});

test('残高チェックは店・カードごとの有効残高だけを対象にする', () => {
  seedBalls('A店', 'カード1', 3000);
  seedBalls('A店', 'カード2', 5000);
  seedBalls('B店', 'カード1', 5000);
  // カード2の残高は合算されない（2940+?ではなく3220玉要求で拒否）。
  assert.throws(() => context.cashHandle(validAdd({
    card: 'カード1', base: 11000, extra: 500, uchi: '代1'
  })), /残高/);
  // カード1の残高内なら成功する。
  assert.doesNotThrow(() => context.cashHandle(validAdd({
    card: 'カード1', base: 10000, extra: 500, uchi: '代1'
  })));
  assert.equal(balanceOf('A店', 'カード1'), 60);
});

test('cashHandle: 不明なアクションや不正な入力を拒否する', () => {
  assert.throws(() => context.cashHandle(null), /入力/);
  assert.throws(() => context.cashHandle([]), /入力/);
  assert.throws(() => context.cashHandle({action: 'unknown'}), /不明なアクション/);
  assert.throws(() => context.cashHandle({action: 'cashAdd'}), /入力/);
});

if (failures.length) {
  console.error(`\n${failures.length}件失敗 (成功 ${passed}件)`);
  process.exit(1);
}
console.log(`\n全${passed}件成功`);
