// 年別集計、報酬と途中換金の独立管理を確認する。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const context = vm.createContext({
  window: { addEventListener() {} },
  document: { addEventListener() {}, getElementById() { return {}; }, querySelectorAll() { return []; } },
  console,
  setTimeout() {},
});
vm.runInContext(script, context);
const {buildSettlementGroups, settlementUnpaidReward, settlementClaimDue, recordsForYear} = context;
const opts = {startDate:'2026-12-17',today:'2026-12-18'};
const day = {date:opts.startDate, uchi:'代1'};
const records = [{...day, hoshu:8500}, {...day, hoshu:0}, {...day,date:'2025-12-17',hoshu:7000}];
const claims = [1,2].map(id => ({...day,id,extra:500,paid:false}));
assert.equal(recordsForYear(records,2026).length,2);
const groups = buildSettlementGroups(records,claims,[],opts);
assert.equal(groups[0].count,2);
assert.equal(settlementUnpaidReward(groups),8500);
assert.equal(settlementClaimDue(groups),1000);
const paid = [{...day,amount:8500}];
const after = buildSettlementGroups(records,claims,paid,opts);
assert.equal(settlementUnpaidReward(after),0);
assert.equal(settlementClaimDue(after),1000);
const removed = buildSettlementGroups([],[],paid,opts)[0];
assert.ok(removed.amountChanged && removed.outstanding);
assert.equal(buildSettlementGroups([],claims,[],opts)[0].outstanding,true);
assert.equal(settlementUnpaidReward(buildSettlementGroups(records,[],[],{...opts,today:day.date})),0);
assert.equal(buildSettlementGroups(records,[],[],{...opts,payStatus:'error'})[0].state,'unknown');
assert.equal(context.encodeActionArg("A'B"),'A%27B');
