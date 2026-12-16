export type TaxiRenewal = {
  id: string;
  title: string;
  dueDate: string;
  alertDays: number;
  note: string;
};

export const DEFAULT_RENEWALS: ReadonlyArray<{id:string;title:string}> = [
  {id:"registration", title:"Immatriculation"},
  {id:"mechanical", title:"Vérification mécanique"},
  {id:"taximeter", title:"Taximètre"},
  {id:"authorization", title:"Autorisation du véhicule"},
];

const DAY = 86_400_000;
export function dateStamp(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(date) && new Date(date).toISOString().slice(0,10) === value ? date : null;
}
export function daysUntil(dueDate: string, currentDate: string): number | null {
  const due = dateStamp(dueDate), today = dateStamp(currentDate);
  return due === null || today === null ? null : Math.round((due-today)/DAY);
}
export function normalizeRenewals(input: unknown): TaxiRenewal[] {
  if (!Array.isArray(input)) return [];
  const result = new Map<string, TaxiRenewal>();
  for (const entry of input) {
    if (!entry || typeof entry.id !== "string" || !entry.id || typeof entry.title !== "string") continue;
    const title = DEFAULT_RENEWALS.find(item=>item.id===entry.id)?.title || entry.title.trim().slice(0,100);
    if (!title) continue;
    result.set(entry.id, {id:entry.id, title, dueDate:typeof entry.dueDate==="string" && dateStamp(entry.dueDate)!==null ? entry.dueDate : "", alertDays:Number.isInteger(entry.alertDays) && entry.alertDays>=1 && entry.alertDays<=365 ? entry.alertDays : 30, note:typeof entry.note==="string" ? entry.note.slice(0,500) : ""});
  }
  return [...result.values()];
}
export function visibleRenewals(saved: TaxiRenewal[]): TaxiRenewal[] {
  const entries = normalizeRenewals(saved);
  return [...DEFAULT_RENEWALS.map(item=>entries.find(entry=>entry.id===item.id) || {...item,dueDate:"",alertDays:30,note:""}), ...entries.filter(entry=>!DEFAULT_RENEWALS.some(item=>item.id===entry.id))];
}
export function renewalStatus(renewal: TaxiRenewal, currentDate: string) {
  const days = daysUntil(renewal.dueDate,currentDate);
  if (days===null) return {days, level:"unset" as const, label:"Date à renseigner"};
  if (days<0) return {days, level:"overdue" as const, label:"Expiré depuis "+Math.abs(days)+" j"};
  if (days===0) return {days, level:"overdue" as const, label:"Échéance aujourd’hui"};
  if (days<=renewal.alertDays) return {days, level:"soon" as const, label:"Dans "+days+" j"};
  return {days, level:"valid" as const, label:"Dans "+days+" j"};
}
export function renewalAlerts(saved: TaxiRenewal[], currentDate: string) {
  return visibleRenewals(saved).map(renewal=>({...renewal,...renewalStatus(renewal,currentDate)}))
    .filter(item=>item.level==="overdue" || item.level==="soon")
    .sort((a,b)=>(a.days??0)-(b.days??0)||a.title.localeCompare(b.title));
}
export function formatRenewalDate(date: string) {
  return dateStamp(date)===null ? "Non renseignée" : new Intl.DateTimeFormat("fr-CA",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(date+"T00:00:00Z"));
}
