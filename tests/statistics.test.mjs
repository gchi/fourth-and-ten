import test from 'node:test';
import assert from 'node:assert/strict';
import {aggregateStatistics,normalizeOutcome,scoreVote,summarize} from '../lib/statistics.ts';
const at='2026-11-20T12:00:00Z',close='2026-11-21T12:00:00Z',settled='2026-11-21T13:00:00Z';
const vote=(overrides={})=>({user:'private-user',name:'Alex',round:'round',updated:at,ticker:'A',event:'E',title:'A wins',category:'Moneyline',side:'yes',direction:1,price:2/3,quotedAt:at,...overrides});
const outcome=(ticker='A',result='yes')=>normalizeOutcome({ticker,market_type:'binary',status:'finalized',result,settlement_value_dollars:result==='yes'?'1.0000':'0.0000',notional_value_dollars:'1.0000',close_time:close,settlement_ts:settled},ticker,settled);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);
test('ten votes at -200 each retain their weight and earn five hypothetical units',()=>{
  const [p]=aggregateStatistics(Array.from({length:10},()=>vote()),new Map([['A',outcome()]]));
  assert.equal(p.up.wins,10);assert.equal(p.up.accuracy,1);near(p.up.expectedAccuracy,2/3);near(p.up.edge,1/3);
  near(p.up.profitUnits,5);near(p.up.roi,.5);assert.equal(p.up.markets,1);assert.equal(p.up.events,1);assert.equal(p.records[0].votes,10);
  assert.doesNotMatch(JSON.stringify(p),/private-user/);
});
test('mixed odds, mixed outcomes, and changing prices use each vote rather than averaged odds',()=>{
  const votes=[...Array.from({length:2},()=>vote()),...Array.from({length:3},()=>vote({ticker:'B',price:.75})),...Array.from({length:5},()=>vote({ticker:'C',price:.8}))];
  const [p]=aggregateStatistics(votes,new Map([['A',outcome()],['B',outcome('B','no')],['C',outcome('C')]]));
  near(p.up.accuracy,.7);near(p.up.expectedAccuracy,(2*(2/3)+3*.75+5*.8)/10);near(p.up.profitUnits,-.75);near(p.up.roi,-.075);
  const [moving]=aggregateStatistics([vote({price:.5}),vote({price:.8,quotedAt:'2026-11-20T13:00:00Z'})],new Map([['A',outcome()]]));
  near(moving.up.profitUnits,1.25);assert.equal(moving.records.length,2);
});
test('No picks and downvotes are scored against the exact selected side; no downvote ROI',()=>{
  const records=[scoreVote(vote({side:'no',price:.4}),outcome('A','no')),scoreVote(vote({direction:-1}),outcome('A','no'))];
  assert.ok(records.every(r=>r.status==='won'));near(summarize(records,1).profitUnits,1.5);
  const down=summarize(records,-1);assert.equal(down.accuracy,1);near(down.expectedAccuracy,1/3);assert.equal(down.roi,null);assert.equal(down.profitUnits,null);
  assert.equal(scoreVote(vote({side:'no',direction:-1}),outcome('A','no')).status,'lost');
});
test('odds metrics use only the same priced subset; missing prices still count in accuracy',()=>{
  const [p]=aggregateStatistics([vote({price:null}),vote({ticker:'B',price:.8})],new Map([['A',outcome()],['B',outcome('B','no')]]));
  assert.equal(p.up.accuracy,.5);assert.equal(p.up.pricedAccuracy,0);near(p.up.expectedAccuracy,.8);near(p.up.edge,-.8);assert.equal(p.up.missingPrices,1);assert.equal(p.up.roi,-1);
});
test('pending, unavailable, partial settlements and late or undated votes are never losses',()=>{
  const pending={...outcome(),kind:'pending',result:null};
  const excluded=normalizeOutcome({ticker:'A',market_type:'binary',status:'finalized',result:'scalar',settlement_value_dollars:'.5'},'A',settled);
  const records=[scoreVote(vote(),pending),scoreVote(vote()),scoreVote(vote(),excluded),scoreVote(vote({quotedAt:close}),outcome()),scoreVote(vote({quotedAt:null}),outcome())];
  assert.deepEqual(records.map(r=>r.status),['pending','unavailable','excluded','unverified','unverified']);
  const m=summarize(records,1);assert.equal(m.scoredVotes,0);assert.equal(m.accuracy,null);assert.equal(m.roi,null);assert.equal(m.losses,0);
});
test('provisional/determined and inconsistent dollar payouts cannot become wins',()=>{
  const raw={ticker:'A',market_type:'binary',status:'finalized',result:'yes',settlement_value_dollars:'1.0000'};
  assert.equal(normalizeOutcome({...raw,is_provisional:true},'A',settled).kind,'pending');
  assert.equal(normalizeOutcome({...raw,status:'determined'},'A',settled).kind,'pending');
  assert.equal(normalizeOutcome({...raw,settlement_value_dollars:'.5'},'A',settled).kind,'excluded');
  assert.equal(normalizeOutcome({...raw,settlement_value_dollars:null},'A',settled).kind,'excluded');
  assert.equal(normalizeOutcome({...raw,result:'no',settlement_value_dollars:''},'A',settled).kind,'excluded');
  assert.throws(()=>normalizeOutcome(raw,'OTHER',settled),/mismatch/);
});
test('accounts with the same name stay separate; current names do not split lifetime totals',()=>{
  const people=aggregateStatistics([vote(),vote({user:'private-other'}),vote({round:'next',name:'Alex renamed',updated:settled})],new Map([['A',outcome()]]));
  assert.equal(people.length,2);assert.equal(people[0].name,'Alex renamed');assert.equal(people[0].up.scoredVotes,2);assert.equal(people[0].up.rounds,2);assert.equal(people[0].up.markets,1);
});
test('audit preview limits do not truncate lifetime metrics',()=>{
  const votes=Array.from({length:220},(_,i)=>vote({round:`round-${i}`}));const [p]=aggregateStatistics(votes,new Map([['A',outcome()]]));
  assert.equal(p.recordCount,220);assert.equal(p.records.length,200);assert.equal(p.up.scoredVotes,220);
});
