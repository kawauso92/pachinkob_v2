// 登録したラウンド数の打ち間違いだけを拾い、出玉の見積もりの差や特別な当たりは拾わない
const assert = require('node:assert/strict');
const html = require('node:fs').readFileSync(require.resolve('../index.html'), 'utf8');
const mistakes = new Function(html.slice(html.indexOf('function roundMistakes('), html.indexOf('function allRoundMistakes(')) + 'return roundMistakes;')();
const list = text => text.split(' ').map(x => { const [balls, r] = x.split(':'); return { balls: Number(balls), name: r + 'R' }; });
const check = (registered, candidate) => mistakes({ rounds: list(registered) }, candidate && { rounds: list(candidate) }).map(x => [x.balls, x.now, x.right]);
assert.deepEqual(check('420:3 1400:10 5600:4', '420:3 1400:10 5600:40'), [[5600, 4, 40]], '同じ出玉でR数がちがう');
assert.deepEqual(check('396:4 594:6 990:6', '396:4 594:6 990:10'), [[990, 6, 10]]);
assert.deepEqual(check('180:1 368:4 720:8', '360:4 720:8 900:10'), [[180, 1, 2]], '候補に無い出玉は1R出玉から決める');
assert.deepEqual(check('180:2 1370:10', '280:2 1400:10'), [], '出玉の見積もりの差は拾わない');
assert.deepEqual(check('90:1 360:4', '90:2 180:2 360:4 900:10'), [], '1R出玉どおりなら正しい');
assert.deepEqual(check('300:3', '300:3 300:2 1000:10'), [], '候補に同じ出玉が2つあり、どちらかと合えば正しい');
assert.deepEqual([check('300:3', null), mistakes(null, null)], [[], []]);
console.log('PASS: ラウンド数の打ち間違いの判定');
