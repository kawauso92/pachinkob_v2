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

// 1年使っていない台：最近の記録がある台・大リストの台・試し打ちは消す対象にしない
const unused = new Function('isTrialKishuName', html.slice(html.indexOf('function unusedKishus('), html.indexOf('function currentUnusedKishus(')) + 'return unusedKishus;')(n => n === '試し打ち');
const kishus = ['使用中', '去年だけ', '記録なし', '候補の台', '試し打ち'].map(name => ({ name }));
const records = [{ kishu: '使用中', date: '2025-12-25' }, { kishu: '去年だけ', date: '2025-12-24' }];
const names = (r, c) => unused(kishus, r, c, '2026-12-25').map(k => k.name);
assert.deepEqual(names(records, [{ name: '候補の台' }]), ['去年だけ', '記録なし']);
assert.deepEqual([names([], [{ name: '候補の台' }]), names(records, [])], [[], []], '記録か候補を読めていなければ何も出さない');
console.log('PASS: ラウンド数の打ち間違いと、1年使っていない台の判定');
