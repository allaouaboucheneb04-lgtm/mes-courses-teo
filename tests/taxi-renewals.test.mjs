import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "vite";
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false}});
try {
  const {visibleRenewals,renewalAlerts,renewalStatus,dateStamp,daysUntil,normalizeRenewals}=await vite.ssrLoadModule("/lib/taxi-renewals.ts");
  const {mergeDriverData,mergeDriverDataPreferLocal}=await vite.ssrLoadModule("/lib/sync-merge.ts");
  const today="2026-12-16";
  const item=(id,dueDate,alertDays=30)=>({id,title:id,dueDate,alertDays,note:""});
  await test("four default reminders, no invented dates or alerts",()=>{
    assert.equal(visibleRenewals([]).length,4);
    assert.deepEqual(renewalAlerts([],today),[]);
  });
  await test("30-day threshold, today, overdue, custom delay, DST and invalid dates",()=>{
    assert.equal(renewalStatus(item("a","2027-01-15"),today).level,"soon");
    assert.equal(renewalStatus(item("a","2027-01-16"),today).level,"valid");
    assert.equal(renewalStatus(item("a",today),today).level,"overdue");
    assert.equal(renewalStatus(item("a","2026-12-15"),today).days,-1);
    assert.equal(renewalStatus(item("a","2026-12-23",7),today).level,"soon");
    assert.equal(daysUntil("2027-03-15","2027-03-13"),2);
    assert.equal(dateStamp("2026-02-30"),null);
    assert.equal(normalizeRenewals([item("a","2026-02-30")])[0].dueDate,"");
  });
  await test("renewing an expiry clears the old alert; built-in IDs remain unique",()=>{
    assert.equal(renewalAlerts([item("registration","2026-12-17")],today).length,1);
    assert.equal(renewalAlerts([item("registration","2027-12-17")],today).length,0);
    assert.equal(visibleRenewals([item("registration","2027-12-17")]).length,4);
  });
  await test("cloud merge preserves renewals and unrelated data across devices",()=>{
    const base={courses:[],expenses:[],payStatements:[],inspections:[],settings:{},renewals:[]};
    const local={...base,renewals:[item("registration","2027-01-15")]};
    const remote={...base,renewals:[item("mechanical","2027-01-16")]};
    assert.equal(mergeDriverData(base,local,remote).renewals.length,2);
    assert.equal(mergeDriverDataPreferLocal(base,local,remote).renewals.length,2);
  });
} finally {await vite.close();}
