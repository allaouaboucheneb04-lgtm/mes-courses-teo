/** Only actual Circuit électrique session receipts (CE-01), never wallet top-ups (CE-02). */
export type ChargingReceipt = { date:string; endDate:string; amountCents:number; energyHundredths:number };
export type RechargeExpense = {id:string;date:string;category:string;amount:number;note?:string};
export const validChargingId=(id:unknown):id is string=>typeof id==="string" && /^CE-01-\d{7}-\d{1,12}$/.test(id);
const dateValid=(d:unknown):d is string=>{
  if(typeof d!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(d))return false;
  const v=new Date(d+"T12:00:00Z");
  return !Number.isNaN(v.getTime())&&v.toISOString().slice(0,10)===d;
};
export function chargingReceipt(id:unknown, value:unknown):ChargingReceipt|null {
  if(!validChargingId(id)||!value||typeof value!=="object")return null;
  const v=value as Record<string,unknown>;
  if(!dateValid(v.date)||!dateValid(v.endDate)||v.date>v.endDate)return null;
  const days=(Date.parse(v.endDate)-Date.parse(v.date))/86400000;
  if(days>7||typeof v.amountCents!=="number"||!Number.isSafeInteger(v.amountCents)||v.amountCents<=0||v.amountCents>100000||typeof v.energyHundredths!=="number"||!Number.isSafeInteger(v.energyHundredths)||v.energyHundredths<0||v.energyHundredths>100000)return null;
  return {date:v.date,endDate:v.endDate,amountCents:v.amountCents,energyHundredths:v.energyHundredths};
}
export function receiptExpenseId(id:string){return "circuit-"+id;}
export function existingChargingExpense(expenses:readonly RechargeExpense[],id:string,receipt:ChargingReceipt):"duplicate"|"review"|null {
  if(expenses.some(e=>e.id===receiptExpenseId(id)||e.note?.includes(id)))return "duplicate";
  // A legacy manual entry with a compatible date and amount is ambiguous.
  // Do not change or double-count it. The owner can resolve manually.
  if(expenses.some(e=>!e.id.startsWith("circuit-")&&e.category==="Recharge électrique"&&(e.date===receipt.date||e.date===receipt.endDate)&&Math.abs(Math.round(e.amount*100)-receipt.amountCents)<=1))return "review";
  return null;
}
export const makeChargingExpense=(id:string,r:ChargingReceipt)=>({
  id:receiptExpenseId(id),date:r.date,category:"Recharge électrique" as const,
  amount:r.amountCents/100,payment:"Solde Circuit électrique" as const,
  note:"Circuit électrique · "+id+" · "+(r.energyHundredths/100).toFixed(2).replace(".",",")+" kWh · reçu Gmail",
});
