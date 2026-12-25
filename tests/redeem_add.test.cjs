// 換金の額面：押した金額を足し、残高で換金できる額を超えない
const assert = require('node:assert/strict');
const html = require('node:fs').readFileSync(require.resolve('../index.html'), 'utf8');
const src = html.slice(html.indexOf('function setRedeemAmount('), html.indexOf('function updateRedeemPreview('));
const input = { value: '' };
const run = max => new Function('document', 'stockRedeem', 'updateRedeemPreview', src + 'return { setRedeemAmount, addRedeemAmount };')({ getElementById: () => input }, { max }, () => {});
const { setRedeemAmount, addRedeemAmount } = run(16500);
[10000, 5000, 1000, 500].forEach(addRedeemAmount);
assert.equal(Number(input.value), 16500, '押した分だけ増える');
addRedeemAmount(500);
assert.equal(Number(input.value), 16500, '上限を超える分は足さない');
setRedeemAmount(0);
assert.equal(input.value, '', '0に戻す');
addRedeemAmount(500); addRedeemAmount(500);
assert.equal(Number(input.value), 1000, '同じボタンを続けて押せる');
console.log('PASS: 換金の足し算');
