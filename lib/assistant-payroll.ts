import type { PayRow, PayStatement } from "./payroll-document";
import { isCardPayment } from "./teo-payment";
import { normalizeCouponReference } from "./coupon-payroll";
import { cardPayrollDifference } from "./photo-tip";
import { matchPayrollRows, isExactPayrollMatch } from "./payroll-matching";
import { getPayrollCourseDates } from "./payroll-dates";
export type PayrollCourse = {type:"taxi"|"adapte"; date:string; amount:number; tip:number; payment:string; tipPending?:boolean; hob?:string; teoId?:string; couponStatus?:string; couponNumber?:string; couponAccount?:string; verifiedBillId?:string};
export const normalizeHob = (value?: string) =>
  (value || "").trim().toUpperCase().replace(/\s+/g, "");
export const isCouponPayRow = (row: PayRow) =>
  row.type === "taxi" && row.paymentKind === "coupon";
export const isDepositedCoupon = (course: PayrollCourse) =>
  course.type === "taxi" &&
  course.payment === "Coupon" &&
  course.couponStatus === "deposited";
export const isPayrollCourse = (course: PayrollCourse) =>
  course.type === "adapte" ||
  isCardPayment(course.payment) ||
  isDepositedCoupon(course);
export const payrollCourseMatchesRow = (course: PayrollCourse, row: PayRow) => {
  if (course.type !== row.type || course.date !== row.date) return false;
  if (row.type === "adapte")
    return normalizeHob(row.key) === normalizeHob(course.hob);
  if (isCouponPayRow(row)) {
    if (!isDepositedCoupon(course)) return false;
    const rowCoupon = normalizeCouponReference(row.couponNumber || row.key);
    const rowAccount = normalizeCouponReference(row.couponAccount);
    const courseCoupon = normalizeCouponReference(course.couponNumber);
    const courseAccount = normalizeCouponReference(course.couponAccount);
    if (!rowCoupon && !rowAccount) return false;
    return (
      (!rowCoupon || rowCoupon === courseCoupon) &&
      (!rowAccount || rowAccount === courseAccount)
    );
  }
  return (
    isCardPayment(course.payment) &&
    (!course.teoId || course.teoId === row.key)
  );
};
export const payrollDifference = (course: PayrollCourse, row: PayRow) => {
  if (row.type === "adapte") return Math.abs(course.amount - row.amount);
  if (isCouponPayRow(row))
    return Math.abs(course.amount + course.tip - (row.amount + row.tip));
  return cardPayrollDifference(course, row);
};

export type PayrollReport = {version:1;from:string;through:string;complete:boolean;courses:PayrollCourse[];bills:string[]};
export function buildPayrollReport(courses:readonly PayrollCourse[], statements:readonly {id:string;periodEnd:string;invoiceDate:string}[], through:string):PayrollReport {
  const day=new Date(through+"T12:00:00Z"); day.setUTCDate(day.getUTCDate()-89); const from=day.toISOString().slice(0,10);
  const eligible=courses.filter(c=>c.date>=from && c.date<=through && isPayrollCourse(c));
  // Preserve only fields that participate in matching. Cap the report safely rather than silently truncating.
  const bounded=eligible.length<=1800;
  const str=(v:unknown)=>typeof v==="string" && v.length<=100 ? v : "";
  let complete=bounded && eligible.every(c=>Number.isFinite(c.amount)&&Number.isFinite(c.tip)&&[c.payment,c.hob,c.teoId,c.couponNumber,c.couponAccount,c.verifiedBillId].every(v=>v===undefined || (typeof v==="string"&&v.length<=100)));
  const rows=complete?eligible.map(c=>({type:c.type,date:c.date,amount:c.amount,tip:c.tip,payment:str(c.payment),tipPending:c.tipPending===true,hob:str(c.hob),teoId:str(c.teoId),couponStatus:str(c.couponStatus),couponNumber:str(c.couponNumber),couponAccount:str(c.couponAccount),verifiedBillId:str(c.verifiedBillId)})):[];
  if(new TextEncoder().encode(JSON.stringify(rows)).length>600000){complete=false;rows.length=0;}
  const bills=statements.filter(b=>b.periodEnd>=from||b.invoiceDate>=from).map(b=>b.id).filter(id=>/^BILL\d{1,20}$/.test(id)).slice(0,2000);
  return {version:1,from,through,complete,courses:rows,bills};
}
export function comparePayrollReport(report:PayrollReport,statement:PayStatement) {
  const dates=getPayrollCourseDates(statement.rows);
  if(!report.complete || !dates.length || dates.some(d=>d<report.from || d>report.through))return null;
  const eligible=report.courses.filter(c=>dates.includes(c.date)&&(!c.verifiedBillId||c.verifiedBillId===statement.id));
  const allocation=matchPayrollRows(eligible,statement.rows,payrollCourseMatchesRow,payrollDifference);
  const rows=statement.rows.map((row,i)=>{const index=allocation.assigned.get(i); const c=index===undefined?null:eligible[index];return {row,course:c,status:!c?"missing-app":isExactPayrollMatch(payrollDifference(c,row))?"ok":"different"};});
  const missingPay=eligible.filter((_,i)=>!allocation.used.has(i));
  return {rows,missingPay};
}
