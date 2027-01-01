import assert from "node:assert/strict";
import test, {after} from "node:test";
import {createServer} from "vite";
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false}});
after(()=>vite.close());
const {chargingReceipt,existingChargingExpense,makeChargingExpense,validChargingId}=await vite.ssrLoadModule("/lib/assistant-charging.ts");
const {expenseTotal}=await vite.ssrLoadModule("/lib/expenses.ts");
const id="CE-01-2027002-1234", data={date:"2027-01-02",endDate:"2027-01-03",amountCents:1499,energyHundredths:8663};
test("only session IDs accepted; wallet top-up rejected",()=>{
  assert.ok(validChargingId(id));assert.equal(chargingReceipt("CE-02-2027002-1234",data),null);
  assert.equal(chargingReceipt(id,data).amountCents,1499);
});
test("date, amount, and energy validation",()=>{
  for(const patch of [{date:"2027-02-30"},{endDate:"2027-01-01"},{endDate:"2027-01-20"},{amountCents:0},{amountCents:14.99},{amountCents:100001},{energyHundredths:-1},{energyHundredths:NaN}])assert.equal(chargingReceipt(id,{...data,...patch}),null);
});
test("tax-included actual session counted once on transaction date; no course mutation",()=>{
  const e=makeChargingExpense(id,data);assert.equal(e.date,data.date);assert.equal(e.amount,14.99);assert.equal(e.category,"Recharge électrique");assert.equal(e.payment,"Solde Circuit électrique");
  assert.equal(expenseTotal([e],["2026-12-29","2027-01-04"]),14.99);
  assert.equal(existingChargingExpense([e],id,data),"duplicate");
  assert.equal(existingChargingExpense([e],"CE-01-2027002-5678",data),null);
});
test("manual matching amount and start/end date requires review, not overwrite",()=>{
  const manual={id:"manual",date:"2027-01-03",category:"Recharge électrique",amount:15};
  assert.equal(existingChargingExpense([manual],id,data),"review");
  assert.equal(existingChargingExpense([{...manual,category:"Repas"}],id,data),null);
  assert.equal(existingChargingExpense([{...manual,amount:14,note:id}],id,data),"duplicate");
});
