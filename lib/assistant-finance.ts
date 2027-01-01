import { airportLevyAccountingDate, isAirportLevyRide } from './airport-levy';

export const ASSISTANT_REPORT_VERSION = 1;
export const validViewerUid = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{10,128}$/.test(value);

export type SummaryRide = { date: string; type: string; amount: number; tip: number; perception?: number; taxiCategory?: string };
export type SummaryExpense = { date: string; amount: number; category: string };
export type SummarySettings = { airportFee: number; companyFee: number };
export type WeeklyFinance = {
  start: string; end: string; courseCount: number; daysWorked: number; expenseCount: number;
  gross: number; serviceFees: number; perceptions: number; airportLevies: number; companyFee: number;
  otherExpenses: number; chargingExpenses?: number; vehicleFinancing: number; vehicleInsurance: number;
  operatingNet: number; netAfterAllRecordedExpenses: number;
};
export type AssistantFinanceReport = { version: number; through: string; weeks: WeeklyFinance[] };
const cents = (n: number) => Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) : 0;
const dateKey = (d: Date) => d.toISOString().slice(0, 10);
function parseDate(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s + 'T12:00:00Z');
  return Number.isFinite(d.getTime()) && dateKey(d) === s ? d : null;
}
function addDays(s: string, days: number) { const d = parseDate(s)!; d.setUTCDate(d.getUTCDate()+days); return dateKey(d); }
function tuesday(s: string) { const d = parseDate(s)!; return addDays(s, -((d.getUTCDay()+5)%7)); }
export function buildAssistantFinanceReport<C extends SummaryRide, S extends SummarySettings>(
  courses: readonly C[], expenses: readonly SummaryExpense[], settings: S,
  through: string, serviceFee: (course: C, settings: S) => number,
): AssistantFinanceReport {
  // Scope: the 2027 plan; never include pre-plan rides or customer identifiers.
  // Use the same Tuesday-to-Monday boundary and Monday levy carry-forward as the app.
  const first = '2027-01-04';
  const last = '2027-12-31';
  const lastDay = parseDate(through) ? (through > last ? last : through) : '';
  const weekly = new Map<string, { row: WeeklyFinance; days: Set<string> }>();
  if (lastDay >= first) {
    for (let start=tuesday(first); start<=lastDay; start=addDays(start,7)) weekly.set(start, {
      days: new Set(), row: { start, end: addDays(start,6), courseCount:0, daysWorked:0, expenseCount:0,
        gross:0, serviceFees:0, perceptions:0, airportLevies:0, companyFee:start >= first ? cents(settings.companyFee) : 0,
        otherExpenses:0, chargingExpenses:0, vehicleFinancing:0, vehicleInsurance:0, operatingNet:0, netAfterAllRecordedExpenses:0 },
    });
  }
  const get = (date: string) => parseDate(date) && date >= first && date <= lastDay ? weekly.get(tuesday(date)) : undefined;
  for (const c of courses) {
    const entry = get(c.date);
    if (entry) {
      entry.row.courseCount++;
      entry.days.add(c.date);
      entry.row.gross += cents(c.amount) + cents(c.tip);
      entry.row.serviceFees += cents(serviceFee(c, settings));
      entry.row.perceptions += cents(c.perception || 0);
    }
    // Even a Monday ride before the plan can be charged on the first Tuesday.
    if (isAirportLevyRide(c) && parseDate(c.date)) {
      const levy = get(airportLevyAccountingDate(c.date));
      if (levy) levy.row.airportLevies += cents(settings.airportFee);
    }
  }
  for (const e of expenses) {
    const entry = get(e.date);
    if (!entry) continue;
    entry.row.expenseCount++;
    if (e.category === 'Assurance') entry.row.vehicleInsurance += cents(e.amount);
    else if (e.category === 'Location ou financement') entry.row.vehicleFinancing += cents(e.amount);
    else {
      entry.row.otherExpenses += cents(e.amount);
      if(e.category === 'Recharge électrique') entry.row.chargingExpenses = (entry.row.chargingExpenses || 0) + cents(e.amount);
    }
  }
  const weeks = [...weekly.values()].map(({row,days}) => {
    row.daysWorked = days.size;
    row.operatingNet = row.gross-row.serviceFees-row.perceptions-row.airportLevies-row.companyFee-row.otherExpenses;
    row.netAfterAllRecordedExpenses = row.operatingNet-row.vehicleFinancing-row.vehicleInsurance;
    const monetary = ['gross','serviceFees','perceptions','airportLevies','companyFee','otherExpenses','vehicleFinancing','vehicleInsurance','operatingNet','netAfterAllRecordedExpenses'] as const;
    for (const field of monetary) row[field] /= 100;
    row.chargingExpenses = (row.chargingExpenses || 0) / 100;
    return row;
  });
  return { version: ASSISTANT_REPORT_VERSION, through: lastDay || through, weeks };
}
