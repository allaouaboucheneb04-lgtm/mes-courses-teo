import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {readFileSync} from 'node:fs';
const server=await createServer({configFile:false,server:{middlewareMode:true,hmr:false}});
const {buildAssistantFinanceReport,validViewerUid}=await server.ssrLoadModule('/lib/assistant-finance.ts');
const settings={airportFee:6.44,companyFee:200};
const fee=r=>r.amount*0.1;
const rides=[{id:'never-share-ride',hob:'never-share-hob',date:'2027-01-04',type:'taxi',taxiCategory:'aeroport',amount:100,tip:5}, {date:'2027-01-05',type:'taxi',taxiCategory:'aeroport',amount:100,tip:10}, {date:'2027-01-11',type:'taxi',taxiCategory:'aeroport',amount:100,tip:0}, {date:'2027-01-12',type:'adapte',amount:50,tip:0,perception:5}, {date:'2027-01-01',type:'taxi',amount:50,tip:0}, {date:'2027-01-20',type:'taxi',amount:500,tip:0}];
const expenses=[{date:'2027-01-06',category:'Recharge électrique',amount:20,note:'never-share-note'},{date:'2027-01-07',category:'Location ou financement',amount:100},{date:'2027-01-08',category:'Assurance',amount:40}];
test('weekly totals, Monday levy carry-forward and pre-financing net',()=>{
  const r=buildAssistantFinanceReport(rides,expenses,settings,'2027-01-12',fee);
  const [partial,w,next]=r.weeks;
  assert.equal(partial.start,'2026-12-29');assert.equal(partial.gross,105);assert.equal(partial.companyFee,0); assert.equal(partial.airportLevies,0);
  assert.equal(w.start,'2027-01-05'); assert.equal(w.end,'2027-01-11');assert.equal(w.gross,210);assert.equal(w.daysWorked,2);assert.equal(w.courseCount,2);assert.equal(w.airportLevies,12.88);assert.equal(w.chargingExpenses,20);assert.equal(w.otherExpenses,20);assert.equal(w.operatingNet,-42.88);assert.equal(w.netAfterAllRecordedExpenses,-182.88);
  assert.equal(next.airportLevies,6.44);assert.equal(next.gross,50);assert.equal(next.perceptions,5);
  assert.ok(!JSON.stringify(r).includes('never-share'));assert.equal(r.through,'2027-01-12');
});
test('modified and deleted course recalculate from canonical source',()=>{
  const baseline=buildAssistantFinanceReport(rides,expenses,settings,'2027-01-12',fee);
  const changed=buildAssistantFinanceReport(rides.filter(x=>x.date!=='2027-01-11').map(x=>x.date==='2027-01-05'?{...x,amount:150}:x),expenses,settings,'2027-01-12',fee);
  assert.equal(changed.weeks[1].gross,160); assert.equal(changed.weeks[1].courseCount,1);assert.equal(changed.weeks[2].airportLevies,0); assert.notEqual(changed.weeks[1].operatingNet,baseline.weeks[1].operatingNet);
});
test('pairing identifiers cannot contain path separators',()=>{assert.equal(validViewerUid('abcdef123456'),true);assert.equal(validViewerUid('abc/def123456'),false);assert.equal(validViewerUid(null),false);});
test('only the exact report grants get; canonical writes and revocation enforce source revision',()=>{
  const rules=readFileSync(new URL('../firestore.rules',import.meta.url),'utf8');
  assert.match(rules,/match \/drivers\/\{driverId\}\/assistantFinance\/report/);assert.match(rules,/allow get: if request.auth != null/);assert.match(rules,/settings\.assistantViewerUid == request\.auth\.uid/);assert.match(rules,/updatedAt == resource\.data\.sourceUpdatedAt/);
  const page=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8'); assert.equal((page.match(/publishAssistantReport\(transaction, owner.uid, result, remote\)/g)||[]).length,2);
});
test.after(async()=>{await server.close();});
