"use client";
import { isExactPayrollMatch, matchPayrollRows } from "@/lib/payroll-matching";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { doc, collection, query, where, onSnapshot, runTransaction, serverTimestamp, type Transaction } from "firebase/firestore";
import { parsePayrollText, readPayrollPdf, auditPayrollTotal, type PayRow, type PayStatement } from "@/lib/payroll-document";
import { normalizeHob, isCouponPayRow, isDepositedCoupon, isPayrollCourse, payrollCourseMatchesRow, payrollDifference, buildPayrollReport } from "@/lib/assistant-payroll";
import { buildAssistantFinanceReport, validViewerUid } from "@/lib/assistant-finance";
import { auth, db } from "./firebase";
import { matchesHistoryType, matchesHistorySearch, type HistoryTypeFilter } from "@/lib/history-search";
import { matchesHistoryPayment, type HistoryPaymentFilter } from "@/lib/history-payment";
import { availableCustomPaymentMethods, customPaymentFeeAmount, customPaymentNameError, customPaymentRateError, formatPaymentMethodName, getCustomPaymentRate, isStandardPaymentMethod, normalizeCustomPaymentFees, normalizeCustomPaymentMethods, samePaymentMethod, setCustomPaymentRate } from "@/lib/custom-payments";
import { matchesCourseActivity, type CourseActivity } from "@/lib/course-activity";
import { getPayrollCourseDates } from "@/lib/payroll-dates";
import { chargingReceipt, existingChargingExpense, makeChargingExpense } from "@/lib/assistant-charging";
import { expenseTotal, weeklyCompanyFeeTotal } from "@/lib/expenses";
import { airportLevyTotal, airportLevyDayBreakdown, airportLevyAccountingDate } from "@/lib/airport-levy";
import { isCardPayment, isImportableTeoPayment } from "@/lib/teo-payment";
import { resolvePhotoTip } from "@/lib/photo-tip";
import { parsePhotoDate } from "@/lib/photo-date";
import SevPage, { SevCheckbox } from "@/components/sev-page";
import VehicleInspectionPage from "@/components/vehicle-inspection-page";
import type { VehicleInspection } from "@/lib/vehicle-inspection";
import StatisticsPage from "@/components/statistics-page";
import HomeDashboard from "@/components/home-dashboard";
import TaxiRenewalsPage from "@/components/taxi-renewals-page";
import HelpCenter from "@/components/help-center";
import GpsPage,{GpsHomeSummary} from "@/components/gps-page";
import {summarizeHomePeriod} from "@/lib/home-period";
import { normalizeRenewals, type TaxiRenewal } from "@/lib/taxi-renewals";
import { House, ListOrdered, BadgeCheck, LayoutGrid, Plus, BarChart3, ShieldCheck, ReceiptText, Settings2, ClipboardCheck, ChevronRight, Mic } from "lucide-react";
import DateRangePicker, { DateRangeField } from "@/components/date-range-picker";
import SharedPayroll from "@/components/shared-payroll";
import PayrollOverview from "@/components/payroll-overview";
import { mergeDriverData, mergeDriverDataPreferLocal, sameData, SyncConflict } from "@/lib/sync-merge";
import { reconcileVerification } from "@/lib/verification";
import { photoCandidateError, photoDuplicateStatus, photoCategory, photoScreenContent, uniquePhotoCandidates, photoPreviewDuplicateStatus } from "@/lib/photo-import";
import { defaultTaxiCategory, retainBankReceipt, validBankReceipt } from "@/lib/payroll-summary";
import {
  normalizeCouponReference,
} from "@/lib/coupon-payroll";
type CouponStatus = "deposited" | "pending" | "fuel";
type Course = {
  id: string;
  type: "taxi" | "adapte";
  date: string;
  amount: number;
  tip: number;
  tipPending?: boolean;
  sourceFingerprint?: string;
  sourceContentFingerprint?: string;
  payment: string;
  duration?: number;
  billedDuration?: number;
  longMileage?: boolean;
  mileageBaseAmount?: number;
  hob?: string;
  perception?: number;
  start?: string;
  end?: string;
  teoId?: string;
  taxiCategory?: "centre-ville" | "aeroport";
  couponStatus?: CouponStatus;
  couponNumber?: string;
  couponAccount?: string;
  verified?: boolean;
  sevAdded?: boolean;
  sevTaxExempt?: boolean;
  sevLevyCount?: number;
  verifiedBillId?: string;
  verifiedAt?: string;
};
type TaxiExpense = {
  id: string;
  date: string;
  category:
    | "Essence"
    | "Recharge électrique"
    | "Lavage"
    | "Entretien et réparation"
    | "Assurance"
    | "Location ou financement"
    | "Stationnement"
    | "Permis et immatriculation"
    | "Repas"
    | "Autre";
  amount: number;
  payment: "Carte" | "Espèces" | "Compte bancaire" | "Solde Circuit électrique";
  note?: string;
};
type AppSettings = {
  cardFee: number;
  machineFee: number;
  adaptedRate: number;
  adaptedMinimum: number;
  adaptedFee: number;
  airportFee: number;
  airportEnabled: boolean;
  defaultTaxiCategory: "centre-ville" | "aeroport";
  adaptedEnabled: boolean;
  dailyGoalEnabled: boolean;
  dailyGoalMode: "same" | "custom";
  dailyGoals: number[];
  companyFee: number;
  customPaymentMethods: string[];
  customPaymentFees: Record<string, number>;
  assistantViewerUid?: string | null;
  assistantPayrollEnabled?: boolean;
  assistantChargingEnabled?: boolean;
};
type PhotoCourse = {
  id: string;
  date: string;
  total: string;
  tip: string;
  category: "centre-ville" | "aeroport";
  selected: boolean;
  alreadyRecorded?: boolean;
  sourceFingerprint?: string;
  sourceContentFingerprint?: string;
};
const DEFAULT_SETTINGS: AppSettings = {
  cardFee: 5.51,
  machineFee: 2.5,
  adaptedRate: 59.46,
  adaptedMinimum: 2,
  adaptedFee: 13.797,
  airportFee: 6.44,
  airportEnabled: true,
  defaultTaxiCategory: "centre-ville",
  adaptedEnabled: true,
  dailyGoalEnabled: false,
  dailyGoalMode: "same",
  dailyGoals: [250, 250, 250, 250, 250, 250, 250],
  companyFee: 0,
  customPaymentMethods: [],
  customPaymentFees: {},
  assistantViewerUid: null,
  assistantPayrollEnabled: false,
  assistantChargingEnabled: false,
};
const GOAL_DAYS = [
  "Lundi",
  "Mardi",
  "Mercredi",
  "Jeudi",
  "Vendredi",
  "Samedi",
  "Dimanche",
];
const COUPON_STATUS_LABELS: Record<CouponStatus, string> = {
  deposited: "Déposé dans l’app Téo",
  pending: "Non déposé",
  fuel: "Utilisé pour l’essence",
};
const EXPENSE_CATEGORIES: TaxiExpense["category"][] = [
  "Essence",
  "Recharge électrique",
  "Lavage",
  "Entretien et réparation",
  "Assurance",
  "Location ou financement",
  "Stationnement",
  "Permis et immatriculation",
  "Repas",
  "Autre",
];
const EXPENSE_ICONS: Record<TaxiExpense["category"], string> = {
  Essence: "⛽",
  "Recharge électrique": "🔌",
  Lavage: "🧽",
  "Entretien et réparation": "🔧",
  Assurance: "🛡️",
  "Location ou financement": "🚘",
  Stationnement: "🅿️",
  "Permis et immatriculation": "📄",
  Repas: "🍽️",
  Autre: "🧾",
};
const money = (v: number) =>
  new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" }).format(
    v || 0,
  );
const parseMoneyInput = (value: string) =>
  Number(value.trim().replace(/\s/g, "").replace(",", ".")) || 0;
const autoCommaMoneyInput = (value: string) => {
  const digits = value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  if (!digits) return "";
  const padded = digits.padStart(3, "0");
  return `${padded.slice(0, -2)},${padded.slice(-2)}`;
};
const formatMoneyInput = (value: string | number) => {
  if (value === "") return "";
  return parseMoneyInput(String(value)).toFixed(2).replace(".", ",");
};
const formatCourseDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "Sélectionner une date";
  return new Intl.DateTimeFormat("fr-CA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`));
};

const today = () => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const dateParts = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );

  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
};
const torontoDateTime = (value: Date) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(value)
      .map(({ type, value: part }) => [type, part]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
};
const defaultAdaptedTimes = () => {
  const now = new Date();
  const twoHoursEarlier = new Date(now.getTime() - 2 * 60 * 60 * 1000);
  return {
    date: torontoDateTime(twoHoursEarlier).date,
    start: torontoDateTime(twoHoursEarlier).time,
    end: torontoDateTime(now).time,
  };
};
const addHoursToTime = (time: string, hours: number) => {
  if (!/^\d{2}:\d{2}$/.test(time)) return "";
  const [hour, minute] = time.split(":").map(Number);
  if (hour > 23 || minute > 59) return "";
  return `${String((hour + hours + 24) % 24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
};
const courseEmoji = (course: Course) => {
  if (course.type === "adapte") return "♿";
  if (isCardPayment(course.payment)) return "💳";
  if (course.payment === "Espèces" || course.payment === "Comptant")
    return "💵";
  if (course.payment === "Coupon") return "🎟️";
  if (course.payment === "Machine crédit" || course.payment === "Autre")
    return "🧾";
  return "🚕";
};
const couponStatusOf = (course: Course): CouponStatus =>
  course.couponStatus === "deposited" || course.couponStatus === "fuel"
    ? course.couponStatus
    : "pending";
const payRowTitle = (row: PayRow) => {
  if (row.type === "adapte") return row.key;
  if (isCouponPayRow(row))
    return `Coupon ${row.couponNumber || row.key || "sans numéro"}`;
  return row.key === "Course carte"
    ? "Course Téo / carte"
    : `Course Téo ${row.key}`;
};
const round2 = (value: number) =>
  Math.round((value + Number.EPSILON) * 100) / 100;
const serviceFee = (course: Course, settings: AppSettings) => {
  const gross = course.amount + course.tip;
  if (course.type === "adapte")
    return round2((course.amount * settings.adaptedFee) / 100);
  let fee = 0;
  if (isCardPayment(course.payment) || course.payment === "Coupon")
    fee = (gross * settings.cardFee) / 100;
  else if (course.payment === "Machine crédit" || course.payment === "Autre")
    fee = (gross * settings.machineFee) / 100;
  else
    fee = customPaymentFeeAmount(gross, course.payment, settings.customPaymentFees);
  return round2(fee);
};
const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const tuesdayWeekForDate = (value: string) => {
  const selected = new Date(`${value}T12:00:00`),
    start = new Date(
      selected.getFullYear(),
      selected.getMonth(),
      selected.getDate(),
    );
  start.setDate(start.getDate() - ((start.getDay() - 2 + 7) % 7));
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  return { start: dateKey(start), end: dateKey(end) };
};
const currentTuesdayWeek = () => tuesdayWeekForDate(today());
const mondayWeekForDate = (value: string) => {
  const selected = new Date(`${value}T12:00:00`),
    start = new Date(
      selected.getFullYear(),
      selected.getMonth(),
      selected.getDate(),
    );
  start.setDate(start.getDate() - ((start.getDay() - 1 + 7) % 7));
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const invoice = new Date(end);
  invoice.setDate(invoice.getDate() + 1);
  return {
    start: dateKey(start),
    end: dateKey(end),
    invoice: dateKey(invoice),
  };
};
const formatSettingNumber = (value: number, decimals = 2) =>
  Number(value || 0).toLocaleString("fr-CA", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

function SettingsNumberInput({
  value,
  onValue,
  decimals = 2,
}: {
  value: number;
  onValue: (value: number) => void;
  decimals?: number;
}) {
  const [draft, setDraft] = useState(() => formatSettingNumber(value, decimals));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(formatSettingNumber(value, decimals));
  }, [value, decimals, editing]);
  const read = (raw: string) => Number(raw.replace(/\s/g, "").replace(",", "."));
  return (
    <input
      type="text"
      inputMode="decimal"
      value={editing ? draft : formatSettingNumber(value, decimals)}
      onFocus={() => setEditing(true)}
      onChange={(event) => {
        const next = event.target.value;
        if (!/^\d*(?:[,.]\d*)?$/.test(next)) return;
        setDraft(next);
        const parsed = read(next);
        if (next && Number.isFinite(parsed)) onValue(parsed);
      }}
      onBlur={() => {
        const parsed = read(draft);
        if (Number.isFinite(parsed)) onValue(parsed);
        setEditing(false);
      }}
    />
  );
}

type TaxiVoiceResult = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type TaxiVoiceRecognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: TaxiVoiceResult) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
};

function parseTaxiVoice(text: string): { amount: string; tip: string } | null {
  const normalized = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\u00a0|\u202f/g, " ")
    .replace(/(\d)\s+(?=\d{3}\b)/g, "$1")
    .replace(/\b(?:aucun|pas de)\s+pourboire\b/g, "pourboire 0")
    .replace(/\bzero\b/g, "0");
  const number = /\d+(?:[,.]\s*\d{1,2})?(?:\s*(?:dollars?|[$])\s*(?:et\s*)?\d{1,2}(?=\s*(?:cents?|sous)\b)|\s*(?:virgule|point)\s*\d{1,2})?/g;
  const matches = Array.from(normalized.matchAll(number));
  if (matches.length !== 2) return null;
  const values = matches.map(match => {
    const parts = match[0].match(/\d+/g) || [];
    const whole = Number(parts[0]);
    return Math.round((whole + (parts[1] ? Number(parts[1]) / (/[,.]|virgule|point/.test(match[0]) ? 10 ** parts[1].length : 100) : 0)) * 100);
  });
  const reversed = /^\s*(?:le\s+)?pourboire\b/.test(normalized);
  const tip = values[reversed ? 0 : 1];
  const base = values[reversed ? 1 : 0];
  const total = /(?:avant|hors)\s+(?:le\s+)?pourboire|sans\s+(?:le\s+)?pourboire\s*(?=\d)/.test(normalized) ? base + tip : base;
  if (!Number.isSafeInteger(total) || total <= 0 || tip > total || /-\s*\d/.test(normalized)) return null;
  return { amount: formatMoneyInput(total / 100), tip: formatMoneyInput(tip / 100) };
}

function TaxiVoiceEntry({ onAmounts }: { onAmounts: (values: { amount: string; tip: string }) => void }) {
  const [listening, setListening] = useState(false);
  const [status, setStatus] = useState("");
  const [draft, setDraft] = useState("");
  const [appleMobile, setAppleMobile] = useState(false);
  const recognition = useRef<TaxiVoiceRecognition | null>(null);
  const voiceInput = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    setAppleMobile(/iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
    return () => {
      const active = recognition.current;
      if (active) {
        active.onresult = active.onerror = active.onend = null;
        active.abort();
      }
    };
  }, []);
  function fillAmounts(spoken: string, explicit = false) {
    const parsed = parseTaxiVoice(spoken);
    if (parsed) {
      onAmounts(parsed);
      setStatus("Montants remplis. Vérifiez-les avant d’enregistrer la course.");
    } else if (explicit) {
      setStatus("Dites les deux montants en chiffres : total 32,50 dollars, pourboire 5 dollars.");
    } else {
      setStatus("");
    }
  }
  function focusDictation() {
    voiceInput.current?.focus();
    setStatus("Touchez le micro du clavier, dictez les deux montants, puis vérifiez les champs.");
  }
  function startVoice() {
    if (recognition.current) {
      recognition.current.stop();
      return;
    }
    if (appleMobile) {
      focusDictation();
      return;
    }
    const browser = window as unknown as {
      SpeechRecognition?: new () => TaxiVoiceRecognition;
      webkitSpeechRecognition?: new () => TaxiVoiceRecognition;
    };
    const Recognition = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Recognition) {
      focusDictation();
      return;
    }
    try {
      const active = new Recognition();
      recognition.current = active;
      active.lang = "fr-CA";
      active.continuous = false;
      active.interimResults = false;
      active.onresult = (event) => {
        const spoken = Array.from(event.results).map(result => result[0].transcript).join(" ");
        setDraft(spoken);
        fillAmounts(spoken, true);
      };
      active.onerror = (event) => {
        const reasons: Record<string, string> = {
          "not-allowed": "Microphone non autorisé.",
          "service-not-allowed": "Service de reconnaissance non autorisé.",
          "audio-capture": "Microphone inaccessible.",
          "no-speech": "Aucune parole détectée.",
          "network": "Service vocal ou connexion indisponible.",
          "language-not-supported": "Langue de dictée non disponible."
        };
        setStatus((reasons[event.error] || "Reconnaissance interrompue.") + " Utilisez le micro du clavier dans le champ ci-dessous.");
      };
      active.onend = () => {
        recognition.current = null;
        setListening(false);
      };
      setStatus("Parlez : total avec pourboire, puis montant du pourboire.");
      setListening(true);
      active.start();
    } catch {
      recognition.current = null;
      setListening(false);
      focusDictation();
    }
  }
  return (
    <div style={{ display: "grid", gap: 8, margin: "8px 0" }}>
      <button type="button" className="primary" onClick={startVoice} aria-pressed={listening}
        style={{ minHeight: 44, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
        <Mic size={20} aria-hidden="true" /> {listening ? "Arrêter la dictée" : "Dicter la course"}
      </button>
      <label>
        Phrase à dicter ou à écrire
        <input ref={voiceInput} type="text" lang="fr-CA" inputMode="text"
          value={draft} placeholder="Total 32,50 $, pourboire 5 $"
          onChange={event => {
            const spoken = event.target.value;
            setDraft(spoken);
            fillAmounts(spoken);
          }}
          onKeyDown={event => {
            if (event.key === "Enter") {
              event.preventDefault();
              fillAmounts(draft, true);
              event.currentTarget.blur();
            }
          }}
          style={{ fontSize: 16, minHeight: 44 }} />
      </label>
      <button type="button" disabled={!draft.trim()} onClick={() => {
        fillAmounts(draft, true);
        voiceInput.current?.blur();
      }} style={{ minHeight: 44 }}>Remplir les montants</button>
      <small role="status" aria-live="polite">{status || (appleMobile
        ? "Sur iPhone, utilisez le micro du clavier Apple. Les montants se remplissent dès que la phrase est reconnue."
        : "Ex. : total 32,50 dollars, pourboire 5 dollars.")}</small>
    </div>
  );
}

// Independent invoice arithmetic: printed line totals already include applicable
// taxes. Never deduct fees or add taxes to these amounts a second time.
// Track flagged adapted rides independently of the normal verification flags.
// A higher invoice amount is evidence of an increase, not proof of its cause.
function mileagePayrollCheck(course: Course, courses: Course[], statements: PayStatement[]) {
  const matches = statements.flatMap(statement => statement.rows
    .filter(row => payrollCourseMatchesRow(course, row))
    .map(row => ({ statementId: statement.id, amount: row.amount })));
  const duplicate = courses.some(other => other.id !== course.id && other.type === "adapte" &&
    other.date === course.date && normalizeHob(other.hob) === normalizeHob(course.hob));
  const base = course.mileageBaseAmount ?? course.amount;
  if (matches.length !== 1 || duplicate) return {
    base, paid: null, difference: null, statementId: null,
    label: matches.length || duplicate ? "Plusieurs correspondances — à vérifier" : "En attente de la fiche de paie",
  };
  const match = matches[0];
  const difference = (Math.round(match.amount * 100) - Math.round(base * 100)) / 100;
  return { base, paid: match.amount, difference, statementId: match.statementId,
    label: difference > 0 ? "Supplément possible — motif à confirmer" :
      difference < 0 ? "Montant inférieur au tarif normal" : "Aucun supplément dans le montant de la tournée" };
}

export default function Home() {
  const [tab, setTab] = useState<"taxi" | "adapte" | "paie" | "settings">(
      "taxi",
    ),
    [courses, setCourses] = useState<Course[]>([]),
    [expenses, setExpenses] = useState<TaxiExpense[]>([]),
    [inspections, setInspections] = useState<VehicleInspection[]>([]),
    [renewals, setRenewals] = useState<TaxiRenewal[]>([]),
    [loaded, setLoaded] = useState(false),
    [notice, setNotice] = useState("");
  const [payView, setPayView] = useState<"statements" | "courses">("statements");
  const [taxiEntryMode, setTaxiEntryMode] = useState<"manual" | "photos">("manual");
  const [payRows, setPayRows] = useState<PayRow[]>([]),
    [payFile, setPayFile] = useState(""),
    [payLoading, setPayLoading] = useState(false),
    [payProgress, setPayProgress] = useState(""),
    [payError, setPayError] = useState(""),
    [payStatements, setPayStatements] = useState<PayStatement[]>([]),
    [selectedStatementId, setSelectedStatementId] = useState("");
  const payImportBusyRef = useRef(false);
  const [billSearch, setBillSearch] = useState(""),
    [billStatus, setBillStatus] = useState<"all" | "issues" | "clear">(
      "all",
    ),
    [billActivity, setBillActivity] = useState<CourseActivity>("all"),
    [billPeriod, setBillPeriod] = useState<
      "all" | "last-week" | "month" | "custom"
    >("all"),
    [billCustomStart, setBillCustomStart] = useState(
      currentTuesdayWeek().start,
    ),
    [billCustomEnd, setBillCustomEnd] = useState(today());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dateRangeTarget, setDateRangeTarget] = useState<"history" | "bill" | "expenses" | null>(null);
  const [taxiSev, setTaxiSev] = useState(false);
  const [adaptedSev, setAdaptedSev] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [newPaymentName, setNewPaymentName] = useState("");
  const [newPaymentRate, setNewPaymentRate] = useState("");
  const [newPaymentError, setNewPaymentError] = useState("");
  const [mobilePage, setMobilePage] = useState<
    "home" | "more" | "add" | "history" | "expenses" | "sev" | "pay" | "settings" | "statistics" | "inspection" | "renewals" | "help" | "gps"
  >("home");
  const [renewalToday, setRenewalToday] = useState(today);
  useEffect(() => {
    const refresh = () => setRenewalToday(today());
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus",refresh); document.removeEventListener("visibilitychange",refresh); };
  }, []);
  const [expenseEditingId, setExpenseEditingId] = useState<string | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("page") === "gps") {setMobilePage("gps");return;}
    if (params.get("page") !== "pay") return;
    setMobilePage("pay");
    setTab("paie");setPayView("statements");
    if (params.has("share_error")) setPayError(params.get("share_error") === "files" ? "Partage non reçu : choisissez de 1 à 5 PDF valides (20 Mo par fichier, 50 Mo au total). Vous pouvez aussi choisir le PDF ci-dessous." : "Impossible de conserver le fichier partagé. Choisissez le PDF ci-dessous.");
  }, []);
  const [expensePeriod, setExpensePeriod] = useState<"week" | "month" | "custom" | "all">("week");
  const [expenseAnchor, setExpenseAnchor] = useState(today());
  const [expenseStart, setExpenseStart] = useState(today());
  const [expenseEnd, setExpenseEnd] = useState(today());
  const [expenseCategory, setExpenseCategory] = useState("all");
  const [expensePayment, setExpensePayment] = useState("all");
  const [expenseForm, setExpenseForm] = useState({
    date: today(),
    category: "Essence" as TaxiExpense["category"],
    amount: "",
    payment: "Carte" as TaxiExpense["payment"],
    note: "",
  });
  const [taxi, setTaxi] = useState({
    date: today(),
    amount: "",
    tip: "",
    payment: "Téo / carte",
    couponStatus: "pending" as CouponStatus,
    couponNumber: "",
    couponAccount: "",
    category: "centre-ville" as "centre-ville" | "aeroport",
  });
  const [adapted, setAdapted] = useState({
    date: "",
    hob: "",
    start: "",
    end: "",
    perception: "",
    longMileage: false,
  });
  useEffect(() => {
    // Calculate live local defaults after hydration, not during server rendering.
    setAdapted((current) => ({ ...current, ...defaultAdaptedTimes() }));
  }, []);
  const customPaymentMethods = normalizeCustomPaymentMethods(settings.customPaymentMethods);
  const historyCustomPaymentMethods = availableCustomPaymentMethods(customPaymentMethods, courses);
  const taxiCustomPaymentMethods = editingId && taxi.payment && !isStandardPaymentMethod(taxi.payment) &&
    !customPaymentMethods.some(item => samePaymentMethod(item, taxi.payment))
    ? [...customPaymentMethods, taxi.payment] : customPaymentMethods;
  const [historyType, setHistoryType] = useState<HistoryTypeFilter>(
      "all",
    ),
    [historyPeriod, setHistoryPeriod] = useState<
      "week" | "last-week" | "month" | "last-month" | "custom" | "all"
    >("week"),
    [historySearch, setHistorySearch] = useState(""),
    [historyPayment, setHistoryPayment] =
      useState<HistoryPaymentFilter>("all"),
    [customStart, setCustomStart] = useState(currentTuesdayWeek().start),
    [customEnd, setCustomEnd] = useState(today());
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "" });
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [syncState, setSyncState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [syncError, setSyncError] = useState("");
  const [syncConflict, setSyncConflict] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncRetry, setSyncRetry] = useState(0);
  const [assistantUidInput, setAssistantUidInput] = useState("");
  const [assistantMessage, setAssistantMessage] = useState("");
  type DriverData = { courses: Course[]; expenses: TaxiExpense[]; settings: AppSettings; payStatements: PayStatement[]; inspections: VehicleInspection[]; renewals: TaxiRenewal[] };
  const baseline = useRef<DriverData | null>(null);
  const liveData = useRef<DriverData>({ courses, expenses, settings, payStatements, inspections, renewals });
  liveData.current = { courses, expenses, settings, payStatements, inspections, renewals };
  const saving = useRef(false);
  const syncOwner = useRef(user?.uid);
  syncOwner.current = user?.uid;
  const normalizeData = (remote: Partial<DriverData>): DriverData => ({
    courses: Array.isArray(remote.courses) ? remote.courses : [],
    expenses: Array.isArray(remote.expenses) ? remote.expenses : [],
    settings: { ...DEFAULT_SETTINGS, ...(remote.settings || {}), customPaymentMethods: normalizeCustomPaymentMethods(remote.settings?.customPaymentMethods), customPaymentFees: normalizeCustomPaymentFees(remote.settings?.customPaymentFees) },
    payStatements: Array.isArray(remote.payStatements) ? remote.payStatements : [],
    inspections: Array.isArray(remote.inspections) ? remote.inspections : [],
    renewals: normalizeRenewals(remote.renewals),
  });
  const applyData = (data: DriverData) => {
    liveData.current = data;
    setCourses(data.courses); setExpenses(data.expenses); setSettings(data.settings); setPayStatements(data.payStatements); setInspections(data.inspections); setRenewals(data.renewals);
  };

  const publishAssistantPayrollReport = (transaction: Transaction, ownerUid: string, data: DriverData, revision: unknown, previous: DriverData | null) => {
    const ref=doc(db,"drivers",ownerUid,"assistantPayroll","report");
    if(data.settings.assistantPayrollEnabled===true && validViewerUid(data.settings.assistantViewerUid) && data.settings.assistantViewerUid!==ownerUid) {
      try { transaction.set(ref,{viewerUid:data.settings.assistantViewerUid, sourceUpdatedAt:revision, ...buildPayrollReport(data.courses,data.payStatements,today())}); }
      catch(error) { console.warn("Rapport paie non actualisé", error); }
    } else if(previous?.settings.assistantPayrollEnabled===true) transaction.delete(ref);
  };
  const publishAssistantReport = (transaction: Transaction, ownerUid: string, data: DriverData, previous: DriverData | null) => {
    publishAssistantPayrollReport(transaction,ownerUid,data,serverTimestamp(),previous);
    const viewer = data.settings.assistantViewerUid;
    const reportRef = doc(db, "drivers", ownerUid, "assistantFinance", "report");
    if (validViewerUid(viewer) && viewer !== ownerUid) {
      // A malformed legacy record must not prevent the driver's own data from saving.
      // If report computation fails, its old revision no longer matches and viewer reads fail closed.
      try {
        const report = buildAssistantFinanceReport(data.courses, data.expenses, data.settings, today(), serviceFee);
        transaction.set(reportRef, { viewerUid: viewer, sourceUpdatedAt: serverTimestamp(), ...report });
      } catch (error) { console.warn("Rapport assistant non actualisé", error); }
    } else if (validViewerUid(previous?.settings.assistantViewerUid)) {
      transaction.delete(reportRef);
    }
  };
  const changeAssistantAccess = (viewer: string | null) => {
    if (!user || !loaded || syncState === "saving" || syncConflict) return;
    if (viewer !== null && (!validViewerUid(viewer) || viewer === user.uid)) {
      setAssistantMessage("Code incorrect : utilisez le code du lecteur dédié, pas celui de votre compte."); return;
    }
    if (!window.confirm(viewer === null ? "Retirer immédiatement l’accès au rapport financier au prochain enregistrement en ligne ?" : "Autoriser ce lecteur à consulter uniquement vos totaux financiers 2027 ? Aucun détail de course ni autre compte ne sera partagé.")) return;
    setSettings(current => ({ ...current, assistantViewerUid: viewer, assistantPayrollEnabled: false, assistantChargingEnabled: false }));
    setAssistantUidInput("");
    setAssistantMessage("Vérifiez que les réglages sont indiqués comme enregistrés avant de quitter cette page.");
  };

  const refreshAssistantReport = async () => {
    if (!user || !loaded || syncState !== "saved" || !baseline.current || !sameData(liveData.current, baseline.current)) return;
    const currentOwner = user.uid;
    try {
      await runTransaction(db, async transaction => {
        const source = await transaction.get(doc(db, "drivers", currentOwner, "data", "app"));
        if (!source.exists()) throw new Error("missing state");
        const remote = normalizeData(source.data());
        const viewerUid = remote.settings.assistantViewerUid;
        if (!validViewerUid(viewerUid) || viewerUid === currentOwner || !source.data().updatedAt) throw new Error("invalid grant");
        publishAssistantPayrollReport(transaction,currentOwner,remote,source.data().updatedAt,remote);
        transaction.set(doc(db, "drivers", currentOwner, "assistantFinance", "report"), {
          viewerUid, sourceUpdatedAt: source.data().updatedAt,
          ...buildAssistantFinanceReport(remote.courses, remote.expenses, remote.settings, today(), serviceFee),
        });
      });
      if (syncOwner.current === currentOwner) setAssistantMessage("Rapport actualisé depuis les données enregistrées.");
    } catch {
      if (syncOwner.current === currentOwner) setAssistantMessage("Impossible d’actualiser le rapport. Vérifiez votre connexion et les réglages enregistrés.");
    }
  };

  // A true same-field conflict cannot be fixed by retrying. The driver must
  // choose how to resolve it; always create a private cloud backup first.
  const resolveSyncConflict = async (preference: "local" | "cloud") => {
    if (!user || !baseline.current || saving.current || syncBusy) return;
    const message = preference === "local"
      ? "Fusionner vos modifications avec les données du compte ? En cas de modification du même champ sur deux appareils, celle de cet iPhone sera retenue. Une sauvegarde de la version en ligne sera créée avant toute modification."
      : "Charger les données du compte ? Les modifications non enregistrées de cet iPhone seront conservées dans une sauvegarde privée avant le chargement.";
    if (!window.confirm(message)) return;
    const owner = user;
    const base = baseline.current;
    const local = liveData.current;
    const draftKey = `teo-pending-${owner.uid}`;
    const backupRef = doc(db, "drivers", owner.uid, "syncBackups", `${preference}-${Date.now()}`);
    const stateRef = doc(db, "drivers", owner.uid, "data", "app");
    saving.current = true;
    setSyncBusy(true);
    try {
      const resolved = await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(stateRef);
        if (!snapshot.exists()) throw new Error("Compte introuvable.");
        const remote = normalizeData(snapshot.data());
        const result = preference === "local"
          ? mergeDriverDataPreferLocal(base, local, remote)
          : remote;
        // Transactional backup: if the backup cannot be written, the cloud
        // document is never replaced and unsaved device changes remain intact.
        transaction.set(backupRef, {
          source: preference === "local" ? "cloud-before-conflict" : "device-before-cloud",
          savedAt: serverTimestamp(),
          data: preference === "local" ? remote : local,
          base: preference === "local" ? {} : base,
        });
        if (preference === "local") {
          transaction.set(stateRef, {
            ...result, ownerEmail: owner.email || "", updatedAt: serverTimestamp()
          }, {merge: true});
          publishAssistantReport(transaction, owner.uid, result, remote);
        }
        return result;
      });
      if (syncOwner.current !== owner.uid) return;
      // Never discard changes made while a cloud restore was in flight.
      // The backup was created for the earlier snapshot; keep newer edits
      // visible and ask for another explicit confirmation.
      if (preference === "cloud" && !sameData(liveData.current, local)) {
        setSyncConflict(true);
        setSyncState("error");
        setSyncError("De nouveaux changements ont été faits pendant le chargement. Ils sont conservés. Choisissez à nouveau une option.");
        return;
      }
      const latest = preference === "local"
        ? mergeDriverDataPreferLocal(local, liveData.current, resolved)
        : resolved;
      baseline.current = resolved;
      applyData(latest);
      setSyncConflict(false);
      setSyncError("");
      if (sameData(latest, resolved)) {
        try { localStorage.removeItem(draftKey); } catch { /* Cloud save succeeded. */ }
        setSyncState("saved");
      } else {
        try { localStorage.setItem(draftKey, JSON.stringify({base:resolved, local:latest})); } catch { /* Keep in memory. */ }
        setSyncState("saving");
      }
      setNotice(preference === "local"
        ? "Modifications fusionnées. Une copie de sécurité est conservée."
        : "Version du compte chargée. Une copie locale est conservée en sauvegarde.");
    } catch (error) {
      console.error(error);
      if (syncOwner.current === owner.uid) {
        setSyncConflict(true);
        setSyncState("error");
        setSyncError("La résolution n’a pas abouti. Vos données sur cet appareil sont conservées. Vérifiez votre connexion et réessayez.");
      }
    } finally {
      saving.current = false;
      setSyncBusy(false);
      setSyncRetry(value => value + 1);
    }
  };
  const [photoCourses, setPhotoCourses] = useState<PhotoCourse[]>([]);
  const [photoReading, setPhotoReading] = useState(false);
  const [photoProgress, setPhotoProgress] = useState(0);
  const [photoMessage, setPhotoMessage] = useState("");
  useEffect(() => {
    return onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
  }, []);
  useEffect(() => {
    baseline.current = null;
    setAssistantUidInput(""); setAssistantMessage("");
    if (!authReady || !user) { setLoaded(false); return; }
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    const owner = user;
    const stateRef = doc(db, "drivers", owner.uid, "data", "app");
    const loadDriverData = async () => {
      setLoaded(false); setSyncError(""); setSyncConflict(false);
      try {
        let migratedLegacy = false;
        const initial = await runTransaction(db, async transaction => {
          const snapshot = await transaction.get(stateRef);
          if (snapshot.exists()) return normalizeData(snapshot.data());
          const migrated = normalizeData({
            courses: JSON.parse(localStorage.getItem("teo-courses") || "[]"),
            settings: JSON.parse(localStorage.getItem("teo-settings") || "{}"),
            payStatements: JSON.parse(localStorage.getItem("teo-pay-statements") || "[]"),
          });
          migratedLegacy = true;
          // Never inherit a sharing grant from local legacy data on a different account.
          migrated.settings.assistantViewerUid = null;
          migrated.settings.assistantPayrollEnabled = false;
          migrated.settings.assistantChargingEnabled = false;
          transaction.set(stateRef, { ...migrated, ownerEmail: owner.email || "", updatedAt: serverTimestamp() });
          return migrated;
        });
        if (cancelled) return;
        baseline.current = initial;
        let restored = initial;
        let draft: string | null = null;
        try {
          if (migratedLegacy) { localStorage.removeItem("teo-courses"); localStorage.removeItem("teo-settings"); localStorage.removeItem("teo-pay-statements"); }
          draft = localStorage.getItem(`teo-pending-${owner.uid}`);
        } catch { /* Account data can still load when browser storage is unavailable. */ }
        if (draft) {
          try {
            const pending = JSON.parse(draft);
            restored = mergeDriverData(normalizeData(pending.base), normalizeData(pending.local), initial);
          } catch (error) {
            if (error instanceof SyncConflict) {
              const pending = JSON.parse(draft);
              baseline.current = normalizeData(pending.base); restored = normalizeData(pending.local);
              setSyncError(error.message); setSyncConflict(true); setSyncState("error");
            }
          }
        }
        applyData(restored);
        setTaxi(current => ({ ...current, category: defaultTaxiCategory(restored.settings) }));
        setLoaded(true);
        if (sameData(restored, initial)) { setSyncState("saved"); setSyncConflict(false); }
        unsubscribe = onSnapshot(stateRef, snapshot => {
          if (cancelled || !snapshot.exists() || snapshot.metadata.hasPendingWrites || saving.current || !baseline.current) return;
          if (!sameData(liveData.current, baseline.current)) return;
          const remote = normalizeData(snapshot.data());
          baseline.current = remote; applyData(remote); setSyncState("saved"); setSyncError(""); setSyncConflict(false);
        }, () => { if (!cancelled) {setSyncState("error");setSyncError("Synchronisation interrompue. Vérifiez votre connexion.");} });
      } catch (error) {
        console.error(error);
        if (!cancelled) { setAuthMessage("Impossible de charger vos données. Vérifiez votre connexion."); setSyncState("error"); }
      }
    };
    void loadDriverData();
    return () => { cancelled = true; unsubscribe?.(); };
  }, [authReady, user]);
  useEffect(() => {
    if (!loaded || !user || !baseline.current || sameData(liveData.current, baseline.current)) return;
    const owner = user;
    const draftKey = `teo-pending-${owner.uid}`;
    // Keep a fresh recovery draft even while awaiting manual conflict resolution.
    try { localStorage.setItem(draftKey, JSON.stringify({ base: baseline.current, local: liveData.current })); } catch { /* Local edits remain in memory. */ }
    if (syncConflict) return; // The same unresolved conflict must not retry forever.
    setSyncState("saving");
    const timer = window.setTimeout(async () => {
      if (saving.current || !baseline.current || syncOwner.current !== owner.uid) return;
      saving.current = true;
      const base = baseline.current;
      const local = liveData.current;
      try {
        const merged = await runTransaction(db, async transaction => {
          const stateRef = doc(db, "drivers", owner.uid, "data", "app");
          const snapshot = await transaction.get(stateRef);
          if (!snapshot.exists()) throw new SyncConflict();
          const remote = normalizeData(snapshot.data());
          const result = mergeDriverData(base, local, remote);
          transaction.set(stateRef, { ...result, ownerEmail: owner.email || "", updatedAt: serverTimestamp() }, { merge: true });
          publishAssistantReport(transaction, owner.uid, result, remote);
          return result;
        });
        if (syncOwner.current !== owner.uid) return;
        const withNewEdits = mergeDriverData(local, liveData.current, merged);
        baseline.current = merged; applyData(withNewEdits);
        setSyncError(""); setSyncConflict(false);
        if (sameData(withNewEdits, merged)) {
          try { localStorage.removeItem(draftKey); } catch { /* Server save succeeded. */ }
          setSyncState("saved");
        } else {
          try { localStorage.setItem(draftKey,JSON.stringify({base:merged,local:withNewEdits})); } catch { /* New edits remain in memory for the next save. */ }
          setSyncState("saving");
        }
      } catch (error) {
        console.error(error);
        if (syncOwner.current === owner.uid) {
          setSyncState("error");
          setSyncConflict(error instanceof SyncConflict);
          setSyncError(error instanceof SyncConflict ? error.message : "Sauvegarde en attente. Vos changements restent sur cet appareil. Vérifiez la connexion puis réessayez.");
        }
      } finally {
        saving.current = false;
        if (syncOwner.current !== owner.uid) setSyncRetry(value => value + 1);
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [courses, expenses, settings, payStatements, inspections, renewals, loaded, user, syncRetry, syncConflict]);
  const [assistantPayrollNotice,setAssistantPayrollNotice]=useState("");
  useEffect(()=>{
    if(!loaded || !user || !settings.assistantPayrollEnabled || !validViewerUid(settings.assistantViewerUid)) return;
    const owner=user.uid;
    const inbox=query(collection(db,"drivers",owner,"assistantPayrollInbox"),where("status","==","pending"));
    let stopped=false;
    let chain:Promise<void>=Promise.resolve();
    const inFlight=new Set<string>();
    const unsubscribe=onSnapshot(inbox, {includeMetadataChanges:true}, snapshot=>{
      if(snapshot.metadata.fromCache || syncOwner.current!==owner)return;
      for(const queued of snapshot.docs) {
        if(inFlight.has(queued.id))continue;
        inFlight.add(queued.id);
        chain=chain.then(async()=>{
        if(stopped || syncOwner.current!==owner)return;
        await runTransaction(db,async transaction=>{
          const source=await transaction.get(doc(db,"drivers",owner,"data","app"));
          const pending=await transaction.get(queued.ref);
          if(!source.exists()||!pending.exists())return false;
          const remote=normalizeData(source.data());const entry=pending.data();
          if(entry.status!=="pending"||!remote.settings.assistantPayrollEnabled||entry.viewerUid!==remote.settings.assistantViewerUid)return false;
          if(remote.payStatements.some(b=>b.id===queued.id)) {transaction.update(queued.ref,{status:"duplicate",rawText:"",processedAt:serverTimestamp()});return false;}
          let statement:PayStatement;
          try {
            if(typeof entry.rawText!=="string"||entry.rawText.length>120000)throw new Error("format");
            statement=parsePayrollText(entry.rawText,`${queued.id}.pdf`);
            if(statement.id!==queued.id)throw new Error("BILL");
          } catch {transaction.update(queued.ref,{status:"invalid",processedAt:serverTimestamp()});return false;}
          const result={...remote,payStatements:[{...statement,assistantImported:true},...remote.payStatements]};
          const revision=serverTimestamp();
          transaction.set(source.ref,{...result,updatedAt:revision},{merge:true});
          publishAssistantReport(transaction,owner,result,remote);
          transaction.update(queued.ref,{status:"imported",rawText:"",processedAt:serverTimestamp()});
          return true;
        }).then(imported=>{if(imported&&syncOwner.current===owner)setAssistantPayrollNotice("Une fiche de paie de l’assistant a été importée. Consultez Vérifier Paie.");});
        }).catch(()=>{if(syncOwner.current===owner)setAssistantPayrollNotice("Import assistant en attente : reconnectez-vous pour réessayer.");}).finally(()=>{inFlight.delete(queued.id);});
      }
    },()=>{if(syncOwner.current===owner)setAssistantPayrollNotice("Impossible de charger les fiches de l’assistant.");});
    return ()=>{stopped=true;unsubscribe();};
  },[loaded,user,settings.assistantPayrollEnabled,settings.assistantViewerUid]);
  const [assistantChargingNotice,setAssistantChargingNotice]=useState("");
  useEffect(()=>{
    if(!loaded||!user||!settings.assistantChargingEnabled||!validViewerUid(settings.assistantViewerUid))return;
    const owner=user.uid;
    const inbox=query(collection(db,"drivers",owner,"assistantChargingInbox"),where("status","==","pending"));
    let stopped=false;
    let chain:Promise<void>=Promise.resolve();
    const inFlight=new Set<string>();
    const unsubscribe=onSnapshot(inbox,{includeMetadataChanges:true},snapshot=>{
      if(stopped||snapshot.metadata.fromCache||syncOwner.current!==owner)return;
      for(const queued of snapshot.docs){
        if(inFlight.has(queued.id))continue;
        inFlight.add(queued.id);
        chain=chain.then(async()=>{
          if(stopped||syncOwner.current!==owner)return;
          const status=await runTransaction(db,async transaction=>{
            const source=await transaction.get(doc(db,"drivers",owner,"data","app"));
            const pending=await transaction.get(queued.ref);
            if(!source.exists()||!pending.exists())return "";
            const remote=normalizeData(source.data()), entry=pending.data();
            if(entry.status!=="pending"||!remote.settings.assistantChargingEnabled||entry.viewerUid!==remote.settings.assistantViewerUid)return "";
            const receipt=chargingReceipt(queued.id,entry);
            const finish=(status:string)=>{transaction.update(queued.ref,{status,processedAt:serverTimestamp()});return status;};
            if(!receipt)return finish("invalid");
            const existing=existingChargingExpense(remote.expenses,queued.id,receipt);
            if(existing)return finish(existing);
            const result={...remote,expenses:[makeChargingExpense(queued.id,receipt),...remote.expenses]};
            transaction.set(source.ref,{...result,updatedAt:serverTimestamp()},{merge:true});
            publishAssistantReport(transaction,owner,result,remote);
            return finish("imported");
          });
          if(syncOwner.current!==owner)return;
          if(status==="imported")setAssistantChargingNotice("Une recharge Circuit électrique a été importée dans Dépenses.");
          if(status==="review")setAssistantChargingNotice("Une dépense manuelle similaire existe. Recharge non importée pour éviter un doublon. Vérifiez l’historique des dépenses.");
        }).catch(()=>{if(syncOwner.current===owner)setAssistantChargingNotice("Import de recharge en attente : reconnectez-vous pour réessayer.");}).finally(()=>inFlight.delete(queued.id));
      }
    },()=>{if(syncOwner.current===owner)setAssistantChargingNotice("Impossible de charger les reçus de recharge.");});
    return()=>{stopped=true;unsubscribe();};
  },[loaded,user,settings.assistantChargingEnabled,settings.assistantViewerUid]);
  useEffect(() => {
    const retry = () => setSyncRetry(value => value + 1);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, []);
  useEffect(() => {
    if (!settings.adaptedEnabled && tab === "adapte") setTab("taxi");
    if (!settings.airportEnabled && taxi.category === "aeroport")
      setTaxi((current) => ({ ...current, category: "centre-ville" }));
  }, [settings.adaptedEnabled, settings.airportEnabled, tab, taxi.category]);
  useEffect(() => {
    if (!loaded) return;
    setCourses(current => reconcileVerification(current, payStatements, payrollCourseMatchesRow, payrollDifference, (course, row, statement) => statement.assistantImported ? {} : ({
      ...(course.type === "taxi" && !isCouponPayRow(row) ? { ...resolvePhotoTip(course, row), teoId: row.key } : {}),
      ...(isCouponPayRow(row) ? { couponNumber: row.couponNumber || course.couponNumber || "", couponAccount: row.couponAccount || course.couponAccount || "" } : {}),
    })));
  }, [loaded, payStatements, courses]);
  const selectedDate =
    (mobilePage === "home"
      ? today()
      : mobilePage === "expenses"
      ? expenseAnchor
      : tab === "adapte"
        ? adapted.date
        : taxi.date) || today();
  const week = tuesdayWeekForDate(selectedDate);
  const weeklyCourses = useMemo(
    () => courses.filter((c) => c.date >= week.start && c.date <= week.end),
    [courses, week.start, week.end],
  );
  // The airport invoice belongs to the same income week as the summary above.
  // Sunday and Monday share a Tuesday–Monday income week, so they must show
  // the same Monday–Sunday invoice (including Monday rides billed next Tuesday).
  const airportWeek = mondayWeekForDate(week.start);
  const weeklyAirportCourses = useMemo(
    () =>
      courses.filter(
        (course) =>
          course.type === "taxi" &&
          course.taxiCategory === "aeroport" &&
          course.date >= airportWeek.start &&
          course.date <= airportWeek.end,
      ),
    [courses, airportWeek.start, airportWeek.end],
  );
  // Revenue uses Tuesday–Monday. Fees from airport rides on Monday
  // are charged against the NEXT income week (starting Tuesday).
  // The Monday–Sunday airport invoice shown below remains unchanged.
  const airportFeeTotal = airportLevyTotal(
    courses,
    (date) => date >= week.start && date <= week.end,
    settings.airportFee,
  );
  const weeklyCompanyFee = round2(settings.companyFee);
  const weeklyExpenseTotal = expenseTotal(expenses, [week.start, week.end]);
  const totals = useMemo(
    () =>
      weeklyCourses.reduce(
        (a, c) => {
          const gross = c.amount + c.tip;
          return {
            gross: a.gross + gross,
            deductions:
              a.deductions + serviceFee(c, settings) + (c.perception || 0),
            duration: a.duration + (c.duration || 0),
          };
        },
        { gross: 0, deductions: 0, duration: 0 },
      ),
    [weeklyCourses, settings],
  );
  const historyBounds = useMemo(() => {
    const now = new Date(),
      monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);
    const lastWeekStart = new Date(week.start + "T12:00");
    lastWeekStart.setDate(lastWeekStart.getDate() - 7);
    const lastWeekEnd = new Date(lastWeekStart);
    lastWeekEnd.setDate(lastWeekEnd.getDate() + 6);
    return historyPeriod === "week"
        ? [week.start, week.end]
        : historyPeriod === "last-week"
          ? [dateKey(lastWeekStart), dateKey(lastWeekEnd)]
          : historyPeriod === "month"
            ? [dateKey(monthStart), today()]
            : historyPeriod === "last-month"
              ? [dateKey(lastMonthStart), dateKey(lastMonthEnd)]
              : historyPeriod === "custom"
                ? [customStart, customEnd]
                : null;
  }, [historyPeriod, week.start, week.end, customStart, customEnd]);
  const historyExpenseTotal = expenseTotal(expenses, historyBounds);
  const historyHasCourseFilter = historyType !== "all" || historyPayment !== "all" || !!historySearch.trim();
  const historyHasActiveFilters = historyPeriod !== "week" || historyHasCourseFilter;
  const historyPeriodLabel = historyBounds
    ? `${new Date(historyBounds[0] + "T12:00:00").toLocaleDateString("fr-CA", { day: "numeric", month: "short" })} – ${new Date(historyBounds[1] + "T12:00:00").toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric" })}`
    : "Toutes les dates";
  const resetHistoryFilters = () => {
    setHistoryType("all"); setHistoryPayment("all"); setHistorySearch(""); setHistoryPeriod("week");
  };
  const filteredHistory = useMemo(() => {
    const bounds = historyBounds;
    return courses
      .filter(
        (c) =>
          (!bounds || (c.date >= bounds[0] && c.date <= bounds[1])) &&
          matchesHistoryType(c, historyType) &&
          matchesHistoryPayment(c, historyPayment) &&
          matchesHistorySearch(c, historySearch),
      )
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [
    courses,
    historyPeriod,
    historyType,
    historyPayment,
    historySearch,
    historyBounds,
    week,
    customStart,
    customEnd,
  ]);
  const historyGroups = useMemo(() => {
    const groups: Array<{ date: string; courses: Course[] }> = [];

    for (const course of filteredHistory) {
      const currentGroup = groups[groups.length - 1];
      if (!currentGroup || currentGroup.date !== course.date) {
        groups.push({ date: course.date, courses: [course] });
      } else {
        currentGroup.courses.push(course);
      }
    }

    return groups;
  }, [filteredHistory]);
  const historyTotals = useMemo(
    () =>
      filteredHistory.reduce(
        (sum, c) => ({
          gross: sum.gross + c.amount + c.tip,
          tips: sum.tips + c.tip,
          fees: sum.fees + serviceFee(c, settings) + (c.perception || 0),
        }),
        { gross: 0, tips: 0, fees: 0 },
      ),
    [filteredHistory, settings],
  );
  const historyCouponSummary = useMemo(() => {
    const summary: Record<
      CouponStatus,
      { count: number; amount: number }
    > = {
      deposited: { count: 0, amount: 0 },
      pending: { count: 0, amount: 0 },
      fuel: { count: 0, amount: 0 },
    };

    for (const course of filteredHistory) {
      if (course.type !== "taxi" || course.payment !== "Coupon") continue;
      const status = couponStatusOf(course);
      summary[status].count += 1;
      summary[status].amount += course.amount + course.tip;
    }

    return summary;
  }, [filteredHistory]);
  const historyCouponCount =
    historyCouponSummary.deposited.count +
    historyCouponSummary.pending.count +
    historyCouponSummary.fuel.count;
  const historyCouponAmount =
    historyCouponSummary.deposited.amount +
    historyCouponSummary.pending.amount +
    historyCouponSummary.fuel.amount;
  const historyAirportFeeTotal = useMemo(
    () =>
      airportLevyTotal(
        // Keep the non-date filters, but include the previous Monday's
        // fees when their accounting date is inside the chosen period.
        courses.filter(
          (course) =>
            matchesHistoryType(course, historyType) &&
            matchesHistoryPayment(course, historyPayment) &&
            matchesHistorySearch(course, historySearch),
        ),
        (date) => !historyBounds || (date >= historyBounds[0] && date <= historyBounds[1]),
        settings.airportFee,
      ),
    [courses, historyBounds, historyType, historyPayment, historySearch, settings.airportFee],
  );
  // Company fees are charged on Tuesday, even when there are no courses.
  // Ride-category/payment/search filters exclude shared overhead from the
  // course-only net; they do not change the period's actual company fees.
  const historyCompanyFeeTotal = useMemo(
    () => weeklyCompanyFeeTotal(
      settings.companyFee,
      historyBounds,
      [...courses.map((course) => course.date), ...expenses.map((expense) => expense.date)],
      today(),
    ),
    [settings.companyFee, historyBounds, courses, expenses],
  );
  const historyDisplayNet = round2(
    historyTotals.gross - historyTotals.fees - historyAirportFeeTotal -
    (historyHasCourseFilter ? 0 : historyCompanyFeeTotal + historyExpenseTotal),
  );
  const unverifiedHistoryTotals = useMemo(() => {
    const unverifiedRows = filteredHistory.filter(
      (course) => !course.verified && isPayrollCourse(course),
    );
    const subtotal = unverifiedRows.reduce(
      (totals, course) => {
        const gross = round2(course.amount + course.tip);
        const fees = serviceFee(course, settings) + (course.perception || 0);
        return {
          count: totals.count + 1,
          gross: round2(totals.gross + gross),
          net: round2(totals.net + gross - fees),
        };
      },
      { count: 0, gross: 0, net: 0 },
    );
    const pendingLevy = airportLevyTotal(
      courses.filter(
        (course) =>
          !course.verified && isPayrollCourse(course) &&
          matchesHistoryType(course, historyType) &&
          matchesHistoryPayment(course, historyPayment) &&
          matchesHistorySearch(course, historySearch),
      ),
      (date) => !historyBounds || (date >= historyBounds[0] && date <= historyBounds[1]),
      settings.airportFee,
    );
    return { ...subtotal, net: round2(subtotal.net - pendingLevy) };
  }, [filteredHistory, courses, settings, historyBounds, historyType, historyPayment, historySearch]);
  const selectedDayCourses = useMemo(
    () => courses.filter((c) => c.date === selectedDate),
    [courses, selectedDate],
  );
  // Airport rides made on the selected day, separate from the day on which
  // their levy is deducted from income (Monday rides are deducted Tuesday).
  const selectedDayAirportCourses = useMemo(
    () => selectedDayCourses.filter((course) => course.type === "taxi" && course.taxiCategory === "aeroport"),
    [selectedDayCourses],
  );
  const selectedDayIsMonday = new Date(selectedDate + "T12:00:00Z").getUTCDay() === 1;
  const selectedDayAirportRideTotal = round2(selectedDayAirportCourses.length * settings.airportFee);
  const deferredAirportDate = selectedDayIsMonday
    ? airportLevyAccountingDate(selectedDate)
    : null;
  const selectedDayTotals = useMemo(
    () =>
      selectedDayCourses.reduce(
        (sum, c) => ({
          gross: sum.gross + c.amount + c.tip,
          tips: sum.tips + c.tip,
          fees: sum.fees + serviceFee(c, settings) + (c.perception || 0),
        }),
        { gross: 0, tips: 0, fees: 0 },
      ),
    [selectedDayCourses, settings],
  );
  const selectedDayAirportFeeTotal = airportLevyTotal(
    courses,
    (date) => date === selectedDate,
    settings.airportFee,
  );
  // Display fees by accounting date, never just by ride date:
  // on Mondays, the day's airport rides have 0 $ due until Tuesday.
  const selectedDayAirportBreakdown = airportLevyDayBreakdown(
    courses, selectedDate, settings.airportFee,
  );
  const selectedDayCompanyFee =
    new Date(selectedDate + "T12:00").getDay() === 2
      ? round2(settings.companyFee)
      : 0;
  const selectedGoalDay = (new Date(selectedDate + "T12:00").getDay() + 6) % 7;
  const dailyGoal = settings.dailyGoals[selectedGoalDay] || 0;
  const dailyGoalNet = round2(
    selectedDayTotals.gross -
      selectedDayTotals.fees -
      selectedDayAirportFeeTotal,
  );
  const selectedDayExpenseTotal = expenseTotal(expenses, [selectedDate, selectedDate]);
  const dailyNet = round2(dailyGoalNet - selectedDayCompanyFee - selectedDayExpenseTotal);
  // The course objective measures what today's rides contributed after their
  // direct service, perception and airport charges. Weekly company overhead,
  // recorded expenses, and levies carried from yesterday remain in the REAL
  // accounting net above, but do not block today's course progress.
  const dailyGoalEarned = round2(Math.max(
    0, selectedDayTotals.gross - selectedDayTotals.fees - selectedDayAirportRideTotal,
  ));
  const dailyGoalProgress = dailyGoal
    ? Math.min(100, (dailyGoalEarned / dailyGoal) * 100)
    : 0;
  // Prepared once for all home filters: keep service fees and perceptions
  // identical to the original daily and weekly accounting.
  const homePeriodRides = useMemo(
    () => courses.map(course => ({
      type: course.type,
      date: course.date,
      taxiCategory: course.taxiCategory,
      amount: course.amount,
      tip: course.tip,
      serviceDeductions: serviceFee(course, settings) + (course.perception || 0),
    })),
    [courses, settings],
  );
  // The homepage is driven by the same Tuesday–Monday accounting rules as
  // Ajouter and Historique: Monday airport fees are charged on Tuesday,
  // and the company fee applies to Tuesday even without recorded rides.
  const homeWeekDays = useMemo(() => {
    const first = new Date(week.start + "T12:00:00Z");
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(first);
      date.setUTCDate(first.getUTCDate() + index);
      const key = date.toISOString().slice(0, 10);
      const rides = courses.filter(course => course.date === key);
      const gross = round2(rides.reduce((sum, course) => sum + course.amount + course.tip, 0));
      const tips = round2(rides.reduce((sum, course) => sum + course.tip, 0));
      const service = round2(rides.reduce((sum, course) => sum + serviceFee(course, settings) + (course.perception || 0), 0));
      const airport = airportLevyTotal(courses, accountingDate => accountingDate === key, settings.airportFee);
      const company = index === 0 ? settings.companyFee : 0;
      const expense = expenseTotal(expenses, [key, key]);
      const fees = round2(service + airport + company + expense);
      return { date: key, gross, tips, fees, net: round2(gross - fees), count: rides.length };
    });
  }, [courses, expenses, settings, week.start]);
  // Compare weekdays with the previous Tuesday–Monday week. Every financial
  // rule (fees, Monday airport carry, and expenses) is identical to this week.
  const previousHomeWeekDays = useMemo(() => {
    const first = new Date(week.start + "T12:00:00Z");
    first.setUTCDate(first.getUTCDate() - 7);
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(first);
      date.setUTCDate(first.getUTCDate() + index);
      const key = date.toISOString().slice(0, 10);
      const rides = courses.filter(course => course.date === key);
      const gross = round2(rides.reduce((sum, course) => sum + course.amount + course.tip, 0));
      const tips = round2(rides.reduce((sum, course) => sum + course.tip, 0));
      const service = round2(rides.reduce((sum, course) => sum + serviceFee(course, settings) + (course.perception || 0), 0));
      const airport = airportLevyTotal(courses, accountingDate => accountingDate === key, settings.airportFee);
      const company = index === 0 ? settings.companyFee : 0;
      const expense = expenseTotal(expenses, [key, key]);
      const fees = round2(service + airport + company + expense);
      return { date: key, gross, tips, fees, net: round2(gross - fees), count: rides.length };
    });
  }, [courses, expenses, settings, week.start]);
  const homeWeekFees = round2(totals.deductions + airportFeeTotal + weeklyCompanyFee + weeklyExpenseTotal);
  const homeWeekNet = round2(totals.gross - homeWeekFees);
  const filteredExpenses = useMemo(() => {
    return expenses
      .filter((expense) =>
        (expensePeriod === "all" ||
          (expensePeriod === "week" && expense.date >= week.start && expense.date <= week.end) ||
          (expensePeriod === "month" && expense.date.startsWith(expenseAnchor.slice(0, 7))) ||
          (expensePeriod === "custom" && expense.date >= expenseStart && expense.date <= expenseEnd)) &&
        (expenseCategory === "all" || expense.category === expenseCategory) &&
        (expensePayment === "all" || expense.payment === expensePayment))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [expenses, expensePeriod, week.start, week.end, expenseAnchor, expenseStart, expenseEnd, expenseCategory, expensePayment]);
  const filteredExpenseTotal = round2(
    filteredExpenses.reduce((sum, expense) => sum + expense.amount, 0),
  );
  const mileageChecks = useMemo(() => courses.filter(course => course.type === "adapte" && course.longMileage)
    .map(course => ({ course, ...mileagePayrollCheck(course, courses, payStatements) }))
    .sort((a, b) => b.course.date.localeCompare(a.course.date)), [courses, payStatements]);
  const comparisons = useMemo(() => {
    const eligibleCourses = courses.filter(c => !c.verifiedBillId || c.verifiedBillId === selectedStatementId);
    const allocation = matchPayrollRows(eligibleCourses, payRows, payrollCourseMatchesRow, payrollDifference);
    const used = new Set<string>();
    const payDates = new Set(getPayrollCourseDates(payRows));
    const rows: Array<
      PayRow & {
        status: "missing-app" | "ok" | "different" | "missing-pay";
        appAmount: number | null;
        appTip: number | null;
        courseId: string | null;
      }
    > = payRows.map((row, rowIndex) => {
      const courseIndex = allocation.assigned.get(rowIndex);
      const course = courseIndex === undefined ? undefined : eligibleCourses[courseIndex];
      const difference = (c: Course) => payrollDifference(c, row);
      if (!course)
        return {
          ...row,
          status: "missing-app" as const,
          appAmount: null,
          appTip: null,
          courseId: null,
        };
      used.add(course.id);
      return {
        ...row,
        status:
          isExactPayrollMatch(difference(course)) ? ("ok" as const) : ("different" as const),
        appAmount: course.amount,
        appTip: course.tip,
        courseId: course.id,
      };
    });
    for (const c of eligibleCourses) {
      if (
        !payDates.has(c.date) ||
        used.has(c.id) ||
        !isPayrollCourse(c)
      )
        continue;
      const coupon = isDepositedCoupon(c);
      rows.push({
        key:
          c.type === "adapte"
            ? c.hob || "Sans HOB"
            : coupon
              ? c.couponNumber || "Coupon sans numéro"
              : c.teoId || "Course carte",
        type: c.type,
        date: c.date,
        amount: 0,
        tip: 0,
        ...(coupon
          ? {
              paymentKind: "coupon" as const,
              couponNumber: c.couponNumber || "",
              couponAccount: c.couponAccount || "",
            }
          : c.type === "taxi"
            ? { paymentKind: "card" as const }
            : {}),
        status: "missing-pay" as const,
        appAmount: c.amount,
        appTip: c.tip,
        courseId: c.id,
      });
    }
    return rows;
  }, [payRows, courses, selectedStatementId]);
  const statementTotalAudits = useMemo(() => new Map(payStatements.map(statement => [statement.id, auditPayrollTotal(statement.rawText)])), [payStatements]);
  const statementWarnings = useMemo(() => {
    const warnings: Record<string, number> = {};
    for (const statement of payStatements) {
      const dates = new Set(getPayrollCourseDates(statement.rows));
      if (!dates.size) {
        warnings[statement.id] = 0;
        continue;
      }
      const eligible = courses.filter(course => dates.has(course.date) && isPayrollCourse(course) && (!course.verifiedBillId || course.verifiedBillId === statement.id));
      const allocation = matchPayrollRows(eligible, statement.rows, payrollCourseMatchesRow, payrollDifference);
      let missing = eligible.length - allocation.used.size;
      statement.rows.forEach((row, index) => {
        const courseIndex = allocation.assigned.get(index);
        if (courseIndex === undefined || !isExactPayrollMatch(payrollDifference(eligible[courseIndex], row))) missing++;
      });
      warnings[statement.id] = missing;
    }
    return warnings;
  }, [payStatements, courses]);
  const filteredPayStatements = useMemo(() => {
    const query = billSearch.trim().toLowerCase();
    let bounds: [string, string] | null = null;

    if (billPeriod === "last-week") {
      const previousStart = new Date(
        `${currentTuesdayWeek().start}T12:00:00`,
      );
      previousStart.setDate(previousStart.getDate() - 7);
      const previousEnd = new Date(previousStart);
      previousEnd.setDate(previousEnd.getDate() + 6);
      bounds = [dateKey(previousStart), dateKey(previousEnd)];
    } else if (billPeriod === "month") {
      const currentDate = new Date(`${today()}T12:00:00`);
      const monthStart = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth(),
        1,
      );
      const monthEnd = new Date(
        currentDate.getFullYear(),
        currentDate.getMonth() + 1,
        0,
      );
      bounds = [dateKey(monthStart), dateKey(monthEnd)];
    } else if (billPeriod === "custom") {
      bounds =
        billCustomStart <= billCustomEnd
          ? [billCustomStart, billCustomEnd]
          : [billCustomEnd, billCustomStart];
    }

    return payStatements.filter((statement) => {
      const courseDates = getPayrollCourseDates(statement.rows);
      const matchesSearch =
        !query ||
        statement.id.toLowerCase().includes(query) ||
        statement.fileName.toLowerCase().includes(query) ||
        statement.invoiceDate.includes(query) ||
        courseDates.some((date) => date.includes(query));
      const matchesPeriod =
        !bounds ||
        courseDates.some((date) => date >= bounds[0] && date <= bounds[1]);
      const hasIssues = (statementWarnings[statement.id] || 0) > 0 || statementTotalAudits.get(statement.id)?.status !== "ok";
      const matchesActivity = billActivity === "all" ||
        statement.rows.some(row => matchesCourseActivity(row, billActivity));
      const matchesStatus =
        billStatus === "all" ||
        (billStatus === "issues" && hasIssues) ||
        (billStatus === "clear" && !hasIssues);

      return matchesSearch && matchesPeriod && matchesStatus && matchesActivity;
    }).sort((left, right) => {
      const leftDate = getPayrollCourseDates(left.rows).sort().at(-1) || left.invoiceDate || "";
      const rightDate = getPayrollCourseDates(right.rows).sort().at(-1) || right.invoiceDate || "";
      return rightDate.localeCompare(leftDate) || right.id.localeCompare(left.id);
    });
  }, [
    billCustomEnd,
    billCustomStart,
    billActivity,
    billPeriod,
    billSearch,
    billStatus,
    payStatements,
    statementWarnings,
    statementTotalAudits,
  ]);
  const selectedPayStatement =
    payStatements.find((statement) => statement.id === selectedStatementId) ||
    null;
  const selectedTotalAudit = selectedPayStatement ? statementTotalAudits.get(selectedPayStatement.id) : undefined;
  const comparisonIssues = selectedPayStatement
    ? comparisons.filter((row) => row.status !== "ok")
    : [];
  const comparisonMatches = selectedPayStatement
    ? comparisons.filter((row) => row.status === "ok")
    : [];
  function closeSelectedPayStatement() {
    setSelectedStatementId("");
    setPayRows([]);
    setPayFile("");
  }
  function togglePayStatement(statement: PayStatement) {
    if (statement.id === selectedStatementId) {
      closeSelectedPayStatement();
      return;
    }
    setSelectedStatementId(statement.id);
    setPayRows(statement.rows);
    setPayFile(statement.fileName);
  }
  const flash = (t: string) => {
    setNotice(t);
    window.setTimeout(() => setNotice(""), 2400);
  };
  function addCustomPaymentMethod(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = formatPaymentMethodName(newPaymentName);
    const error = customPaymentNameError(name, customPaymentMethods) ||
      customPaymentRateError(newPaymentRate);
    if (error) { setNewPaymentError(error); return; }
    const rate = Number(newPaymentRate.replace(",", "."));
    setSettings(current => ({
      ...current,
      customPaymentMethods: [...normalizeCustomPaymentMethods(current.customPaymentMethods), name],
      customPaymentFees: setCustomPaymentRate(current.customPaymentFees, name, rate),
    }));
    setNewPaymentName("");
    setNewPaymentRate("");
    setNewPaymentError("");
    flash(`Mode « ${name} » ajouté avec ${rate.toLocaleString("fr-CA")} % de frais.`);
  }
  function removeCustomPaymentMethod(name: string) {
    const count = courses.filter(course =>
      course.type === "taxi" && samePaymentMethod(course.payment, name)).length;
    if (!window.confirm(count
      ? `Retirer « ${name} » des choix de paiement ? Les ${count} course(s) déjà enregistrée(s) conserveront ce mode et resteront consultables dans l’Historique.`
      : `Retirer le mode de paiement « ${name} » ?`)) return;
    setSettings(current => ({
      ...current,
      customPaymentMethods: normalizeCustomPaymentMethods(current.customPaymentMethods)
        .filter(item => !samePaymentMethod(item, name)),
    }));
    if (!editingId) setTaxi(current =>
      samePaymentMethod(current.payment, name) ? {...current, payment: "Téo / carte"} : current);
    setNewPaymentError("");
    flash("Mode retiré des réglages. Les courses existantes sont conservées.");
  }
  function resetExpenseForm(date = expenseForm.date || today()) {
    setExpenseEditingId(null);
    setExpenseForm({
      date,
      category: "Essence",
      amount: "",
      payment: "Carte",
      note: "",
    });
  }
  function saveExpense(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = parseMoneyInput(expenseForm.amount);
    if (!expenseForm.date || !Number.isFinite(amount) || amount <= 0) {
      flash("Inscrivez une date et un montant valide.");
      return;
    }
    const expense: TaxiExpense = {
      id: expenseEditingId || crypto.randomUUID(),
      date: expenseForm.date,
      category: expenseForm.category,
      amount,
      payment: expenseForm.payment,
      note: expenseForm.note.trim(),
    };
    setExpenses((current) =>
      expenseEditingId
        ? current.map((item) => (item.id === expenseEditingId ? expense : item))
        : [expense, ...current],
    );
    resetExpenseForm(expense.date);
    flash(expenseEditingId ? "Dépense modifiée." : "Dépense ajoutée.");
  }
  function editExpense(expense: TaxiExpense) {
    setExpenseEditingId(expense.id);
    setExpenseForm({
      date: expense.date,
      category: expense.category,
      amount: formatMoneyInput(expense.amount),
      payment: expense.payment,
      note: expense.note || "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function deleteExpense(expenseId: string) {
    if (!window.confirm("Supprimer cette dépense?")) return;
    setExpenses((current) => current.filter((expense) => expense.id !== expenseId));
    if (expenseEditingId === expenseId) resetExpenseForm();
    flash("Dépense supprimée.");
  }
  function openExpenseWeekHistory() {
    setTaxi((current) => ({ ...current, date: expenseAnchor }));
    setAdapted((current) => ({ ...current, date: expenseAnchor }));
    setTab("taxi");
    setHistoryPeriod("week");
    setHistoryType("all");
    setHistoryPayment("all");
    setHistorySearch("");
    setMobilePage("history");
    window.requestAnimationFrame(() => document.getElementById("history")?.scrollIntoView({ behavior: "smooth" }));
  }
  function changeCoursePayment(courseId: string, payment: string) {
    setCourses((current) =>
      current.map((course) => {
        if (course.id !== courseId) return course;
        const updated: Course = { ...course, payment };
        if (payment === "Coupon") {
          updated.couponStatus = course.couponStatus || "pending";
        } else {
          delete updated.couponStatus;
          delete updated.couponNumber;
          delete updated.couponAccount;
        }
        return updated;
      }),
    );
    flash("Mode de paiement modifié.");
  }
  function correctFromTeo(row: (typeof comparisons)[number]) {
    if (!row.courseId || row.status !== "different") return;
    setCourses((current) =>
      current.map((course) => {
        if (course.id !== row.courseId) return course;
        const coupon = isCouponPayRow(row);
        return {
          ...course,
          amount: coupon
            ? round2(Math.max(0, row.amount + row.tip - course.tip))
            : row.amount,
          tip: coupon ? course.tip : row.tip,
          tipPending: false,
          ...(row.type === "taxi" && !coupon ? { teoId: row.key } : {}),
          ...(coupon
            ? {
                couponNumber: row.couponNumber || course.couponNumber || "",
                couponAccount: row.couponAccount || course.couponAccount || "",
              }
            : {}),
          verified: true,
          verifiedBillId: selectedStatementId,
          verifiedAt: new Date().toISOString(),
        };
      }),
    );
    flash("Course corrigée selon la fiche Téo.");
  }
  function deleteCheckedCourse(courseId: string) {
    if (!window.confirm("Supprimer cette course de l’application?")) return;
    setCourses((current) => current.filter((course) => course.id !== courseId));
    flash("Course supprimée.");
  }
  function savePayRow(row: PayRow) {
    const coupon = isCouponPayRow(row);
    const billedDuration =
      row.type === "adapte"
        ? Math.max(row.amount / settings.adaptedRate, settings.adaptedMinimum)
        : undefined;
    const course: Course = {
      id: crypto.randomUUID(),
      type: row.type,
      date: row.date,
      amount: row.amount,
      tip: row.tip,
      payment:
        row.type === "adapte"
          ? "Transport adapté"
          : coupon
            ? "Coupon"
            : "Téo / carte",
      ...(row.type === "taxi" && !coupon ? { teoId: row.key } : {}),
      ...(row.type === "taxi" ? { taxiCategory: defaultTaxiCategory(settings) } : {}),
      ...(coupon
        ? {
            couponStatus: "deposited" as const,
            couponNumber: row.couponNumber || row.key,
            couponAccount: row.couponAccount || "",
          }
        : {}),
      ...(row.type === "adapte"
        ? {
            hob: row.key,
            duration: billedDuration,
            billedDuration,
          }
        : {}),
      perception: 0,
      verified: true,
      verifiedBillId: selectedStatementId,
      verifiedAt: new Date().toISOString(),
    };
    setCourses([course, ...courses]);
    flash(`${payRowTitle(row)} enregistré${row.type === "adapte" ? "e" : ""}.`);
  }
  function scrollToAddSection() {
    // Wait for React to reveal the Ajouter page before scrolling to its form.
    // A second frame also works when the user taps Ajouter while already there.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.getElementById("workspace")?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          block: "start",
        });
      });
    });
  }
  function editCourse(course: Course) {
    setEditingId(course.id);
    if (course.type === "taxi") setTaxiEntryMode("manual");
    setTaxiSev(!!course.sevAdded);
    setAdaptedSev(!!course.sevAdded);
    setMobilePage("add");
    if (course.type === "taxi") {
      setTaxi({
        date: course.date,
        amount: formatMoneyInput(round2(course.amount + course.tip)),
        tip: course.tipPending ? "" : formatMoneyInput(course.tip),
        payment: isCardPayment(course.payment) ? "Téo / carte" : course.payment,
        couponStatus: course.couponStatus || "pending",
        couponNumber: course.couponNumber || "",
        couponAccount: course.couponAccount || "",
        category: course.taxiCategory || "centre-ville",
      });
      setTab("taxi");
    } else {
      const start = course.start || "09:00";
      const fallbackEnd = new Date(`2000-01-01T${start}:00`);
      fallbackEnd.setMinutes(
        fallbackEnd.getMinutes() + Math.round((course.duration || 2) * 60),
      );
      setAdapted({
        date: course.date,
        hob: course.hob || "",
        start,
        end:
          course.end ||
          `${String(fallbackEnd.getHours()).padStart(2, "0")}:${String(fallbackEnd.getMinutes()).padStart(2, "0")}`,
        perception: course.perception
          ? formatMoneyInput(course.perception)
          : "",
        longMileage: !!course.longMileage,
      });
      setTab("adapte");
    }
    scrollToAddSection();
  }
  function setSevStatus(id: string, added: boolean) {
    setCourses((current) => current.map((course) => course.id === id ? { ...course, sevAdded: added } : course));
  }
  function cancelEdit() {
    setEditingId(null);
    setTaxiSev(false);
    setAdaptedSev(false);
    setTaxi({
      date: today(),
      amount: "",
      tip: "",
      payment: "Téo / carte",
      couponStatus: "pending",
      couponNumber: "",
      couponAccount: "",
      category: defaultTaxiCategory(settings),
    });
    setAdapted({
      ...defaultAdaptedTimes(),
      hob: "",
      perception: "",
      longMileage: false,
    });
  }
  // Parse each PDF separately; never change verification or saved data on failure.
  async function parsePayStatement(file: File): Promise<PayStatement> {
    return parsePayrollText(await readPayrollPdf(file), file.name);
  }

  // One batch is committed together. Successful PDFs survive other unreadable
  // PDFs; duplicate BILL numbers inside the same selection cannot overwrite one
  // another, and an existing bank receipt is preserved on re-import.
  async function importPayPdfFiles(files: File[]): Promise<boolean[]> {
    const imported = files.map(() => false);
    if (!files.length || payImportBusyRef.current) return imported;
    payImportBusyRef.current = true;
    setPayLoading(true);
    setPayProgress("");
    setPayError("");
    const successful: PayStatement[] = [];
    const failures: string[] = [];
    const billIds = new Set<string>();
    let totalBytes = 0;
    try {
      for (const [index, file] of files.entries()) {
        setPayProgress(`Lecture ${index + 1}/${files.length} : ${file.name}`);
        try {
          if (index >= 20) throw new Error("Maximum 20 PDF par sélection.");
          if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf")
            throw new Error("Ce fichier n’est pas un PDF.");
          if (file.size > 20 * 1024 * 1024) throw new Error("PDF de plus de 20 Mo.");
          totalBytes += file.size;
          if (totalBytes > 50 * 1024 * 1024)
            throw new Error("Limite de 50 Mo par sélection dépassée.");
          const statement = await parsePayStatement(file);
          if (billIds.has(statement.id))
            throw new Error(`La fiche ${statement.id} figure déjà dans cette sélection.`);
          billIds.add(statement.id);
          successful.push(statement);
          imported[index] = true;
        } catch (error) {
          const message = error instanceof Error ? error.message : "Fichier illisible";
          failures.push(`${file.name} : ${message}`);
          console.error("Import de fiche Téo :", file.name, error);
        }
      }
      if (successful.length) {
        setPayStatements(current => {
          const byId = new Map(current.map(item => [item.id, item]));
          for (const statement of successful) {
            byId.set(statement.id, retainBankReceipt(statement, byId.get(statement.id)));
          }
          // Most recently imported bills appear first, without duplicated IDs.
          return [
            ...successful.map(item => byId.get(item.id)!),
            ...current.filter(item => !billIds.has(item.id)),
          ];
        });
        const last = successful[successful.length - 1];
        setPayRows(last.rows);
        setPayFile(successful.length > 1 ? `${successful.length} PDF importés · dernier : ${last.fileName}` : last.fileName);
        setSelectedStatementId(last.id);
        setBillSearch("");
        setBillStatus("all");
        setBillPeriod("all");
        setBillActivity("all");
        flash(`${successful.length} fiche${successful.length > 1 ? "s" : ""} de paie enregistrée${successful.length > 1 ? "s" : ""} · consultez-les ci-dessous.`);
        window.setTimeout(() => document.getElementById("pay-statement-analysis")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
      }
      if (failures.length) setPayError(
        `${successful.length} PDF importé${successful.length > 1 ? "s" : ""}, ${failures.length} échec${failures.length > 1 ? "s" : ""} :\n${failures.join("\n")}`
      );
    } finally {
      payImportBusyRef.current = false;
      setPayLoading(false);
      setPayProgress("");
    }
    return imported;
  }

  async function importPayPdf(file?: File): Promise<boolean> {
    return (await importPayPdfFiles(file ? [file] : []))[0] || false;
  }
  function addTaxi(e: React.FormEvent) {
    e.preventDefault();
    const total = parseMoneyInput(taxi.amount);
    const tip = parseMoneyInput(taxi.tip);
    if (!total || total < 0)
      return flash("Entrez un montant total valide.");
    const previous = courses.find(course => course.id === editingId);
    const keepUnknownTip = !!previous?.tipPending && taxi.tip.trim() === "" && isCardPayment(taxi.payment);
    if (taxi.tip === "" && !keepUnknownTip)
      return flash("Entrez le pourboire, même s’il est de 0,00 $.");
    if (tip > total)
      return flash("Le pourboire ne peut pas dépasser le montant total.");
    if (
      taxi.payment === "Coupon" &&
      !normalizeCouponReference(taxi.couponNumber)
    )
      return flash("Entrez le numéro du coupon.");
    if (
      taxi.payment === "Coupon" &&
      !normalizeCouponReference(taxi.couponAccount)
    )
      return flash("Entrez le numéro de compte du coupon.");
    const updated: Course = {
      id: editingId || crypto.randomUUID(),
      type: "taxi",
      ...(previous?.teoId ? { teoId: previous.teoId } : {}),
      ...(previous?.sourceFingerprint ? { sourceFingerprint: previous.sourceFingerprint } : {}),
      ...(previous?.sourceContentFingerprint ? { sourceContentFingerprint: previous.sourceContentFingerprint } : {}),
      tipPending: keepUnknownTip,
      sevAdded: isCardPayment(taxi.payment) && taxiSev,
      ...(editingId ? { sevTaxExempt: courses.find(c=>c.id === editingId)?.sevTaxExempt ?? false, sevLevyCount: courses.find(c=>c.id === editingId)?.sevLevyCount ?? 1 } : {}),
      date: taxi.date,
      amount: round2(total - tip),
      tip: round2(tip),
      payment: taxi.payment,
      ...(taxi.payment === "Coupon"
        ? {
            couponStatus: taxi.couponStatus,
            couponNumber: taxi.couponNumber.trim().toUpperCase(),
            couponAccount: taxi.couponAccount.trim().toUpperCase(),
          }
        : {}),
      taxiCategory: taxi.category,
    };
    setCourses(
      editingId
        ? courses.map((c) => (c.id === editingId ? updated : c))
        : [updated, ...courses],
    );
    const wasEditing = Boolean(editingId);
    setEditingId(null);
    setTaxiSev(false);
    setTaxi({
      ...taxi,
      category: defaultTaxiCategory(settings),
      amount: "",
      tip: "",
      couponNumber: "",
      couponAccount: "",
    });
    flash(wasEditing ? "Course taxi modifiée." : "Course taxi ajoutée.");
  }

  const parseTabletPhoto = (rawText: string) => {
    const text = rawText
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\r/g, "\n");
    const upperText = text.toUpperCase();
    const monthHeader = upperText.match(
      /\b(JANVIER|FEVRIER|MARS|AVRIL|MAI|JUIN|JUILLET|AOUT|SEPTEMBRE|OCTOBRE|NOVEMBRE|DECEMBRE)\s+(20\d{2})\b/,
    );
    // The month title on the tablet is often very pale and may be omitted by
    // OCR. In that case, use the year currently selected in the form rather
    // than the device's current date.
    const headerYear = monthHeader?.[2] || taxi.date.slice(0, 4) || String(new Date().getFullYear());
    const dateFromSegment = (segment: string) => parsePhotoDate(segment, headerYear);
    // On reflective tablet photos, Tesseract commonly reads 45,60 $ as
    // "4560$" and 167,88 $ as "167885" (the final 5 is the $ sign).
    const amountPattern = /\b(\d{1,4}[,.]\d{2})\s*[$§]?|(?:^|\n)[^\d\n]{0,16}(\d{3,6})(?![\d,.])\s*[$§]/gm;
    const matches = [...text.matchAll(amountPattern)].filter((match) => {
      const value = match[1] || match[2] || "";
      return !value.includes("/") && !/^20\d{2}$/.test(value);
    });
    const detected: PhotoCourse[] = [];
    matches.forEach((match, index) => {
      const start = match.index || 0;
      const end = matches[index + 1]?.index ?? text.length;
      const segment = text.slice(start, end).toUpperCase();
      const date = dateFromSegment(segment);
      if (!date) return;
      let recognizedAmount = match[1] || match[2] || "";
      let total: number;
      if (/[,.]/.test(recognizedAmount)) {
        total = Number(recognizedAmount.replace(",", "."));
      } else {
        // A six-digit compact value ending in 5 is usually "16788" + a
        // dollar sign misread as 5.
        if (recognizedAmount.length === 6 && recognizedAmount.endsWith("5"))
          recognizedAmount = recognizedAmount.slice(0, -1);
        total = Number(recognizedAmount) / 100;
      }
      if (!Number.isFinite(total) || total <= 0 || total > 1000) return;
      // Paid no-shows, account and card rides share the Téo payroll flow.
      if (!isImportableTeoPayment(segment, total)) return;
      detected.push({
        id: `photo-${Date.now()}-${index}`,
        date,
        total: total.toFixed(2).replace(".", ","),
        tip: "",
        category: photoCategory(segment, defaultTaxiCategory(settings), settings.airportEnabled),
        selected: true,
      });
    });

    return detected;
  };

  const readTabletPhotos = async (files: FileList | null) => {
    // FileList is live: resetting the input clears it while the worker loads.
    // Keep the File objects before the first await.
    const selectedFiles = Array.from(files || []);
    if (!selectedFiles.length) return;
    setPhotoReading(true);
    setPhotoProgress(0);
    setPhotoMessage("Lecture des photos…");
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("fra", undefined, {
        logger: (message) => {
          if (message.status === "recognizing text")
            setPhotoProgress(Math.round((message.progress || 0) * 100));
        },
      });
      await worker.setParameters({ tessedit_pageseg_mode: "6" as import("tesseract.js").PSM });
      const allDetected: PhotoCourse[] = [];
      try {
      for (let index = 0; index < selectedFiles.length; index += 1) {
        setPhotoMessage(`Lecture de la capture ${index + 1} sur ${selectedFiles.length}…`);
        const result = await worker.recognize(selectedFiles[index]);
        const digest = await crypto.subtle.digest("SHA-256", await selectedFiles[index].arrayBuffer());
        const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
        const content = photoScreenContent(result.data.text);
        const contentDigest = content ? await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content)) : null;
        const contentFingerprint = contentDigest ? Array.from(new Uint8Array(contentDigest), byte => byte.toString(16).padStart(2, "0")).join("") : "";
        allDetected.push(...parseTabletPhoto(result.data.text).map((item, rowIndex) => ({ ...item, sourceFingerprint: `${fingerprint}:${rowIndex}`, ...(contentFingerprint ? { sourceContentFingerprint: `${contentFingerprint}:${item.date}:${rowIndex}` } : {}) })));
      }
      } finally { await worker.terminate(); }
      const unique = uniquePhotoCandidates(allDetected);
      const duplicateCaptureRows = allDetected.length - unique.length;
      const checked = unique.map((item) => {
        const duplicate = photoPreviewDuplicateStatus(item, unique, courses);
        return { ...item, alreadyRecorded: duplicate === "exact", selected: duplicate === "new" };
      });
      const existingCount = checked.filter(item => photoPreviewDuplicateStatus(item, checked, courses) === "possible").length;
      setPhotoCourses(checked);
      setPhotoMessage(
        checked.length
          ? `${checked.length} course${checked.length > 1 ? "s" : ""} Téo détectée${checked.length > 1 ? "s" : ""} (Carte, Compte ou No show payé)${duplicateCaptureRows ? ` · ${duplicateCaptureRows} répétition(s) entre captures ignorée(s)` : ""}${existingCount ? ` · ${existingCount} à confirmer (même date et montant)` : ""}. Pourboire facultatif : laissez vide pour le récupérer depuis la fiche Téo.`
          : "Aucune course Carte, Compte ou No show payé reconnue dans cette capture. Vérifiez que les montants, dates et modes de paiement sont visibles.",
      );
    } catch (error) {
      console.error(error);
      setPhotoMessage("La photo n’a pas pu être analysée. Essayez une image plus nette.");
    } finally {
      setPhotoReading(false);
      setPhotoProgress(0);
    }
  };

  const savePhotoCourses = () => {
    const selected = photoCourses.filter((item) => item.selected);
    if (!selected.length) { setPhotoMessage("Sélectionnez au moins une course."); return; }
    const invalid = selected.map(photoCandidateError).find(Boolean);
    if (invalid) { setPhotoMessage(invalid); flash(invalid); return; }
    const existingOrAdded = [...courses];
    let added = 0;
    let duplicates = 0;
    selected.forEach((item, index) => {
      const total = parseMoneyInput(item.total);
      const tip = parseMoneyInput(item.tip);
      if (tip > total) return;
      const duplicate = photoDuplicateStatus(item, existingOrAdded) === "exact";
      if (duplicate) { duplicates += 1; return; }
      existingOrAdded.unshift({
        id: crypto.randomUUID(),
        ...(item.sourceFingerprint ? { sourceFingerprint: item.sourceFingerprint } : {}),
        ...(item.sourceContentFingerprint ? { sourceContentFingerprint: item.sourceContentFingerprint } : {}),
        type: "taxi",
        date: item.date,
        amount: round2(total - tip),
        tip: round2(tip),
        tipPending: item.tip.trim() === "",
        payment: "Téo / carte",
        taxiCategory: settings.airportEnabled ? item.category : "centre-ville",
      });
      added += 1;
    });
    setCourses(existingOrAdded);
    setPhotoCourses([]);
    setPhotoMessage(`${added} course${added !== 1 ? "s" : ""} ajoutée${added !== 1 ? "s" : ""}${duplicates ? ` · ${duplicates} doublon${duplicates > 1 ? "s" : ""} ignoré${duplicates > 1 ? "s" : ""}` : ""}.`);
  };
  function addAdapted(e: React.FormEvent) {
    e.preventDefault();
    const hob = adapted.hob.toUpperCase().trim();
    if (!/^HOB\d{4}$/.test(hob))
      return flash("Le numéro doit ressembler à HOB1045.");
    const start = new Date(`${adapted.date}T${adapted.start}`);
    let end = new Date(`${adapted.date}T${adapted.end}`);
    if (end <= start) end = new Date(end.getTime() + 86400000);
    // Calculate the fare from exact elapsed time (minutes), not from the
    // rounded two-decimal display duration: 2 h 01 min ≠ 2.02 h.
    const exactHours = (end.getTime() - start.getTime()) / 3600000;
    if (!Number.isFinite(exactHours) || exactHours <= 0 || exactHours > 24)
      return flash("Vérifiez les heures saisies.");
    const duration = Math.round(exactHours * 100) / 100;
    const billedDuration = Math.max(exactHours, settings.adaptedMinimum);
    const updated: Course = {
      id: editingId || crypto.randomUUID(),
      type: "adapte",
      date: adapted.date,
      sevAdded: adaptedSev,
      ...(editingId ? { sevTaxExempt: courses.find(c=>c.id === editingId)?.sevTaxExempt ?? false, sevLevyCount: courses.find(c=>c.id === editingId)?.sevLevyCount ?? 0 } : {}),
      amount: round2(billedDuration * settings.adaptedRate),
      longMileage: !!adapted.longMileage,
      ...(adapted.longMileage ? { mileageBaseAmount: round2(billedDuration * settings.adaptedRate) } : {}),
      tip: 0,
      payment: "Transport adapté",
      duration,
      billedDuration,
      hob,
      perception: parseMoneyInput(adapted.perception),
      start: adapted.start,
      end: adapted.end,
    };
    setCourses(
      editingId
        ? courses.map((c) => (c.id === editingId ? updated : c))
        : [updated, ...courses],
    );
    const wasEditing = Boolean(editingId);
    setEditingId(null);
    setAdapted({ ...defaultAdaptedTimes(), hob: "", perception: "", longMileage: false });
    setAdaptedSev(false);
    flash(
      wasEditing
        ? "Tournée modifiée."
        : `Transport ajouté · ${billedDuration.toFixed(2)} h payées.`,
    );
  }
  const firebaseErrorMessage = (error: unknown) => {
    const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
    if (code.includes("email-already-in-use")) return "Ce courriel possède déjà un compte.";
    if (code.includes("invalid-credential")) return "Courriel ou mot de passe incorrect.";
    if (code.includes("weak-password")) return "Le mot de passe doit contenir au moins 6 caractères.";
    if (code.includes("invalid-email")) return "Entrez une adresse courriel valide.";
    if (code.includes("popup-closed")) return "La connexion Google a été annulée.";
    if (code.includes("unauthorized-domain")) return "Ce domaine doit être autorisé dans Firebase Authentication.";
    return "La connexion a échoué. Réessayez.";
  };
  const submitAuth = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setAuthBusy(true); setAuthMessage("");
    try {
      if (authMode === "register") {
        const credential = await createUserWithEmailAndPassword(auth, authForm.email.trim(), authForm.password);
        if (authForm.name.trim()) await updateProfile(credential.user, { displayName: authForm.name.trim() });
      } else await signInWithEmailAndPassword(auth, authForm.email.trim(), authForm.password);
    } catch (error) { setAuthMessage(firebaseErrorMessage(error)); }
    finally { setAuthBusy(false); }
  };
  const connectGoogle = async () => {
    setAuthBusy(true); setAuthMessage("");
    try { await signInWithPopup(auth, new GoogleAuthProvider()); }
    catch (error) { setAuthMessage(firebaseErrorMessage(error)); }
    finally { setAuthBusy(false); }
  };
  const resetPassword = async () => {
    if (!authForm.email.trim()) { setAuthMessage("Entrez d’abord votre courriel."); return; }
    setAuthBusy(true);
    try { await sendPasswordResetEmail(auth, authForm.email.trim()); setAuthMessage("Le courriel de réinitialisation a été envoyé."); }
    catch (error) { setAuthMessage(firebaseErrorMessage(error)); }
    finally { setAuthBusy(false); }
  };
  const renderPayComparison = (
    row: (typeof comparisons)[number],
    index: number,
    group: string,
  ) => {
    const appTotal =
      row.appAmount === null
        ? null
        : row.appAmount + (row.appTip || 0);
    const teoTotal =
      row.status === "missing-pay" ? null : row.amount + row.tip;
    const title = payRowTitle(row);
    const mileage = mileageChecks.find(item => item.course.id === row.courseId);
    const statusLabel =
      row.status === "ok"
        ? "Correspond"
        : row.status === "different"
          ? "Montant différent"
          : row.status === "missing-app"
            ? "À enregistrer"
            : "Absente du PDF";
    const statusText =
      row.status === "ok"
        ? "Les montants de l’application et de la fiche sont identiques."
        : row.status === "different"
          ? row.type === "adapte"
            ? "La date et le numéro HOB correspondent, mais le montant est différent."
            : isCouponPayRow(row)
              ? "La date, le coupon et le compte correspondent, mais le total est différent."
              : "Le montant de la course ou le pourboire est différent."
          : row.status === "missing-app"
            ? "Cette course apparaît sur la fiche Téo, mais pas dans l’application."
            : "Cette course est dans l’application, mais elle n’apparaît pas sur la fiche Téo.";

    return (
      <article
        className={`pay-course-card ${row.status}`}
        key={`${group}-${row.key}-${row.date}-${index}`}
      >
        <header className="pay-course-head">
          <span className="status-dot">{row.status === "ok" ? "✓" : "!"}</span>
          <div>
            <b>{title}</b>
            <small>
              {new Date(row.date + "T12:00").toLocaleDateString("fr-CA", {
                weekday: "short",
                day: "numeric",
                month: "short",
              })}
            </small>
            {isCouponPayRow(row) && (
              <small>
                Compte {row.couponAccount || "non lu dans le PDF"}
              </small>
            )}
          </div>
          <em>{statusLabel}</em>
        </header>

        <p className="pay-course-status">{statusText}</p>
        {mileage && <p className="statement-warning">Kilométrage élevé · {mileage.label}{mileage.difference !== null ? " · Écart : " + money(mileage.difference) : ""}</p>}
        <div className="pay-course-amounts">
          <div>
            <span>Total application</span>
            <b>{appTotal === null ? "—" : money(appTotal)}</b>
          </div>
          <div>
            <span>Total fiche Téo</span>
            <b>{teoTotal === null ? "—" : money(teoTotal)}</b>
          </div>
          {row.type === "taxi" && !isCouponPayRow(row) && (
            <>
              <div>
                <span>Pourboire application</span>
                <b>
                  {row.appTip === null ? "—" : money(row.appTip || 0)}
                </b>
              </div>
              <div>
                <span>Pourboire fiche Téo</span>
                <b>
                  {row.status === "missing-pay" ? "—" : money(row.tip)}
                </b>
              </div>
            </>
          )}
          {isCouponPayRow(row) && row.appTip !== null && (
            <div>
              <span>Pourboire saisi manuellement</span>
              <b>{money(row.appTip || 0)}</b>
            </div>
          )}
        </div>
        {row.status !== "ok" && (
          <div className="pay-course-actions">
            {row.status === "missing-app" && (
              <button
                type="button"
                className="correct-teo"
                onClick={() => savePayRow(row)}
              >
                Enregistrer dans l’application
              </button>
            )}
            {row.status === "different" && row.courseId && (
              <button
                type="button"
                className="correct-teo"
                onClick={() => correctFromTeo(row)}
              >
                Corriger selon Téo
              </button>
            )}
            {row.courseId && (
              <>
                <select
                  aria-label={`Changer le mode de paiement de ${title}`}
                  defaultValue=""
                  onChange={(event) => {
                    if (event.target.value)
                      changeCoursePayment(row.courseId!, event.target.value);
                  }}
                >
                  <option value="" disabled>
                    Changer paiement
                  </option>
                  <option value="Téo / carte">Téo / carte</option>
                  <option value="Espèces">Espèces</option>
                  <option value="Coupon">Coupon</option>
                  <option value="Machine crédit">Machine crédit</option>
                </select>
                <button
                  type="button"
                  className="check-delete"
                  onClick={() => deleteCheckedCourse(row.courseId!)}
                >
                  Supprimer
                </button>
              </>
            )}
          </div>
        )}
      </article>
    );
  };
  if (!authReady) return <main className="auth-page"><div className="auth-loader">Chargement…</div></main>;
  if (user && !loaded) return <main className="auth-page"><div className="auth-loader"><p>{authMessage || "Chargement de vos données…"}</p>{authMessage && <button type="button" onClick={() => window.location.reload()}>Réessayer</button>}</div></main>;
  if (!user) return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand"><span className="mark">T</span><div><h1>Mes courses</h1><p>Téo Taxi · Montréal</p></div></div>
        <div className="auth-heading"><span>{authMode === "login" ? "Bon retour" : "Nouveau chauffeur"}</span><h2>{authMode === "login" ? "Se connecter" : "Créer un compte"}</h2><p>Connectez-vous pour accéder à vos courses et à vos fiches de paie.</p></div>
        {authMode === "register" && <section className="new-driver-guide" aria-label="Comment fonctionne l’application">
          <b>Votre assistant de travail Téo</b>
          <p>Entrez vos courses taxi ou transport adapté, ou importez vos captures d’écran Téo : les courses « Carte », « Compte » et les « No show » payés sont proposés.</p>
          <ul>
            <li>Le revenu net calcule les frais Téo, redevances aéroport et dépenses.</li>
            <li>Les pourboires sont séparés du montant total de chaque course.</li>
            <li>Les fiches de paie sont comparées à vos courses pour trouver les différences.</li>
          </ul>
          <small>Vos données sont enregistrées dans votre compte et restent séparées de celles des autres chauffeurs.</small>
        </section>}
        <button className="google-button" type="button" disabled={authBusy} onClick={connectGoogle}><span>G</span> Continuer avec Google</button>
        <div className="auth-divider"><span>ou avec votre courriel</span></div>
        <form className="auth-form" onSubmit={submitAuth}>
          {authMode === "register" && <label>Nom du chauffeur<input required autoComplete="name" value={authForm.name} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} placeholder="Votre nom" /></label>}
          <label>Courriel<input required type="email" autoComplete="email" value={authForm.email} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} placeholder="nom@exemple.com" /></label>
          <label>Mot de passe<input required minLength={6} type="password" autoComplete={authMode === "login" ? "current-password" : "new-password"} value={authForm.password} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} placeholder="6 caractères minimum" /></label>
          {authMessage && <p className="auth-message" role="status">{authMessage}</p>}
          <button className="auth-submit" disabled={authBusy}>{authBusy ? "Un instant…" : authMode === "login" ? "Se connecter" : "Créer mon compte"}</button>
        </form>
        {authMode === "login" && <button className="auth-link" type="button" onClick={resetPassword}>Mot de passe oublié?</button>}
        <div className="auth-switch"><span>{authMode === "login" ? "Première visite?" : "Vous avez déjà un compte?"}</span><button type="button" onClick={() => { setAuthMode(authMode === "login" ? "register" : "login"); setAuthMessage(""); }}>{authMode === "login" ? "Créer un compte" : "Se connecter"}</button></div>
      </section>
    </main>
  );
  return (
    <main>
      <header className="topbar">
        <div className="brand">
          <span className="mark">T</span>
          <div>
            <h1>Mes courses</h1>
            <p>Téo Taxi · Montréal</p>
          </div>
        </div>
        <button
          className="expense-desktop-launch"
          type="button"
          onClick={() => {
            setMobilePage(mobilePage === "expenses" ? "add" : "expenses");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        >
          {mobilePage === "expenses" ? "← Retour aux courses" : "🧾 Dépenses taxi"}
        </button>
        <button type="button" className="sev-desktop-launch" onClick={() => { setMobilePage("sev"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>☑ SEV</button>
        <button type="button" className="sev-desktop-launch" onClick={() => {setMobilePage("statistics");window.scrollTo({top:0,behavior:"smooth"});}}>📊 Statistiques</button>
        <div className="account-pill" title={user.email || "Compte chauffeur"}>
          <span>{(user.displayName || user.email || "C").charAt(0).toUpperCase()}</span>
          <div><b>{user.displayName || "Chauffeur"}</b><small>{syncState === "saving" ? "Enregistrement…" : syncState === "error" ? "Erreur de sauvegarde" : "Données enregistrées"}</small></div>
        </div>
        <details className="more-navigation" onKeyDown={event=>{if(event.key === "Escape")event.currentTarget.open=false;}}>
          <summary aria-label="Autres pages">☰ Plus</summary>
          <nav aria-label="Autres pages">{([{id:"statistics",label:"📊 Statistiques"},{id:"gps",label:"📍 Heures et kilomètres"},{id:"sev",label:"☑ SEV"},{id:"inspection",label:"🚕 Vérification sommaire"},{id:"renewals",label:"🔔 Renouvellements taxi"},{id:"help",label:"📖 Centre d’aide"},{id:"expenses",label:"🧾 Dépenses"},{id:"settings",label:"⚙ Réglages"}] as const).map(item=><button type="button" key={item.id} aria-current={mobilePage===item.id?"page":undefined} onClick={event=>{setMobilePage(item.id);setEditingId(null);if(item.id === "settings")setTab("settings");const menu=event.currentTarget.closest("details");if(menu)menu.open=false;window.scrollTo({top:0,behavior:"smooth"});}}>{item.label}</button>)}</nav>
        </details>
      </header>
      {syncError && <section className="error-box sync-alert" role="alert">
        <p>{syncError}</p>
        {syncConflict ? (
          <>
            <p className="sync-alert-explanation">
              Deux versions d’une même information sont différentes. Les courses de cet appareil restent conservées.
              Choisissez comment les réunir : une sauvegarde privée sera créée avant tout remplacement.
            </p>
            <div className="sync-alert-actions">
              <button type="button" disabled={syncBusy} onClick={() => void resolveSyncConflict("local")}>
                {syncBusy ? "Synchronisation…" : "Fusionner et garder mes changements"}
              </button>
              <button type="button" disabled={syncBusy} onClick={() => void resolveSyncConflict("cloud")}>
                Charger la version du compte (avec sauvegarde)
              </button>
            </div>
          </>
        ) : (
          <button type="button" onClick={() => setSyncRetry(value => value + 1)}>Réessayer la sauvegarde</button>
        )}
      </section>}
      <div className={`shell page-${mobilePage} tab-${tab}`}>
        {mobilePage === "gps" && <GpsPage key={user.uid} user={user} today={today()} courses={courses.map(c=>({id:c.id,type:c.type,date:c.date,start:c.start,end:c.end,hob:c.hob,net:c.amount+c.tip-serviceFee(c,settings)-(c.perception||0)}))} netForDay={date=>summarizeHomePeriod(homePeriodRides,expenses,{start:date,end:date},today(),settings).net} onBack={()=>{setMobilePage("more");window.scrollTo({top:0,behavior:"smooth"});}} />}
        {mobilePage === "statistics" && <StatisticsPage courses={courses.map(course=>({...course,serviceFee:serviceFee(course,settings),airportFee:course.type === "taxi" && course.taxiCategory === "aeroport" ? settings.airportFee : 0}))} today={today()} dailyGoals={settings.dailyGoals} goalsEnabled={settings.dailyGoalEnabled} onSettings={()=>{setMobilePage("settings");setTab("settings");window.scrollTo({top:0,behavior:"smooth"});}} />}
        {mobilePage === "help" && <HelpCenter onBack={()=>{setMobilePage("home");window.scrollTo({top:0,behavior:"smooth"});}} onNavigate={(destination,guide)=>{setMobilePage(destination);setEditingId(null);if(destination==="add"){setTab(guide==="adapted"?"adapte":"taxi");setTaxiEntryMode(guide==="photos"?"photos":"manual");}else if(destination==="pay"){setTab("paie");setPayView("statements");}else if(destination==="settings"){setTab("settings");}else if(destination==="history"){setTab("taxi");}window.scrollTo({top:0,behavior:"smooth"});}} />}
        {mobilePage === "renewals" && <TaxiRenewalsPage renewals={renewals} currentDate={renewalToday}
          onSave={record => setRenewals(current => current.some(item=>item.id===record.id) ? current.map(item=>item.id===record.id?record:item) : [...current,record])}
          onDelete={id=>setRenewals(current=>current.filter(item=>item.id!==id))}
          onBack={()=>{setMobilePage("home");window.scrollTo({top:0,behavior:"smooth"});}} />}
        {mobilePage === "inspection" && (
          <VehicleInspectionPage
            inspections={inspections}
            accountName={user.displayName || ""}
            onSave={(record) => {
              setInspections((current) => current.some((item) => item.id === record.id)
                ? current.map((item) => item.id === record.id ? record : item)
                : [record, ...current]);
              flash("Vérification enregistrée, synchronisation en cours.");
            }}
          />
        )}
        {mobilePage === "sev" && <SevPage expenses={expenses} companyFee={settings.companyFee} onFiscalChange={(id, patch) => setCourses(current => current.map(course => course.id === id ? {...course, ...patch} : course))} courses={courses.map((course) => ({ ...course, serviceFee: serviceFee(course, settings), airportFee: course.type === "taxi" && course.taxiCategory === "aeroport" ? settings.airportFee : 0, billedDuration: course.type === "adapte" ? course.billedDuration ?? Math.max(course.duration || 0, settings.adaptedMinimum) : course.billedDuration }))} onChange={setSevStatus} onEdit={(id) => { const course = courses.find((item) => item.id === id); if (course) editCourse(course); }} today={today()} week={currentTuesdayWeek()} />}
        {mobilePage === "home" && (
          <HomeDashboard
            currentDate={today()}
            gpsIndicator={<GpsHomeSummary user={user} today={today()} courses={courses.map(c=>({id:c.id,type:c.type,date:c.date,start:c.start,end:c.end,hob:c.hob,net:c.amount+c.tip-serviceFee(c,settings)-(c.perception||0)}))} net={summarizeHomePeriod(homePeriodRides,expenses,{start:today(),end:today()},today(),settings).net} onOpen={()=>{setMobilePage("gps");window.scrollTo({top:0,behavior:"smooth"});}} />}
            days={homeWeekDays}
            previousDays={previousHomeWeekDays}
            dayRides={selectedDayCourses}
            periodRides={homePeriodRides}
            periodExpenses={expenses}
            periodSettings={settings}
            goalsEnabled={settings.dailyGoalEnabled}
            weekGross={round2(totals.gross)}
            weekFees={homeWeekFees}
            weekNet={homeWeekNet}
            onAdd={() => {setMobilePage("add");setTab("taxi");setEditingId(null);scrollToAddSection();}}
            onExpenses={() => {setMobilePage("expenses");window.scrollTo({top:0,behavior:"smooth"});}}
            onInspection={() => {setMobilePage("inspection");setEditingId(null);window.scrollTo({top:0,behavior:"smooth"});}}
            renewals={renewals}
            renewalDate={renewalToday}
            onRenewals={()=>{setMobilePage("renewals");setEditingId(null);window.scrollTo({top:0,behavior:"smooth"});}}
            onHelp={()=>{setMobilePage("help");setEditingId(null);window.scrollTo({top:0,behavior:"smooth"});}}
            onHistory={() => {setMobilePage("history");setTab("taxi");window.scrollTo({top:0,behavior:"smooth"});}}
            onStatistics={() => {setMobilePage("statistics");window.scrollTo({top:0,behavior:"smooth"});}}
            onSettings={() => {setMobilePage("settings");setTab("settings");window.scrollTo({top:0,behavior:"smooth"});}}
          />
        )}
        {mobilePage === "more" && (
          <section className="home-more" aria-label="Autres fonctions">
            <header><span>MES COURSES TÉO</span><h2>Tous les outils</h2><p>Retrouvez vos rapports et paramètres.</p></header>
            <div className="home-more-grid">
              {([
                {id:"statistics",label:"Statistiques",hint:"Revenus et objectifs",Icon:BarChart3},
                {id:"gps",label:"Heures et kilomètres",hint:"GPS, déplacements et ajustements",Icon:BarChart3},
                {id:"sev",label:"SEV",hint:"Courses et redevances",Icon:ShieldCheck},
                {id:"expenses",label:"Dépenses",hint:"Suivi des coûts",Icon:ReceiptText},
                {id:"inspection",label:"Vérification véhicule",hint:"Inspection sommaire",Icon:ClipboardCheck},
                {id:"renewals",label:"Renouvellements taxi",hint:"Échéances et alertes",Icon:ClipboardCheck},
                {id:"help",label:"Centre d’aide",hint:"Tutoriel et guides illustrés",Icon:ClipboardCheck},
                {id:"settings",label:"Réglages",hint:"Tarifs et compte",Icon:Settings2},
              ] as const).map(item => (
                <button key={item.id} type="button" onClick={() => {
                  setMobilePage(item.id);
                  setEditingId(null);
                  if(item.id === "settings")setTab("settings");
                  window.scrollTo({top:0,behavior:"smooth"});
                }}>
                  <span className="home-more-icon"><item.Icon size={21}/></span>
                  <span><b>{item.label}</b><small>{item.hint}</small></span>
                  <ChevronRight size={18}/>
                </button>
              ))}
            </div>
          </section>
        )}
        <section className="summary">
          <div>
            <span>Revenu net de la semaine</span>
            <strong>
              {money(
                totals.gross -
                  totals.deductions -
                  airportFeeTotal -
                  weeklyCompanyFee -
                  weeklyExpenseTotal,
              )}
            </strong>
            <small>
              Mardi{" "}
              {new Date(week.start + "T12:00").toLocaleDateString("fr-CA", {
                day: "numeric",
                month: "short",
              })}{" "}
              au lundi{" "}
              {new Date(week.end + "T12:00").toLocaleDateString("fr-CA", {
                day: "numeric",
                month: "short",
              })}{" "}
              · {weeklyCourses.length} course
              {weeklyCourses.length !== 1 ? "s" : ""}
            </small>
            {settings.dailyGoalEnabled && (
              <div className="daily-goal">
                <div>
                  <span>
                    Objectif des courses du {GOAL_DAYS[selectedGoalDay].toLowerCase()}
                  </span>
                  <b>
                    {money(dailyGoalEarned)} / {money(dailyGoal)}
                  </b>
                </div>
                <div
                  className="goal-progress"
                  role="progressbar"
                  aria-label="Progression de l’objectif du jour"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(dailyGoalProgress)}
                >
                  <i style={{ width: `${dailyGoalProgress}%` }} />
                </div>
                <small>
                  {dailyGoal > 0 && dailyGoalEarned >= dailyGoal
                    ? "Objectif atteint ✓"
                    : `${money(Math.max(0, dailyGoal - dailyGoalEarned))} restant`}
                </small>
              </div>
            )}
          </div>
          <div className="mini">
            <span>Revenu brut</span>
            <b>{money(totals.gross)}</b>
          </div>
          <div className="mini fee">
            <span>Frais et perceptions</span>
            <b>
              − {money(totals.deductions + airportFeeTotal + weeklyCompanyFee + weeklyExpenseTotal)}
            </b>
            {(weeklyCompanyFee > 0 || weeklyExpenseTotal > 0) && (
              <div className="fee-details">
                {weeklyCompanyFee > 0 && (
                  <small>Dont {money(weeklyCompanyFee)} de frais de compagnie</small>
                )}
                {weeklyExpenseTotal > 0 && (
                  <small>Dont {money(weeklyExpenseTotal)} de dépenses taxi</small>
                )}
              </div>
            )}
          </div>
        </section>
        {mobilePage === "add" && settings.airportEnabled && (
          <details className="airport-invoice-summary">
            <summary>
              <span className="airport-invoice-label">
                <b>Facture aéroport</b>
                <small>Lundi–dimanche · {airportWeek.start} au {airportWeek.end}</small>
                <small>Déjà incluse dans les frais de la semaine</small>
              </span>
              <span className="airport-invoice-total">
                <b>{weeklyAirportCourses.length} course{weeklyAirportCourses.length !== 1 ? "s" : ""}</b>
                <strong>{money(weeklyAirportCourses.length * settings.airportFee)}</strong>
              </span>
              <span className="airport-invoice-chevron" aria-hidden="true">⌄</span>
              {selectedDayAirportBreakdown.carriedCount > 0 && selectedDayAirportBreakdown.mondayDate && (
                <>
                  <span className="airport-invoice-split">
                    <span>Report du lundi {new Date(`${selectedDayAirportBreakdown.mondayDate}T12:00:00Z`).toLocaleDateString("fr-CA", { day: "numeric", month: "short", timeZone: "UTC" })}</span>
                    <b>{selectedDayAirportBreakdown.carriedCount} course{selectedDayAirportBreakdown.carriedCount !== 1 ? "s" : ""} · {money(selectedDayAirportBreakdown.carriedTotal)}</b>
                  </span>
                  <span className="airport-invoice-split">
                    <span>Courses du mardi {new Date(`${selectedDate}T12:00:00Z`).toLocaleDateString("fr-CA", { day: "numeric", month: "short", timeZone: "UTC" })}</span>
                    <b>{selectedDayAirportBreakdown.sameDayCount} course{selectedDayAirportBreakdown.sameDayCount !== 1 ? "s" : ""} · {money(selectedDayAirportBreakdown.sameDayTotal)}</b>
                  </span>
                </>
              )}
              <span className="airport-invoice-daily">
                <span>{selectedDayAirportBreakdown.carriedCount > 0 ? "Total déduit" : "Déduites"} le {new Date(`${selectedDate}T12:00:00`).toLocaleDateString("fr-CA", { day: "numeric", month: "short" })}</span>
                <b>{selectedDayAirportBreakdown.totalCount} course{selectedDayAirportBreakdown.totalCount !== 1 ? "s" : ""} · {money(selectedDayAirportFeeTotal)}</b>
              </span>
              {selectedDayIsMonday && selectedDayAirportCourses.length > 0 && deferredAirportDate && (
                <span className="airport-invoice-deferred">
                  {selectedDayAirportCourses.length} course{selectedDayAirportCourses.length !== 1 ? "s" : ""} de ce lundi :
                  <b> {money(selectedDayAirportRideTotal)} reportés au mardi {new Date(`${deferredAirportDate}T12:00:00`).toLocaleDateString("fr-CA", { day:"numeric", month:"short" })}</b>
                </span>
              )}
            </summary>
            <div className="airport-invoice-detail">
              <p>Facture du lundi <b>{airportWeek.invoice}</b>, pour les courses aéroport de la période affichée. Son montant est déjà comptabilisé dans les frais du bilan hebdomadaire, pas déduit une deuxième fois.</p>
              <p>Redevances déduites du bilan de revenus du mardi au lundi : <b>{money(airportFeeTotal)}</b>.</p>
              <p>Les montants « Déduites le » suivent la date comptable, pas la date des courses. Les courses aéroport du lundi sont reportées au mardi suivant, dans la nouvelle semaine de revenus.</p>
              <p>Redevances déduites du revenu le {formatCourseDate(selectedDate)} : <b>{money(selectedDayAirportFeeTotal)}</b>.</p>
            </div>
          </details>
        )}
        <section className="workspace" id="workspace">
          <div
            className={`tabs ${!settings.adaptedEnabled ? "no-adapted" : ""}`}
          >
            <button
              className={tab === "taxi" ? "active" : ""}
              onClick={() => {
                setEditingId(null);
                setTab("taxi");
              }}
            >
              Course taxi
            </button>
            {settings.adaptedEnabled && (
              <button
                className={tab === "adapte" ? "active" : ""}
                onClick={() => {
                  if (tab !== "adapte" || editingId) {
                    setAdapted({
                      ...defaultAdaptedTimes(),
                      hob: "",
                      perception: "",
                      longMileage: false,
                    });
                  }
                  setEditingId(null);
                  setTab("adapte");
                }}
              >
                Transport adapté
              </button>
            )}
            <button
              className={tab === "paie" ? "active" : ""}
              onClick={() => {
                setEditingId(null);
                setTab("paie");setPayView("statements");
              }}
            >
              Vérifier paie
            </button>
            <button
              className={tab === "settings" ? "active" : ""}
              onClick={() => {
                setEditingId(null);
                setTab("settings");
              }}
            >
              Réglages
            </button>
          </div>
          {tab === "taxi" ? (
            <form onSubmit={addTaxi}
              className={`form-card taxi-entry-form ride-highlight ${
                taxi.category === "aeroport"
                  ? "ride-highlight-airport"
                  : "ride-highlight-centre-ville"
              }`}>
              <div className="form-title">
                <div>
                  <h2>
                    {editingId
                      ? "Modifier la course taxi"
                      : "Ajouter une course"}
                  </h2>
                  <p>{editingId ? "Modifiez les informations puis enregistrez." : "Choisissez comment enregistrer vos courses."}</p>
                </div>
                <span className="type-icon">$</span>
              </div>
              {!editingId && (
                <div className="taxi-entry-modes" role="group" aria-label="Méthode d’ajout de course">
                  <button type="button" className={taxiEntryMode === "manual" ? "active" : ""} aria-pressed={taxiEntryMode === "manual"} onClick={() => setTaxiEntryMode("manual")}>
                    <span aria-hidden="true">✎</span> Saisie manuelle
                  </button>
                  <button type="button" className={taxiEntryMode === "photos" ? "active" : ""} aria-pressed={taxiEntryMode === "photos"} onClick={() => setTaxiEntryMode("photos")}>
                    <span aria-hidden="true">▣</span> Captures Téo
                    {photoCourses.length > 0 && <small className="taxi-mode-count">{photoCourses.length}</small>}
                  </button>
                </div>
              )}
              {!editingId && taxiEntryMode === "photos" && (
                <section className="photo-import taxi-photo-pane" aria-label="Importation des captures Téo">
                  <div className="photo-import-head">
                    <div>
                      <b>Importer des captures Téo</b>
                      <small>Choisissez vos images, vérifiez les courses détectées et enregistrez.</small>
                    </div>
                    <span>▣</span>
                  </div>
                  <label className={`photo-upload ${photoReading ? "disabled" : ""}`}>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={photoReading}
                      onChange={(event) => {
                        readTabletPhotos(event.target.files);
                        event.target.value = "";
                      }}
                    />
                    {photoReading ? `Analyse en cours${photoProgress ? ` · ${photoProgress} %` : ""}` : "▣  Sélectionner des captures"}
                  </label>
                  <details className="photo-import-help">
                    <summary>Types de courses reconnus</summary>
                    <p>Les courses « Carte », « Compte » et les « No show » supérieurs à 0 $ sont regroupés sous Téo / carte, avec les mêmes frais. Les « No show » à 0 $ sont ignorés.</p>
                  </details>
                  {photoMessage && <p className="photo-message" role="status">{photoMessage}</p>}
                  {photoCourses.length > 0 && (
                    <div className="photo-results">
                      <div className="photo-results-heading">
                        <b>{photoCourses.length} course{photoCourses.length !== 1 ? "s" : ""} détectée{photoCourses.length !== 1 ? "s" : ""}</b>
                        <span>À vérifier avant l’enregistrement</span>
                      </div>
                      {photoCourses.map((item) => {
                        const total = parseMoneyInput(item.total);
                        const tip = parseMoneyInput(item.tip);
                        return (
                          <article className={!item.selected ? "unselected" : ""} key={item.id}>
                            <div className="photo-row-title">
                              <label>
                                <input type="checkbox" checked={item.selected} disabled={photoPreviewDuplicateStatus(item, photoCourses, courses) === "exact"} onChange={(event) => setPhotoCourses((current) => current.map((course) => course.id === item.id ? { ...course, selected: event.target.checked } : course))} />
                                {photoPreviewDuplicateStatus(item, photoCourses, courses) === "exact" ? "Cette capture a déjà été importée" : photoPreviewDuplicateStatus(item, photoCourses, courses) === "possible" ? "Course distincte à confirmer" : "Course Carte / Compte"}
                              </label>
                              <button type="button" aria-label="Supprimer cette course" onClick={() => setPhotoCourses((current) => current.filter((course) => course.id !== item.id))}>×</button>
                            </div>
                            {photoPreviewDuplicateStatus(item, photoCourses, courses) === "possible" && <p>Une course du même montant existe ce jour-là dans l’historique ou une autre capture. Cochez si cette course est différente : elle sera conservée séparément.</p>}
                            <details className="photo-details">
                              <summary><span>{item.date.split("-").reverse().join("/")} · <b>{money(total)}</b><small>{item.category === "aeroport" ? "Aéroport" : "Centre-ville"} · {item.tip === "" ? "Pourboire inconnu" : `Pourboire ${money(tip)}`}</small></span><span className="photo-edit-label">Modifier</span></summary>
                            <div className="photo-fields">
                              <label>Date<input type="date" value={item.date} onChange={(event) => setPhotoCourses((current) => current.map((course) => course.id === item.id ? { ...course, date: event.target.value } : course))} /></label>
                              <label>Total tablette, pourboire inclus<input inputMode="decimal" value={item.total} onChange={(event) => setPhotoCourses((current) => current.map((course) => course.id === item.id ? { ...course, total: autoCommaMoneyInput(event.target.value) } : course))} /></label>
                              <label>Pourboire inclus (facultatif)<input inputMode="decimal" placeholder="Inconnu" value={item.tip} onChange={(event) => setPhotoCourses((current) => current.map((course) => course.id === item.id ? { ...course, tip: autoCommaMoneyInput(event.target.value) } : course))} /></label>
                              {settings.airportEnabled && <label>Type<select value={item.category} onChange={(event) => setPhotoCourses((current) => current.map((course) => course.id === item.id ? { ...course, category: event.target.value as PhotoCourse["category"] } : course))}><option value="centre-ville">Centre-ville</option><option value="aeroport">Aéroport</option></select></label>}
                            </div>
                            <small className="photo-calculation">{item.tip === "" ? <>Total conservé : <b>{money(total)}</b> · Pourboire à récupérer depuis la fiche Téo. Saisissez 0 uniquement si vous savez qu’il n’y en a pas.</> : <>Montant avant pourboire : <b>{money(Math.max(0, total - tip))}</b> · Pourboire : <b>{money(tip)}</b></>}</small>
                            </details>
                          </article>
                        );
                      })}
                      <div className="photo-save-bar" role="region" aria-label="Enregistrer les courses importées">
                        <span><b>{photoCourses.filter((item) => item.selected).length} / {photoCourses.length}</b><small>courses sélectionnées</small></span>
                        <button type="button" className="primary photo-save" disabled={photoReading || !photoCourses.some((item) => item.selected)} onClick={savePhotoCourses}>Enregistrer</button>
                      </div>
                    </div>
                  )}
                </section>
              )}
              {(editingId || taxiEntryMode === "manual") && (
                <div className="taxi-manual-entry">
                  <div className="taxi-manual-head">
                    <b>Informations de la course</b>
                    <small>Le total inclut déjà le pourboire</small>
                  </div>
                  <TaxiVoiceEntry key={editingId || "new"} onAmounts={(values) => setTaxi(current => ({ ...current, ...values }))} />
                  <div className="taxi-basics">
              <label className="course-date-field">
                Date
                <span className="course-date-control">
                  <span className="course-date-value" aria-hidden="true">{formatCourseDate(taxi.date)}</span>
                  <span className="course-date-icon" aria-hidden="true">▦</span>
                  <input
                    type="date"
                    aria-label="Date de la course taxi"
                    value={taxi.date}
                    onChange={(e) => setTaxi({ ...taxi, date: e.target.value })}
                    required
                  />
                </span>
              </label>
              {settings.airportEnabled && (
                <label className="ride-type-field">
                  Type de course
                  <select
                    value={taxi.category}
                    onChange={(e) =>
                      setTaxi({
                        ...taxi,
                        category: e.target.value as typeof taxi.category,
                      })
                    }
                  >
                    <option value="centre-ville">Centre-ville</option>
                    <option value="aeroport">Aéroport</option>
                  </select>
                </label>
              )}
                  </div>
              <div className="two taxi-amounts">
                <label>
                  Total avec pourboire
                  <div className="money-input">
                    <span>$</span>
                    <input
                      inputMode="decimal"
                      placeholder="0,00"
                      value={taxi.amount}
                      required
                      onChange={(e) =>
                        setTaxi({
                          ...taxi,
                          amount: autoCommaMoneyInput(e.target.value),
                        })
                      }
                    />
                  </div>
                </label>
                <label>
                  Pourboire inclus
                  {courses.find(course => course.id === editingId)?.tipPending && <small>Inconnu : laissez vide pour le récupérer sur la fiche Téo.</small>}
                  <div className="money-input">
                    <span>$</span>
                    <input
                      inputMode="decimal"
                      placeholder="0,00"
                      value={taxi.tip}
                      required={!courses.find(course => course.id === editingId)?.tipPending}
                      onChange={(e) =>
                        setTaxi({
                          ...taxi,
                          tip: autoCommaMoneyInput(e.target.value),
                        })
                      }
                    />
                  </div>
                </label>
              </div>
              <div
                className={`taxi-breakdown ${
                  parseMoneyInput(taxi.tip) > parseMoneyInput(taxi.amount)
                    ? "invalid"
                    : ""
                }`}
              >
                <div>
                  <span>Montant avant pourboire</span>
                  <b>
                    {taxi.tip === "" && courses.find(course => course.id === editingId)?.tipPending ? "À confirmer" : money(
                      Math.max(
                        0,
                        parseMoneyInput(taxi.amount) -
                          parseMoneyInput(taxi.tip),
                      ),
                    )}
                  </b>
                </div>
                <div>
                  <span>Pourboire</span>
                  <b>{taxi.tip === "" && courses.find(course => course.id === editingId)?.tipPending ? "À récupérer" : money(parseMoneyInput(taxi.tip))}</b>
                </div>
              </div>
              <label>
                Mode de paiement
                <select
                  value={taxi.payment}
                  onChange={(e) =>
                    setTaxi({ ...taxi, payment: e.target.value })
                  }
                >
                  <option>Téo / carte</option>
                  <option>Espèces</option>
                  <option>Coupon</option>
                  <option>Machine crédit</option>
                  {taxiCustomPaymentMethods.map(name => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </label>
              {!isStandardPaymentMethod(taxi.payment) && (
                <small className="custom-payment-fee-preview">
                  Frais « {taxi.payment} » : {getCustomPaymentRate(taxi.payment, settings.customPaymentFees).toLocaleString("fr-CA")} % du brut de la course (pourboire compris).
                </small>
              )}
              {taxi.payment === "Coupon" && (
                <section className="coupon-fields">
                  <div className="two coupon-identifiers">
                    <label>
                      Numéro du coupon
                      <input
                        type="text"
                        autoCapitalize="characters"
                        autoComplete="off"
                        maxLength={40}
                        placeholder="Ex. CP-001245"
                        value={taxi.couponNumber}
                        onChange={(e) =>
                          setTaxi({
                            ...taxi,
                            couponNumber: e.target.value.toUpperCase(),
                          })}
                        required
                      />
                    </label>
                    <label>
                      Numéro de compte
                      <input
                        type="text"
                        autoCapitalize="characters"
                        autoComplete="off"
                        maxLength={40}
                        placeholder="Ex. CH-407"
                        value={taxi.couponAccount}
                        onChange={(e) =>
                          setTaxi({
                            ...taxi,
                            couponAccount: e.target.value.toUpperCase(),
                          })}
                        required
                      />
                    </label>
                  </div>
                  <label className="coupon-status-field">
                    Statut du coupon
                    <select
                      value={taxi.couponStatus}
                      onChange={(e) =>
                        setTaxi({
                          ...taxi,
                          couponStatus: e.target.value as CouponStatus,
                        })
                      }
                    >
                      <option value="pending">Non déposé</option>
                      <option value="deposited">Déposé dans l’app Téo</option>
                      <option value="fuel">Utilisé pour l’essence</option>
                    </select>
                  </label>
                  <small>
                    Ces numéros servent à retrouver le coupon déposé dans la
                    fiche de paie. Frais appliqués : le même taux que Téo, soit{" "}
                    {settings.cardFee.toLocaleString("fr-CA", {
                      maximumFractionDigits: 3,
                    })}
                    &nbsp;%.
                  </small>
                </section>
              )}
              {taxi.category === "aeroport" && (
                <p className="airport-fee-note">
                  Redevance aéroport : <b>{money(settings.airportFee)}</b>,
                  comptabilisée dans le bilan hebdomadaire.
                  {airportLevyAccountingDate(taxi.date) !== taxi.date &&
                    " Le lundi, elle est reportée au mardi suivant."}
                </p>
              )}
              {isCardPayment(taxi.payment) && <label className="sev-check"><input type="checkbox" checked={taxiSev} onChange={(event) => setTaxiSev(event.target.checked)} />Déjà ajouté au SEV</label>}
              <button className="primary taxi-submit">
                {editingId
                  ? "Enregistrer les modifications"
                  : "Enregistrer la course"}
              </button>
              {editingId && (
                <button
                  type="button"
                  className="cancel-edit"
                  onClick={cancelEdit}
                >
                  Annuler
                </button>
              )}
                </div>
              )}
            </form>
          ) : tab === "adapte" ? (
            <form onSubmit={addAdapted} className="form-card ride-highlight ride-highlight-adapte">
              <div className="form-title">
                <div>
                  <h2>
                    {editingId
                      ? "Modifier la tournée"
                      : "Nouveau transport adapté"}
                  </h2>
                  <p>
                    {money(settings.adaptedRate)}/h · minimum payé de{" "}
                    {settings.adaptedMinimum} heures.
                  </p>
                </div>
                <span className="type-icon">⏱</span>
              </div>
              <label>
                Numéro de course HOB
                <input
                  className="hob-input"
                  value={adapted.hob}
                  maxLength={7}
                  placeholder="HOB1045"
                  autoCapitalize="characters"
                  onChange={(e) =>
                    setAdapted({
                      ...adapted,
                      hob: e.target.value.toUpperCase().replace(/\s/g, ""),
                    })
                  }
                  required
                />
              </label>
              <label className="course-date-field">
                Date
                <span className="course-date-control">
                  <span className="course-date-value" aria-hidden="true">{formatCourseDate(adapted.date)}</span>
                  <span className="course-date-icon" aria-hidden="true">▦</span>
                  <input
                    type="date"
                    aria-label="Date de la tournée adaptée"
                    value={adapted.date}
                    onChange={(e) =>
                      setAdapted({ ...adapted, date: e.target.value })
                    }
                    required
                  />
                </span>
              </label>
              <div className="two">
                <label>
                  Heure de début
                  <input
                    type="time"
                    value={adapted.start}
                    onChange={(e) => {
                      const start = e.target.value;
                      setAdapted((current) => ({
                        ...current,
                        start,
                        end: addHoursToTime(start, 2),
                      }));
                    }}
                    required
                  />
                </label>
                <label>
                  Heure de fin
                  <input
                    type="time"
                    value={adapted.end}
                    onChange={(e) =>
                      setAdapted({ ...adapted, end: e.target.value })
                    }
                    required
                  />
                </label>
              </div>
              <div className="rate-box">
                <div>
                  <span>Tarif brut</span>
                  <b>{money(settings.adaptedRate)} / h</b>
                </div>
                <div>
                  <span>Paiement minimum</span>
                  <b>{money(settings.adaptedRate * settings.adaptedMinimum)}</b>
                </div>
              </div>
              <label>
                Perception STM
                <div className="money-input">
                  <span>$</span>
                  <input
                    inputMode="decimal"
                    placeholder="0,00"
                    value={adapted.perception}
                    onChange={(e) =>
                      setAdapted({
                        ...adapted,
                        perception: autoCommaMoneyInput(e.target.value),
                      })
                    }
                  />
                </div>
              </label>
              <label className="sev-check"><input type="checkbox" checked={adapted.longMileage} onChange={event => setAdapted(current => ({ ...current, longMileage: event.target.checked }))} />Tournée avec beaucoup de kilomètres</label>
              {adapted.longMileage && <small className="payroll-overview-note">À surveiller dans la paie : le supplément kilométrique éventuel sera comparé au tarif normal. Aucun supplément estimé ajouté au revenu.</small>}
              <button className="primary">
                {editingId
                  ? "Enregistrer les modifications"
                  : "Calculer et ajouter"}
              </button>
              <label className="sev-check"><input type="checkbox" checked={adaptedSev} onChange={(event) => setAdaptedSev(event.target.checked)} />Tournée déjà ajoutée au SEV</label>
              {editingId && (
                <button
                  type="button"
                  className="cancel-edit"
                  onClick={cancelEdit}
                >
                  Annuler
                </button>
              )}
            </form>
          ) : tab === "paie" ? (
            <div className="form-card reconcile">
              <div className="form-title pay-page-head">
                <div>
                  <h2>{payView === "courses" ? "Suivi des courses" : "Vérifier paie"}</h2>
                  <p>{payView === "courses" ? "Vos courses vérifiées et celles en attente." : "Comparez chaque fiche Téo avec vos courses."}</p>
                </div>
                <span className="type-icon">📄</span>
              </div>
              <div hidden={payView !== "courses"}>
                  <button type="button" className="pay-subpage-back" onClick={() => { setPayView("statements"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>← Retour à Vérifier paie</button>
                  <PayrollOverview courses={courses.filter(isPayrollCourse).map(course => ({ ...course, serviceFee: serviceFee(course, settings), airportFee: course.type === "taxi" && course.taxiCategory === "aeroport" ? settings.airportFee : 0 }))} statements={payStatements} today={today()}
                    onOpenStatement={(id) => {
                      const statement = payStatements.find(item => item.id === id);
                      if (!statement) return;
                      setBillSearch(id); setBillStatus("all"); setBillPeriod("all"); setBillActivity("all");
                      setSelectedStatementId(id); setPayRows(statement.rows); setPayFile(statement.fileName);
                      setPayView("statements");
                      window.setTimeout(() => document.getElementById("pay-statement-analysis")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
                    }}
                    onBankReceipt={(id, receipt) => {
                      if (receipt && !validBankReceipt(receipt, today())) return;
                      setPayStatements(current => current.map(item => item.id === id ? { ...item, bankReceipt: receipt } : item));
                      flash(receipt ? "Réception bancaire enregistrée." : "Confirmation bancaire annulée.");
                    }}
                    onEdit={(id) => { const course = courses.find(item => item.id === id); if (course) editCourse(course); }} />
              </div>
              <div hidden={payView !== "statements"}>
                  <button type="button" className="pay-subpage-link" onClick={() => { setPayView("courses"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                    <span><b>Suivi des courses</b><small>Non vérifiées, vérifiées et montants totaux</small></span>
                    <span aria-hidden="true">→</span>
                  </button>
              <details className="pay-detail-group">
                <summary><span>Suivi des suppléments kilométriques</span><small>{mileageChecks.length} tournée(s) signalée(s)</small></summary>
                <p className="payroll-overview-note">Comparaison par date et HOB avec le tarif normal enregistré. Un écart positif doit être confirmé comme supplément kilométrique par Téo ; une indemnité séparée peut ne pas apparaître dans le montant de la tournée.</p>
                {mileageChecks.length === 0 ? <p>Aucune tournée signalée.</p> : <div className="pay-course-list">
                  {mileageChecks.map(item => <article className="pay-course-card" key={item.course.id}>
                    <header className="pay-course-head"><div><b>{item.course.hob}</b><small>{formatCourseDate(item.course.date)}</small></div></header>
                    <p className={item.difference !== null && item.difference > 0 ? "statement-clear" : "statement-warning"}>{item.label}</p>
                    <div className="pay-course-amounts">
                      <div><span>Tarif normal enregistré</span><b>{money(item.base)}</b></div>
                      <div><span>Montant fiche Téo</span><b>{item.paid === null ? "—" : money(item.paid)}</b></div>
                      <div><span>Écart brut</span><b>{item.difference === null ? "—" : money(item.difference)}</b></div>
                    </div>
                    {item.statementId && <button type="button" onClick={() => {
                      const statement = payStatements.find(value => value.id === item.statementId);
                      if (!statement) return;
                      setBillSearch(statement.id); setBillStatus("all"); setBillPeriod("all"); setBillActivity("all");
                      setSelectedStatementId(statement.id); setPayRows(statement.rows); setPayFile(statement.fileName);
                      window.setTimeout(() => document.getElementById("pay-statement-analysis")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
                    }}>Voir la fiche {item.statementId}</button>}
                  </article>)}
                </div>}
              </details>
              <section className="pay-import-section">
                {assistantPayrollNotice && <p role="status">{assistantPayrollNotice}</p>}
                <SharedPayroll key={user.uid} email={user.email || "Compte chauffeur"} disabled={!loaded || payLoading} onImport={importPayPdf} onImportBatch={importPayPdfFiles} />
                <div className="pay-section-title">
                  <span>1</span>
                  <div>
                    <h3>Importer une fiche</h3>
                    <p>
                      Seules les dates de courses inscrites dans le PDF sont
                      vérifiées.
                    </p>
                  </div>
                </div>
                <label className="upload">
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    id="pay-pdf-input"
                    multiple
                    disabled={payLoading || !loaded}
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      e.target.value = "";
                      void importPayPdfFiles(files);
                    }}
                  />
                  <span>
                    {payLoading
                      ? (payProgress || "Lecture en cours…")
                      : "Choisir plusieurs fiches PDF Téo"}
                  </span>
                  <small>
                    {payFile ||
                      "Jusqu’à 20 PDF par sélection, 20 Mo chacun, 50 Mo au total"}
                  </small>
                </label>
                {payLoading && payProgress && <p className="pay-batch-progress" role="status">{payProgress}</p>}
                {payError && <p className="error-box">{payError}</p>}
              </section>
              {payStatements.length > 0 && (
                <section className="saved-statements">
                  <div className="pay-section-title statement-list-title">
                    <span>2</span>
                    <div>
                      <h3>Fiches enregistrées</h3>
                      <p>Choisissez une fiche pour voir son analyse.</p>
                    </div>
                    <strong>{payStatements.length}</strong>
                  </div>
                  <div className="bill-filters">
                    <label>
                      <span>Rechercher une fiche</span>
                      <input
                        type="search"
                        value={billSearch}
                        onChange={(event) => {
                          setBillSearch(event.target.value);
                          closeSelectedPayStatement();
                        }}
                        placeholder="No BILL ou date"
                      />
                    </label>
                    <label>
                      <span>Activité des fiches</span>
                      <select aria-label="Filtrer les fiches par activité" value={billActivity}
                        onChange={event => {setBillActivity(event.target.value as CourseActivity);closeSelectedPayStatement();}}>
                        <option value="all">Toutes les activités</option>
                        <option value="both">Téo + adapté</option>
                        <option value="taxi">Téo / taxi</option>
                        <option value="adapte">Transport adapté</option>
                      </select>
                    </label>
                    <label>
                      <span>État</span>
                      <select
                        value={billStatus}
                        onChange={(event) => {
                          setBillStatus(
                            event.target.value as "all" | "issues" | "clear",
                          );
                          closeSelectedPayStatement();
                        }}
                      >
                        <option value="all">Toutes</option>
                        <option value="issues">À vérifier</option>
                        <option value="clear">Sans anomalie</option>
                      </select>
                    </label>
                    <label>
                      <span>Période des courses</span>
                      <select
                        value={billPeriod}
                        onChange={(event) => {
                          const next = event.target.value as typeof billPeriod;
                          setBillPeriod(next);
                          closeSelectedPayStatement();
                          if (next === "custom") setDateRangeTarget("bill");
                        }}
                      >
                        <option value="all">Toutes les dates</option>
                        <option value="last-week">Semaine précédente</option>
                        <option value="month">Mois en cours</option>
                        <option value="custom">Période personnalisée</option>
                      </select>
                    </label>
                  </div>
                  {billPeriod === "custom" && (
                    <div className="custom-period bill-custom-period">
                      <DateRangeField start={billCustomStart} end={billCustomEnd}
                        onClick={() => setDateRangeTarget("bill")} />
                    </div>
                  )}
                  <p className="bill-filter-count">
                    {filteredPayStatements.length} fiche
                    {filteredPayStatements.length !== 1 ? "s" : ""} affichée
                    {filteredPayStatements.length !== 1 ? "s" : ""} sur {" "}
                    {payStatements.length}
                  </p>
                  {filteredPayStatements.length === 0 && (
                    <p className="bill-filter-empty">
                      Aucune fiche ne correspond à ce filtre.
                    </p>
                  )}
                  {filteredPayStatements.map((statement) => (
                    <div
                      className={`saved-statement ${
                        statement.id === selectedStatementId ? "open" : ""
                      }`}
                      key={statement.id}
                    >
                      <button
                        type="button"
                        className={
                          statement.id === selectedStatementId ? "active" : ""
                        }
                        onClick={() => togglePayStatement(statement)}
                        aria-expanded={statement.id === selectedStatementId}
                        aria-controls={statement.id === selectedStatementId ? "pay-statement-analysis" : undefined}
                      >
                        <span>
                          <b>{statement.id}</b>
                          <small>
                            Courses :{" "}
                            {getPayrollCourseDates(statement.rows).join(" · ")} ·{" "}
                            {statement.rows.length} lignes
                          </small>
                          {Boolean(statementWarnings[statement.id]) && (
                            <em className="statement-warning">
                              ⚠ {statementWarnings[statement.id]} course
                              {statementWarnings[statement.id] > 1 ? "s" : ""} à
                              vérifier
                            </em>
                          )}
                          {statementTotalAudits.get(statement.id)?.status !== "ok" && (
                            <em className="statement-warning">⚠ {statementTotalAudits.get(statement.id)?.status === "difference" ? "Écart dans le total de la paie" : "Total de la paie non vérifiable"}</em>
                          )}
                          {!statementWarnings[statement.id] && statementTotalAudits.get(statement.id)?.status === "ok" && (
                            <em className="statement-clear">
                              ✓ Sans anomalie
                            </em>
                          )}
                        </span>
                        <span className="statement-total">
                          <strong>{money(statement.total)}</strong>
                          <small>
                            {statement.id === selectedStatementId
                              ? "Fermer ▲"
                              : "Analyser ›"}
                          </small>
                        </span>
                      </button>
              {statement.id === selectedStatementId && selectedPayStatement && (
                <section
                  className="pay-analysis"
                  id="pay-statement-analysis"
                >
                  <div className="pay-section-title analysis-title">
                    <span>3</span>
                    <div>
                      <h3>Analyse de {selectedPayStatement.id}</h3>
                      <button type="button" className="pay-subpage-back" onClick={() => { setPayView("courses"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Retour au suivi des courses</button>
                      <p>
                        Courses du {" "}
                        {getPayrollCourseDates(selectedPayStatement.rows).join(
                          " · ",
                        ) || "—"}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="pay-analysis-close"
                      onClick={closeSelectedPayStatement}
                      aria-label="Fermer l’analyse de la fiche"
                    >
                      ×
                    </button>
                  </div>

                  <div className="pay-check-summary">
                    <div className="matching">
                      <span>Correspondent</span>
                      <b>{comparisonMatches.length}</b>
                    </div>
                    <div className={comparisonIssues.length ? "warning" : "matching"}>
                      <span>À vérifier</span>
                      <b>{comparisonIssues.length}</b>
                    </div>
                    <div>
                      <span>Lignes du PDF</span>
                      <b>{selectedPayStatement.rows.length}</b>
                    </div>
                    <div className="total">
                      <span>Total de la fiche</span>
                      <b>{money(selectedPayStatement.total)}</b>
                    </div>
                  </div>

                  {selectedTotalAudit && (
                    <section className="pay-issues-section" aria-label="Vérification du total de la paie">
                      <div className="pay-group-head">
                        <div><h4>Vérification du total de la paie</h4><p>Recalcul indépendant du PDF, au cent près.</p></div>
                      </div>
                      <p role="status" className={selectedTotalAudit.status === "ok" ? "statement-clear" : "statement-warning"}>
                        {selectedTotalAudit.status === "ok" ? "✓ Total exact" : selectedTotalAudit.status === "difference" ? "⚠ Écart dans la paie" : "⚠ Vérification incomplète"}
                      </p>
                      <div className="statement-grid pay-statement-grid">
                        <div><span>Total indiqué sur le PDF</span><b>{selectedTotalAudit.declared === null ? "Non lu" : money(selectedTotalAudit.declared / 100)}</b></div>
                        <div><span>Total recalculé des lignes (courses, pourboires, retenues et taxes incluses)</span><b>{selectedTotalAudit.lineTotal === null ? "Non vérifiable" : money(selectedTotalAudit.lineTotal / 100)}</b><small>{selectedTotalAudit.recognized}/{selectedTotalAudit.count} lignes lues</small></div>
                        <div><span>Écart du total des lignes (calculé − PDF)</span><b>{selectedTotalAudit.declared === null || selectedTotalAudit.lineTotal === null ? "—" : money((selectedTotalAudit.lineTotal - selectedTotalAudit.declared) / 100)}</b></div>
                        <div><span>Sous-total + TPS/TVQ du PDF</span><b>{selectedTotalAudit.taxTotal === null ? "Non vérifiable" : money(selectedTotalAudit.taxTotal / 100)}</b><small>{selectedTotalAudit.taxTotal !== null && selectedTotalAudit.declared !== null ? "Écart : " + money((selectedTotalAudit.taxTotal - selectedTotalAudit.declared) / 100) : ""}</small></div>
                        <div><span>Versements indiqués + montant dû</span><b>{selectedTotalAudit.paymentTotal === null ? "Non vérifiable" : money(selectedTotalAudit.paymentTotal / 100)}</b><small>{selectedTotalAudit.paymentTotal !== null && selectedTotalAudit.declared !== null ? "Écart : " + money((selectedTotalAudit.paymentTotal - selectedTotalAudit.declared) / 100) : ""}</small></div>
                      </div>
                      <p className="payroll-overview-note">Les retenues et taxes sont celles imprimées sur la fiche. Ce contrôle arithmétique ne valide ni leurs taux contractuels ni la réception bancaire.</p>
                    </section>
                  )}

                  <details className="pay-detail-group">
                    <summary>
                      <span>Détails du paiement</span>
                      <small>Voir les montants et les dates</small>
                    </summary>
                    <div className="statement-grid pay-statement-grid">
                      <div>
                        <span>Date de la facture</span>
                        <b>{selectedPayStatement.invoiceDate || "—"}</b>
                      </div>
                      <div>
                        <span>Dates des courses vérifiées</span>
                        <b>
                          {getPayrollCourseDates(
                            selectedPayStatement.rows,
                          ).join(" · ") || "—"}
                        </b>
                      </div>
                      <div>
                        <span>Sous-total</span>
                        <b>{money(selectedPayStatement.subtotal)}</b>
                      </div>
                      <div>
                        <span>Date du paiement</span>
                        <b>{selectedPayStatement.paidDate || "—"}</b>
                      </div>
                      <div>
                        <span>Montant payé</span>
                        <b>{money(selectedPayStatement.paidAmount)}</b>
                      </div>
                      {Boolean(selectedPayStatement.payments?.length) && (
                        <div>
                          <span>Versements indiqués dans le PDF</span>
                          <b>{selectedPayStatement.payments!.map(payment => `${payment.date} : ${money(payment.amount)}`).join(" · ")}</b>
                        </div>
                      )}
                      <div>
                        <span>Montant dû</span>
                        <b>{money(selectedPayStatement.amountDue)}</b>
                      </div>
                    </div>
                  </details>

                  <section className="pay-issues-section">
                    <div className="pay-group-head">
                      <div>
                        <h4>Courses à vérifier</h4>
                        <p>Les différences à corriger sont affichées en premier.</p>
                      </div>
                      <span>{comparisonIssues.length}</span>
                    </div>
                    {comparisonIssues.length === 0 ? (
                      <div className="pay-all-clear">
                        <span>✓</span>
                        <div>
                          <b>Toutes les courses correspondent</b>
                          <small>
                            Aucune différence détectée entre les courses comparées. Le total de la paie est vérifié séparément.
                          </small>
                        </div>
                      </div>
                    ) : (
                      <div className="pay-course-list">
                        {comparisonIssues.map((row, index) =>
                          renderPayComparison(row, index, "issue"),
                        )}
                      </div>
                    )}
                  </section>

                  {comparisonMatches.length > 0 && (
                    <details className="pay-detail-group pay-matches-group">
                      <summary>
                        <span>Courses qui correspondent</span>
                        <small>
                          {comparisonMatches.length} course
                          {comparisonMatches.length !== 1 ? "s" : ""}
                        </small>
                      </summary>
                      <div className="pay-course-list">
                        {comparisonMatches.map((row, index) =>
                          renderPayComparison(row, index, "match"),
                        )}
                      </div>
                    </details>
                  )}

                  <details className="pay-detail-group pay-pdf-group">
                    <summary>
                      <span>Toutes les lignes du PDF</span>
                      <small>{selectedPayStatement.rows.length} lignes</small>
                    </summary>
                    <div className="statement-lines">
                      {selectedPayStatement.rows.map((row, index) => (
                        <div key={`${row.key}-${row.date}-${index}`}>
                          <b>{payRowTitle(row)}</b>
                          <span>{row.date}</span>
                          <span>
                            {isCouponPayRow(row)
                              ? `Compte ${row.couponAccount || "non lu"}`
                              : `Course ${money(row.amount)}`}
                          </span>
                          <span>
                            {isCouponPayRow(row)
                              ? "Coupon déposé"
                              : `Pourboire ${money(row.tip)}`}
                          </span>
                          <strong>{money(row.amount + row.tip)}</strong>
                        </div>
                      ))}
                    </div>
                  </details>
                </section>
              )}
                    </div>
                  ))}
                </section>
              )}
              {false && payRows.length > 0 && (
                <>
                  <div className="comparison-title">
                    <span>Comparaison de la fiche</span>
                    <b>{selectedStatementId}</b>
                  </div>
                  <div className="check-summary">
                    <div>
                      <b>
                        {comparisons.filter((x) => x.status === "ok").length}
                      </b>
                      <span>Correspondent</span>
                    </div>
                    <div>
                      <b>
                        {comparisons.filter((x) => x.status !== "ok").length}
                      </b>
                      <span>À vérifier</span>
                    </div>
                  </div>
                  {comparisons.some((x) => x.status === "missing-app") && (
                    <div className="unregistered">
                      <div className="unregistered-head">
                        <h3>Courses non enregistrées</h3>
                        <span>
                          {
                            comparisons.filter(
                              (x) => x.status === "missing-app",
                            ).length
                          }
                        </span>
                      </div>
                      {comparisons
                        .filter((x) => x.status === "missing-app")
                        .map((row) => (
                          <div
                            className="unregistered-row"
                            key={`${row.key}-${row.date}`}
                          >
                            <div>
                              <b>
                                {row.type === "taxi"
                                  ? `Course Téo ${row.key}`
                                  : row.key}
                              </b>
                              <small>
                                {new Date(
                                  row.date + "T12:00",
                                ).toLocaleDateString("fr-CA")}{" "}
                                · Course {money(row.amount)}
                                {row.tip
                                  ? ` · Pourboire ${money(row.tip)}`
                                  : ""}
                              </small>
                            </div>
                            <button onClick={() => savePayRow(row)}>
                              Enregistrer
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                  {comparisons.some((x) => x.status === "missing-pay") && (
                    <div className="missing-pay-box">
                      <div className="unregistered-head">
                        <h3>Courses absentes de la fiche de paie</h3>
                        <span>
                          {
                            comparisons.filter(
                              (x) => x.status === "missing-pay",
                            ).length
                          }
                        </span>
                      </div>
                      <p>
                        Ces courses sont enregistrées dans l’application, mais
                        Téo ne les a pas inscrites sur cette fiche.
                      </p>
                      {comparisons
                        .filter((x) => x.status === "missing-pay")
                        .map((row, index) => (
                          <div
                            className="missing-pay-item"
                            key={`${row.courseId}-${index}`}
                          >
                            <div>
                              <b>
                                {row.type === "adapte"
                                  ? row.key
                                  : row.key === "Course carte"
                                    ? "Course Téo / carte"
                                    : `Course Téo ${row.key}`}
                              </b>
                              <small>
                                {new Date(
                                  row.date + "T12:00",
                                ).toLocaleDateString("fr-CA")}
                                {row.type === "taxi" && (
                                  <> · Pourboire {money(row.appTip || 0)}</>
                                )}
                              </small>
                            </div>
                            <div className="missing-pay-actions">
                              <strong>
                                {money(
                                  (row.appAmount || 0) + (row.appTip || 0),
                                )}
                              </strong>
                              {row.courseId && (
                                <>
                                  <select
                                    aria-label="Changer le mode de paiement"
                                    defaultValue=""
                                    onChange={(event) => {
                                      if (event.target.value)
                                        changeCoursePayment(
                                          row.courseId!,
                                          event.target.value,
                                        );
                                    }}
                                  >
                                    <option value="" disabled>
                                      Changer paiement
                                    </option>
                                    <option value="Téo / carte">
                                      Téo / carte
                                    </option>
                                    <option value="Espèces">Espèces</option>
                                    <option value="Machine crédit">
                                      Machine crédit
                                    </option>
                                  </select>
                                  <button
                                    type="button"
                                    className="check-delete"
                                    onClick={() =>
                                      deleteCheckedCourse(row.courseId!)
                                    }
                                  >
                                    Supprimer
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                  <div className="compare-list">
                    {comparisons.map((r, i) => (
                      <div
                        className={`compare-row ${r.status}`}
                        key={`${r.key}-${r.date}-${i}`}
                      >
                        <span className="status-dot">
                          {r.status === "ok" ? "✓" : "!"}
                        </span>
                        <div>
                          <b>
                            {r.type === "adapte"
                              ? r.key
                              : `Course Téo ${r.key}`}
                          </b>
                          <small>
                            {new Date(r.date + "T12:00").toLocaleDateString(
                              "fr-CA",
                            )}{" "}
                            ·{" "}
                            {r.status === "ok"
                              ? "Correspond"
                              : r.status === "different"
                                ? r.type === "adapte"
                                  ? "Date et HOB trouvés · montant différent"
                                  : "Montant ou pourboire différent"
                                : r.status === "missing-app"
                                  ? "Absente de l’application"
                                  : "Absente de la fiche"}
                          </small>
                          {r.status === "different" && r.courseId && (
                            <div className="check-actions">
                              <button
                                type="button"
                                className="correct-teo"
                                onClick={() => correctFromTeo(r)}
                              >
                                Corriger selon Téo
                              </button>
                              <select
                                aria-label="Changer le mode de paiement"
                                defaultValue=""
                                onChange={(event) => {
                                  if (event.target.value)
                                    changeCoursePayment(
                                      r.courseId!,
                                      event.target.value,
                                    );
                                }}
                              >
                                <option value="" disabled>
                                  Changer paiement
                                </option>
                                <option value="Téo / carte">Téo / carte</option>
                                <option value="Espèces">Espèces</option>
                                <option value="Machine crédit">
                                  Machine crédit
                                </option>
                              </select>
                              <button
                                type="button"
                                className="check-delete"
                                onClick={() => deleteCheckedCourse(r.courseId!)}
                              >
                                Supprimer
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="compare-money">
                          <b>
                            {r.appAmount !== null
                              ? money(r.appAmount + (r.appTip || 0))
                              : "—"}
                          </b>
                          <small>
                            App · Paie {money(r.amount + r.tip)}
                            {r.type === "taxi" && (
                              <> · Pourboire {money(r.tip)}</>
                            )}
                          </small>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
              </div>
            </div>
          ) : (
            <div className="form-card settings-card">
              <div className="form-title settings-page-head">
                <div>
                  <h2>Paramètres</h2>
                  <p>Vos préférences, à votre rythme. Ouvrez une rubrique pour la modifier.</p>
                </div>
                <span className="type-icon">⚙</span>
              </div>
              <div className={`settings-saved ${syncState}`}>
                <span>{syncState === "error" ? "!" : "✓"}</span>
                <div className="settings-save-copy">
                  <b>
                    {syncState === "saving"
                      ? "Enregistrement en cours…"
                      : syncState === "error"
                        ? "Erreur d’enregistrement"
                        : "Réglages enregistrés"}
                  </b>
                  <small>
                    {syncState === "error"
                      ? "Vérifiez votre connexion puis réessayez."
                      : "Les changements sont sauvegardés automatiquement."}
                  </small>
                </div>
              </div>
              <details className="settings-section settings-account-section settings-disclosure"><summary><span><b>Mon compte</b><small>Vos données sont enregistrées dans ce compte.</small></span><span className="settings-chevron" aria-hidden="true">⌄</span></summary><div className="settings-panel-body">
                
                <div className="account-settings">
                  <span className="settings-avatar">
                    {(user.displayName || user.email || "C")
                      .charAt(0)
                      .toUpperCase()}
                  </span>
                  <div>
                    <b>{user.displayName || "Compte chauffeur"}</b>
                    <small>{user.email}</small>
                  </div>
                  <button type="button" onClick={() => signOut(auth)}>
                    Se déconnecter
                  </button>
                </div>
              </div></details>
              <details className="settings-section settings-disclosure assistant-settings"><summary><span><b>Assistant financier 2027</b><small>Accès privé et révocable aux rapports autorisés.</small></span><span className="settings-chevron" aria-hidden="true">⌄</span></summary><div className="settings-panel-body assistant-settings-body">
                <div className="assistant-settings-intro"><ShieldCheck size={21} aria-hidden="true"/><div><b>Vous gardez le contrôle</b><p>Les autorisations sont indépendantes et peuvent être retirées à tout moment. L’assistant ne peut pas modifier vos courses.</p></div></div>
                <article className="assistant-permission-card">
                  <div className="assistant-permission-head"><span className="assistant-permission-icon"><BarChart3 size={21} aria-hidden="true"/></span><div><h3>Rapport financier</h3><p>Revenus, jours travaillés et dépenses</p></div><span className={`assistant-status-badge ${validViewerUid(settings.assistantViewerUid) && syncState === "saved" ? "active" : validViewerUid(settings.assistantViewerUid) ? "pending" : "inactive"}`}>{validViewerUid(settings.assistantViewerUid) ? (syncState === "saved" ? "Actif" : "En attente") : "Non configuré"}</span></div>
                  <p className="assistant-permission-description">Totaux hebdomadaires du mardi au lundi. Aucun identifiant de course n’est partagé.</p>
                  {validViewerUid(settings.assistantViewerUid) ? <>
                    <div className="assistant-reader-code"><span>Lecteur autorisé</span><b>{settings.assistantViewerUid.slice(0, 6)}…</b></div>
                    <div className="assistant-action-grid">
                      <button className="assistant-action assistant-primary" type="button" onClick={async () => {
                        const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
                        const link = new URL(`${basePath}/assistant${basePath ? ".html" : ""}`, window.location.origin);
                        link.searchParams.set("driver", user.uid);
                        try { await navigator.clipboard.writeText(link.toString()); setAssistantMessage("Lien du rapport copié. Seul le lecteur autorisé pourra le consulter."); }
                        catch { setAssistantMessage(link.toString()); }
                      }}>Copier le lien privé du rapport</button>
                      <button className="assistant-action assistant-secondary" type="button" disabled={syncState !== "saved" || syncConflict} onClick={() => void refreshAssistantReport()}>Actualiser le rapport maintenant</button>
                    </div>
                    <button className="assistant-action assistant-danger" type="button" disabled={syncState === "saving" || syncConflict} onClick={() => changeAssistantAccess(null)}>Retirer l’accès</button>
                  </> : <>
                    <label className="assistant-reader-field">Code du lecteur dédié<input aria-label="Code du lecteur dédié" value={assistantUidInput} onChange={event => setAssistantUidInput(event.target.value)} autoComplete="off" spellCheck={false} placeholder="Entrer le code" /></label>
                    <button className="assistant-action assistant-primary" type="button" disabled={!validViewerUid(assistantUidInput.trim()) || syncState === "saving" || syncConflict} onClick={() => changeAssistantAccess(assistantUidInput.trim())}>Autoriser la lecture seule</button>
                  </>}
                  {assistantMessage && <p className="assistant-permission-notice" role="status">{assistantMessage}</p>}
                </article>
                {validViewerUid(settings.assistantViewerUid) && <>
                  <article className="assistant-permission-card">
                    <div className="assistant-permission-head"><span className="assistant-permission-icon"><BadgeCheck size={21} aria-hidden="true"/></span><div><h3>Vérification des paies</h3><p>Fiches BILL · 90 derniers jours</p></div><span className={`assistant-status-badge ${settings.assistantPayrollEnabled ? "active" : "inactive"}`}>{settings.assistantPayrollEnabled ? "Autorisé" : "Désactivé"}</span></div>
                    <p className="assistant-permission-description">Compare les courses payables Téo et importe les fiches BILL déposées à la prochaine ouverture en ligne, sans modifier les courses ni les fiches existantes.</p>
                    <button className={`assistant-action ${settings.assistantPayrollEnabled ? "assistant-secondary" : "assistant-primary"}`} type="button" disabled={syncState!=="saved" || syncConflict} onClick={()=>{const enabled=!settings.assistantPayrollEnabled;if(!window.confirm(enabled?"Autoriser ce lecteur à comparer vos courses Téo et déposer des fiches de paie à importer ?":"Retirer l’accès à la vérification des paies ?"))return;setSettings(current=>({...current,assistantPayrollEnabled:enabled}));}}>{settings.assistantPayrollEnabled?"Désactiver la vérification des paies":"Autoriser la vérification des paies"}</button>
                    {assistantPayrollNotice && <p className="assistant-permission-notice" role="status">{assistantPayrollNotice}</p>}
                  </article>
                  <article className="assistant-permission-card">
                    <div className="assistant-permission-head"><span className="assistant-permission-icon"><ReceiptText size={21} aria-hidden="true"/></span><div><h3>Import des recharges</h3><p>Circuit électrique · Reçus de session</p></div><span className={`assistant-status-badge ${settings.assistantChargingEnabled ? "active" : "inactive"}`}>{settings.assistantChargingEnabled ? "Autorisé" : "Désactivé"}</span></div>
                    <p className="assistant-permission-description">Dépose les reçus de recharge dans les dépenses à la prochaine ouverture en ligne. Les ajouts de solde et doublons sont exclus.</p>
                    <button className={`assistant-action ${settings.assistantChargingEnabled ? "assistant-secondary" : "assistant-primary"}`} type="button" disabled={syncState!=="saved" || syncConflict} onClick={()=>{const enabled=!settings.assistantChargingEnabled;if(!window.confirm(enabled?"Autoriser ce lecteur à déposer les reçus de recharge à importer dans vos dépenses ?":"Retirer l’autorisation d’import des recharges ?"))return;setSettings(current=>({...current,assistantChargingEnabled:enabled}));}}>{settings.assistantChargingEnabled?"Désactiver l’import des recharges":"Autoriser l’import des recharges"}</button>
                    {assistantChargingNotice && <p className="assistant-permission-notice" role="status">{assistantChargingNotice}</p>}
                  </article>
                </>}
              </div></details>
              <details className="settings-section settings-disclosure"><summary><span><b>Services utilisés</b><small>Affichez uniquement les services que vous conduisez.</small></span><span className="settings-chevron" aria-hidden="true">⌄</span></summary><div className="settings-panel-body">
                
                <div className="service-options">
                <label>
                  <span>
                    <b>Courses Aéroport</b>
                    <small>Afficher le choix Aéroport dans Ajouter</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.airportEnabled}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        airportEnabled: e.target.checked,
                        defaultTaxiCategory: e.target.checked ? settings.defaultTaxiCategory : "centre-ville",
                      })
                    }
                  />
                </label>
                <label>
                  <span>
                    <b>Transport adapté</b>
                    <small>Afficher le formulaire adapté dans Ajouter</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.adaptedEnabled}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        adaptedEnabled: e.target.checked,
                      })
                    }
                  />
                </label>
                </div>
              </div></details>
              <details className="settings-section settings-disclosure"><summary><span><b>Type de course par défaut</b><small>Présélectionné à l’ouverture et après chaque ajout. Vous pouvez le changer pour chaque course.</small></span><span className="settings-chevron" aria-hidden="true">⌄</span></summary><div className="settings-panel-body">
                
                <label className="default-taxi-category">
                  Aéroport ou centre-ville
                  <select value={defaultTaxiCategory(settings)} onChange={(event) => {
                    const category = event.target.value as AppSettings["defaultTaxiCategory"];
                    setSettings(current => ({ ...current, defaultTaxiCategory: category }));
                    if (!editingId) setTaxi(current => ({ ...current, category }));
                  }}>
                    <option value="centre-ville">Centre-ville</option>
                    <option value="aeroport" disabled={!settings.airportEnabled}>Aéroport</option>
                  </select>
                </label>
                {!settings.airportEnabled && <p>Activez « Courses Aéroport » ci-dessus pour choisir Aéroport par défaut.</p>}
              </div></details>
              <details className="settings-section settings-payment-section settings-disclosure">
                <summary><span><b>Modes de paiement</b><small>Ajoutez vos propres méthodes pour les courses taxi et les filtres.</small></span><span className="settings-chevron" aria-hidden="true">⌄</span></summary>
                <div className="settings-panel-body">
                  <p className="settings-payment-intro">Les modes existants (Téo / carte, espèces, coupon et machine crédit) restent disponibles.</p>
                  <form className="settings-payment-form" onSubmit={addCustomPaymentMethod}>
                    <label htmlFor="custom-payment-name">Nouvelle méthode de paiement</label>
                    <div className="settings-payment-entry">
                      <input id="custom-payment-name" type="text" value={newPaymentName}
                        onChange={event => {setNewPaymentName(event.target.value);setNewPaymentError("");}}
                        maxLength={40} autoComplete="off" placeholder="Ex. Virement Interac" required />
                      <label className="settings-payment-new-rate">
                        <span>Frais (%)</span>
                        <input type="text" inputMode="decimal" value={newPaymentRate}
                          onChange={event => {setNewPaymentRate(event.target.value);setNewPaymentError("");}}
                          placeholder="Ex. 2,50" aria-label="Pourcentage de frais de la nouvelle méthode" required />
                      </label>
                      <button type="submit">Ajouter</button>
                    </div>
                    {newPaymentError && <p className="settings-payment-error" role="alert">{newPaymentError}</p>}
                  </form>
                  {customPaymentMethods.length > 0 ? (
                    <div className="settings-payment-list" aria-label="Modes de paiement personnalisés">
                      {customPaymentMethods.map(name => (
                        <div key={name} className="settings-payment-item">
                          <span className="settings-payment-method-name">{name}</span>
                          <label className="settings-payment-rate">
                            <span>Frais (%)</span>
                            <SettingsNumberInput decimals={3}
                              value={getCustomPaymentRate(name, settings.customPaymentFees)}
                              onValue={rate => {
                                if (rate < 0 || rate > 100) return;
                                setSettings(current => ({
                                  ...current,
                                  customPaymentFees: setCustomPaymentRate(current.customPaymentFees, name, rate),
                                }));
                              }} />
                          </label>
                          <button type="button" aria-label={`Retirer ${name}`}
                            onClick={() => removeCustomPaymentMethod(name)}>Retirer</button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="settings-payment-empty">Aucune méthode personnalisée pour le moment.</p>
                  )}
                  <p className="settings-payment-note">Le pourcentage de chaque mode est déduit automatiquement du brut de la course taxi, pourboire compris, dans les bilans et statistiques. Les modes déjà créés commencent à 0 % tant que vous ne leur attribuez pas un taux. Modifier un taux recalcule aussi le net historique, sans changer les montants bruts. Retirer un mode conserve ses anciennes courses et son dernier taux.</p>
                </div>
              </details>
              <details className="settings-section settings-goal-section settings-disclosure"><summary><span><b>Objectif quotidien</b><small>Suivez votre progression dans le résumé.</small></span><span className="settings-chevron" aria-hidden="true">⌄</span></summary><div className="settings-panel-body">
                <div className="settings-toggle-heading">
                  
                  <label className="settings-master-switch">
                    <input
                      type="checkbox"
                      checked={settings.dailyGoalEnabled}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          dailyGoalEnabled: e.target.checked,
                        })
                      }
                    />
                    <span>{settings.dailyGoalEnabled ? "Activé" : "Désactivé"}</span>
                  </label>
                </div>
              {settings.dailyGoalEnabled && (
                <div className="goal-settings">
                  <b>Montant de l’objectif</b>
                  <div className="goal-mode">
                    <label>
                      <input
                        type="radio"
                        name="goal-mode"
                        checked={settings.dailyGoalMode === "same"}
                        onChange={() =>
                          setSettings({ ...settings, dailyGoalMode: "same" })
                        }
                      />
                      Même objectif toute la semaine
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="goal-mode"
                        checked={settings.dailyGoalMode === "custom"}
                        onChange={() =>
                          setSettings({ ...settings, dailyGoalMode: "custom" })
                        }
                      />
                      Personnaliser chaque jour
                    </label>
                  </div>
                  {settings.dailyGoalMode === "same" ? (
                    <label className="goal-amount">
                      Objectif par jour ($)
                      <SettingsNumberInput
                        value={settings.dailyGoals[0]}
                        onValue={(amount) => {
                          setSettings({
                            ...settings,
                            dailyGoals: Array(7).fill(amount),
                          });
                        }}
                      />
                    </label>
                  ) : (
                    <div className="daily-goal-grid">
                      {GOAL_DAYS.map((day, index) => (
                        <label key={day}>
                          {day}
                          <SettingsNumberInput
                            value={settings.dailyGoals[index]}
                            onValue={(amount) => {
                              const dailyGoals = [...settings.dailyGoals];
                              dailyGoals[index] = amount;
                              setSettings({ ...settings, dailyGoals });
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}
              </div></details>
              <details className="settings-section settings-disclosure"><summary><span><b>Frais taxi</b><small>Taux déduits automatiquement de vos revenus.</small></span><span className="settings-chevron" aria-hidden="true">⌄</span></summary><div className="settings-panel-body">
                
                <div className="settings-grid">
                  <label className="setting-field">
                    <span>
                      <b>Frais Téo / carte</b>
                      <small>Pour les paiements Téo et par carte</small>
                    </span>
                    <div className="setting-number">
                      <SettingsNumberInput value={settings.cardFee} onValue={(cardFee) =>
                          setSettings({
                            ...settings,
                            cardFee,
                          })}
                      />
                      <em>%</em>
                    </div>
                  </label>
                  <label className="setting-field">
                    <span>
                      <b>Machine crédit</b>
                      <small>Frais du terminal de paiement externe</small>
                    </span>
                    <div className="setting-number">
                      <SettingsNumberInput value={settings.machineFee} onValue={(machineFee) =>
                          setSettings({
                            ...settings,
                            machineFee,
                          })}
                      />
                      <em>%</em>
                    </div>
                  </label>
                  <label className="setting-field">
                    <span>
                      <b>Frais de compagnie</b>
                      <small>Prélevés une fois chaque mardi</small>
                    </span>
                    <div className="setting-number">
                      <SettingsNumberInput value={settings.companyFee} onValue={(companyFee) =>
                          setSettings({
                            ...settings,
                            companyFee,
                          })}
                      />
                      <em>$</em>
                    </div>
                  </label>
                  {settings.airportEnabled && (
                    <label className="setting-field">
                      <span>
                        <b>Redevance aéroport</b>
                        <small>Montant déduit par course aéroport</small>
                      </span>
                      <div className="setting-number">
                        <SettingsNumberInput value={settings.airportFee} onValue={(airportFee) =>
                            setSettings({
                              ...settings,
                              airportFee,
                            })}
                        />
                        <em>$</em>
                      </div>
                    </label>
                  )}
                </div>
              </div></details>
              {settings.adaptedEnabled && (
                <details className="settings-section settings-disclosure"><summary><span><b>Transport adapté</b><small>Tarif horaire, minimum payé et frais Téo.</small></span><span className="settings-chevron" aria-hidden="true">⌄</span></summary><div className="settings-panel-body">
                  
                  <div className="settings-grid adapted-settings-grid">
                    <label className="setting-field">
                      <span>
                        <b>Taux horaire</b>
                        <small>Montant brut avant les frais</small>
                      </span>
                      <div className="setting-number">
                        <SettingsNumberInput value={settings.adaptedRate} onValue={(adaptedRate) =>
                            setSettings({
                              ...settings,
                              adaptedRate,
                            })}
                        />
                        <em>$/h</em>
                      </div>
                    </label>
                    <label className="setting-field">
                      <span>
                        <b>Minimum payé</b>
                        <small>Même si la tournée dure moins longtemps</small>
                      </span>
                      <div className="setting-number">
                        <SettingsNumberInput value={settings.adaptedMinimum} onValue={(adaptedMinimum) =>
                            setSettings({
                              ...settings,
                              adaptedMinimum,
                            })}
                        />
                        <em>h</em>
                      </div>
                    </label>
                    <label className="setting-field">
                      <span>
                        <b>Frais Téo adapté</b>
                        <small>Pourcentage retiré de la tournée</small>
                      </span>
                      <div className="setting-number">
                        <SettingsNumberInput value={settings.adaptedFee} onValue={(adaptedFee) =>
                            setSettings({
                              ...settings,
                              adaptedFee,
                            })}
                        />
                        <em>%</em>
                      </div>
                    </label>
                  </div>
                </div></details>
              )}
              <details className="settings-section settings-calendar-section settings-disclosure"><summary><span><b>Calendrier des calculs</b><small>Jours utilisés automatiquement par l’application.</small></span><span className="settings-chevron" aria-hidden="true">⌄</span></summary><div className="settings-panel-body">
                
                <div className="settings-schedule">
                  <div className="setting-row">
                    <div>
                      <b>Semaine de revenus</b>
                      <span>Calcul du revenu hebdomadaire</span>
                    </div>
                    <strong>Mardi au lundi</strong>
                  </div>
                  <div className="setting-row">
                    <div>
                      <b>Frais de compagnie</b>
                      <span>Déduits une fois au début de la semaine</span>
                    </div>
                    <strong>Chaque mardi</strong>
                  </div>
                  {settings.airportEnabled && (
                    <div className="setting-row">
                      <div>
                        <b>Redevance aéroport</b>
                        <span>Facture de redevance envoyée le lundi</span>
                      </div>
                      <strong>Lundi au dimanche</strong>
                    </div>
                  )}
                </div>
              </div></details>
              <button
                type="button"
                className="reset-settings"
                onClick={() => {
                  setSettings(DEFAULT_SETTINGS);
                  if (!editingId) setTaxi(current => ({
                    ...current,
                    payment: isStandardPaymentMethod(current.payment) ? current.payment : "Téo / carte",
                  }));
                  setNewPaymentName("");
                  setNewPaymentRate("");
                  setNewPaymentError("");
                }}
              >
                Rétablir tous les réglages d’origine
              </button>
            </div>
          )}
        </section>
        {mobilePage === "expenses" && (
          <section className="expenses-page" id="expenses">
            <div className="expenses-heading">
              <div>
                <span className="expenses-kicker">🚕 Gestion des coûts</span>
                <h2>Dépenses taxi</h2>
                <p>Enregistrez vos dépenses et suivez leur effet sur votre revenu net.</p>
              </div>
              <div className="expenses-total-card">
                <span>Total affiché</span>
                <b>− {money(filteredExpenseTotal)}</b>
                <small>{filteredExpenses.length} dépense{filteredExpenses.length !== 1 ? "s" : ""}</small>
              </div>
            </div>

            <form className="expense-form" onSubmit={saveExpense}>
              <div className="form-title">
                <div>
                  <h3>{expenseEditingId ? "Modifier la dépense" : "Nouvelle dépense"}</h3>
                  <p>Déduit une seule fois du net du jour, de la semaine et de l’historique.</p>
                </div>
                <span className="type-icon">🧾</span>
              </div>
              <div className="two">
                <label>
                  Date
                  <input
                    required
                    type="date"
                    value={expenseForm.date}
                    onChange={(event) => setExpenseForm({ ...expenseForm, date: event.target.value })}
                  />
                </label>
                <label>
                  Catégorie
                  <select
                    value={expenseForm.category}
                    onChange={(event) => setExpenseForm({ ...expenseForm, category: event.target.value as TaxiExpense["category"] })}
                  >
                    {EXPENSE_CATEGORIES.map((category) => (
                      <option key={category} value={category}>{EXPENSE_ICONS[category]} {category}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="two">
                <label>
                  Montant
                  <div className="money-input">
                    <span>$</span>
                    <input
                      required
                      inputMode="numeric"
                      placeholder="0,00"
                      value={expenseForm.amount}
                      onChange={(event) => setExpenseForm({ ...expenseForm, amount: autoCommaMoneyInput(event.target.value) })}
                    />
                    <em>CAD</em>
                  </div>
                </label>
                <label>
                  Payé avec
                  <select
                    value={expenseForm.payment}
                    onChange={(event) => setExpenseForm({ ...expenseForm, payment: event.target.value as TaxiExpense["payment"] })}
                  >
                    <option value="Carte">💳 Carte</option>
                    <option value="Espèces">💵 Espèces</option>
                    <option value="Compte bancaire">🏦 Compte bancaire</option>
                    <option value="Solde Circuit électrique">🔌 Solde Circuit électrique</option>
                  </select>
                </label>
              </div>
              <label>
                Note <small>(facultatif)</small>
                <input
                  maxLength={120}
                  placeholder="Ex. plein d’essence, changement d’huile…"
                  value={expenseForm.note}
                  onChange={(event) => setExpenseForm({ ...expenseForm, note: event.target.value })}
                />
              </label>
              <p className="expense-guidance">Les frais Téo, de compagnie et les redevances aéroport sont déjà calculés automatiquement : ne les saisissez pas ici. Les dépenses ne modifient ni la paie Téo à vérifier ni l’objectif de courses.</p>
              <button className="primary" type="submit">
                {expenseEditingId ? "Enregistrer la modification" : "Ajouter la dépense"}
              </button>
              {expenseEditingId && (
                <button className="cancel-edit" type="button" onClick={() => resetExpenseForm()}>
                  Annuler la modification
                </button>
              )}
            </form>

            <section className="expense-history">
              <div className="section-head">
                <div>
                  <h3>Historique des dépenses</h3>
                  <p>Choisissez la période à afficher.</p>
                </div>
                <select
                  aria-label="Période des dépenses"
                  value={expensePeriod}
                  onChange={(event) => {
                    const next = event.target.value as typeof expensePeriod;
                    setExpensePeriod(next);
                    if (next === "custom") setDateRangeTarget("expenses");
                  }}
                >
                  <option value="week">Semaine sélectionnée</option>
                  <option value="month">Mois sélectionné</option>
                  <option value="custom">Dates personnalisées</option>
                  <option value="all">Toutes</option>
                </select>
              </div>
              <div className="expense-filters">
                {(expensePeriod === "week" || expensePeriod === "month") && <label>Date de référence<input type="date" value={expenseAnchor} onChange={(event) => event.target.value && setExpenseAnchor(event.target.value)} /></label>}
                {expensePeriod === "custom" && (
                  <DateRangeField start={expenseStart} end={expenseEnd}
                    onClick={() => setDateRangeTarget("expenses")} />
                )}
                <label>Catégorie<select value={expenseCategory} onChange={(event) => setExpenseCategory(event.target.value)}><option value="all">Toutes les catégories</option>{EXPENSE_CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></label>
                <label>Paiement<select value={expensePayment} onChange={(event) => setExpensePayment(event.target.value)}><option value="all">Tous les paiements</option><option>Carte</option><option>Espèces</option><option>Compte bancaire</option><option>Solde Circuit électrique</option></select></label>
              </div>
              {expensePeriod === "custom" && expenseStart > expenseEnd && <p role="alert">La date de fin doit être après la date de début.</p>}
              <div className="expense-breakdown" aria-label="Répartition des dépenses">
                {EXPENSE_CATEGORIES.map((category) => {
                  const total = filteredExpenses.filter((expense) => expense.category === category).reduce((sum, expense) => sum + expense.amount, 0);
                  return total > 0 ? <div key={category}><span>{EXPENSE_ICONS[category]} {category}</span><b>{money(total)}</b></div> : null;
                })}
              </div>
              {filteredExpenses.length === 0 ? (
                <div className="empty compact">
                  <span>🧾</span>
                  <h3>Aucune dépense</h3>
                  <p>Les dépenses de cette période apparaîtront ici.</p>
                </div>
              ) : (
                <div className="expense-list">
                  {filteredExpenses.map((expense) => (
                    <article className="expense-item" key={expense.id}>
                      <span className="expense-icon" aria-hidden="true">{EXPENSE_ICONS[expense.category]}</span>
                      <div className="expense-info">
                        <b>{expense.category}</b>
                        <span>{new Date(`${expense.date}T12:00:00`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long" })} · {expense.payment}</span>
                        {expense.note && <small>{expense.note}</small>}
                      </div>
                      <strong>− {money(expense.amount)}</strong>
                      <div className="course-actions">
                        <button aria-label="Modifier la dépense" className="edit" type="button" onClick={() => editExpense(expense)}>✎</button>
                        <button aria-label="Supprimer la dépense" className="delete" type="button" onClick={() => deleteExpense(expense.id)}>×</button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
            <section className="expense-linked-summary">
              <h3>Impact sur la semaine du {week.start} au {week.end}</h3>
              <p>Cette synthèse inclut toutes les dépenses de la semaine, même si la liste est filtrée.</p>
              <div className="expense-breakdown">
                <div><span>Courses après frais, compagnie et aéroport</span><b>{money(totals.gross - totals.deductions - airportFeeTotal - weeklyCompanyFee)}</b></div>
                <div><span>Dépenses taxi</span><b>− {money(weeklyExpenseTotal)}</b></div>
                <div><span>Net après dépenses</span><b>{money(totals.gross - totals.deductions - airportFeeTotal - weeklyCompanyFee - weeklyExpenseTotal)}</b></div>
              </div>
              <button type="button" className="cancel-edit" onClick={openExpenseWeekHistory}>Voir cette semaine dans l’historique →</button>
            </section>
          </section>
        )}
        {tab !== "settings" && (
          <section className="daily-courses">
            <div className="section-head">
              <div>
                <h2>Courses de la journée</h2>
                <p>
                  {new Date(selectedDate + "T12:00").toLocaleDateString(
                    "fr-CA",
                    { weekday: "long", day: "numeric", month: "long" },
                  )}
                </p>
              </div>
              <b className="daily-count">{selectedDayCourses.length}</b>
            </div>
            <div className="history-summary">
              <div>
                <span>Total avec pourboires</span>
                <b>{money(selectedDayTotals.gross)}</b>
              </div>
              <div>
                <span>Pourboires</span>
                <b>{money(selectedDayTotals.tips)}</b>
              </div>
              <div>
                <span>Frais</span>
                <b>− {money(selectedDayTotals.fees)}</b>
              </div>
              {selectedDayAirportFeeTotal > 0 && (
                <div>
                  <span>Redevance aéroport</span>
                  <b>− {money(selectedDayAirportFeeTotal)}</b>
                </div>
              )}
              {selectedDayCompanyFee > 0 && (
                <div>
                  <span>Frais de compagnie</span>
                  <b>− {money(selectedDayCompanyFee)}</b>
                </div>
              )}
              <div>
                <span>Dépenses taxi</span>
                <b>− {money(selectedDayExpenseTotal)}</b>
              </div>
              <div>
                <span>Net après dépenses</span>
                <b>{money(dailyNet)}</b>
              </div>
            </div>
            {selectedDayCourses.length === 0 ? (
              <p className="daily-empty">
                Aucune course enregistrée pour cette date.
              </p>
            ) : (
              selectedDayCourses.map((c) => {
                const fee = serviceFee(c, settings),
                  deductions = fee + (c.perception || 0),
                  payment = isCardPayment(c.payment)
                    ? "Téo / carte"
                    : c.payment;
                return (
                  <div
                    className={`daily-row ride-highlight ${
                      c.type === "adapte"
                        ? "ride-highlight-adapte"
                        : c.taxiCategory === "aeroport"
                          ? "ride-highlight-airport"
                          : "ride-highlight-centre-ville"
                    }`}
                    key={c.id}
                  >
                    <span
                      className={`course-icon ${c.type}`}
                      aria-hidden="true"
                    >
                      {courseEmoji(c)}
                    </span>
                    <div className="daily-info">
                      <b>
                        {c.type === "taxi"
                          ? c.taxiCategory === "aeroport"
                            ? "Course aéroport"
                            : "Course centre-ville"
                          : c.hob || "Transport adapté"}
                      </b>
                      <small>
                        {c.type === "taxi"
                          ? `${payment}${c.taxiCategory === "aeroport" ? " · Aéroport" : ""}`
                          : "Transport adapté"}
                      </small>
                      {c.payment === "Coupon" && (
                        <>
                          <small className="coupon-course-reference">
                            Coupon {c.couponNumber || "sans numéro"} · Compte{" "}
                            {c.couponAccount || "non indiqué"}
                          </small>
                          <small
                            className={`coupon-course-status ${couponStatusOf(c)}`}
                          >
                            {COUPON_STATUS_LABELS[couponStatusOf(c)]}
                          </small>
                        </>
                      )}
                      <div className="daily-details">
                        <SevCheckbox ride={c} onChange={setSevStatus} />
                        <span>
                          <em>Total avec pourboire</em>
                          <b>{money(c.amount + c.tip)}</b>
                        </span>
                        {c.type === "taxi" ? (
                          <>
                            <span>
                              <em>Montant avant pourboire</em>
                              <b>{c.tipPending ? "À confirmer" : money(c.amount)}</b>
                            </span>
                            <span>
                              <em>Pourboire</em>
                              <b>{c.tipPending ? "À récupérer" : money(c.tip)}</b>
                            </span>
                          </>
                        ) : (
                          <>
                            <span>
                              <em>Heures réelles</em>
                              <b>{c.duration?.toFixed(2)} h</b>
                            </span>
                            <span>
                              <em>Heures payées</em>
                              <b>
                                {(
                                  c.billedDuration ||
                                  Math.max(
                                    c.duration || 0,
                                    settings.adaptedMinimum,
                                  )
                                ).toFixed(2)}{" "}
                                h
                              </b>
                            </span>
                          </>
                        )}
                        <span>
                          <em>Frais Téo</em>
                          <b>− {money(fee)}</b>
                        </span>
                        {Boolean(c.perception) && (
                          <span>
                            <em>Perception STM</em>
                            <b>− {money(c.perception || 0)}</b>
                          </span>
                        )}
                        <span className="net-detail">
                          <em>Net</em>
                          <b>{money(c.amount + c.tip - deductions)}</b>
                        </span>
                      </div>
                    </div>
                    <div className="course-actions">
                      <button
                        aria-label="Modifier"
                        className="edit"
                        onClick={() => editCourse(c)}
                      >
                        ✎
                      </button>
                      <button
                        aria-label="Supprimer"
                        className="delete"
                        onClick={() =>
                          setCourses(courses.filter((x) => x.id !== c.id))
                        }
                      >
                        ×
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </section>
        )}
        <section className="history" id="history">
          <div className="section-head">
            <div>
              <h2>Historique</h2>
              <p>
                {filteredHistory.length} course
                {filteredHistory.length !== 1 ? "s" : ""} affichée
                {filteredHistory.length !== 1 ? "s" : ""}
              </p>
            </div>
            {courses.length > 0 && (
              <details className="history-management">
                <summary>Gestion</summary>
                <button type="button" onClick={() => {
                  if (confirm("Supprimer définitivement toutes les courses de l’historique ?")) setCourses([]);
                }}>Supprimer toutes les courses</button>
              </details>
            )}
          </div>
          {courses.length > 0 && (
            <>
              <section className="history-filter-panel" aria-label="Filtrer les courses de l’historique">
                <div className="history-date-filter">
                  <div className="history-date-heading">
                    <strong>Période</strong>
                    <small>{historyPeriodLabel}</small>
                  </div>
                  <div className="history-date-controls">
                    <label>
                      <span className="history-sr-only">Choisir une période</span>
                      <select aria-label="Choisir une période" value={historyPeriod}
                        onChange={(event) => {
                          const next = event.target.value as typeof historyPeriod;
                          if (next === "custom") setDateRangeTarget("history");
                          else setHistoryPeriod(next);
                        }}>
                        <option value="week">Cette semaine</option>
                        <option value="last-week">Semaine passée</option>
                        <option value="month">Ce mois</option>
                        <option value="last-month">Mois passé</option>
                        <option value="all">Toutes les dates</option>
                        <option value="custom">Dates personnalisées</option>
                      </select>
                    </label>
                    <button type="button" className="history-calendar-button"
                      aria-label="Choisir les dates dans le calendrier"
                      onClick={() => setDateRangeTarget("history")}>
                      <span aria-hidden="true">▦</span> Calendrier
                    </button>
                  </div>
                </div>
                <div className="history-search-row">
                  <label className="history-search">
                    <span className="history-sr-only">Rechercher une course</span>
                    <input type="search" value={historySearch}
                      onChange={(event) => setHistorySearch(event.target.value)}
                      placeholder="Montant, HOB, Téo, BILL, date…" />
                  </label>
                  {historyHasActiveFilters && <button type="button" className="history-clear-filters"
                    onClick={resetHistoryFilters}>Effacer</button>}
                </div>
                <div className="history-filter-selects">
                  <label>Catégorie
                    <select aria-label="Catégorie de course" value={historyType}
                      onChange={(event) => setHistoryType(event.target.value as HistoryTypeFilter)}>
                      <option value="all">Toutes</option>
                      <option value="both">Téo + adapté</option>
                      <option value="taxi">Téo / taxi</option>
                      <option value="aeroport">Aéroport</option>
                      <option value="centre-ville">Centre-ville</option>
                      <option value="adapte">Adapté</option>
                    </select>
                  </label>
                  <label>Paiement
                    <select aria-label="Mode de paiement" value={historyPayment}
                      onChange={(event) => setHistoryPayment(event.target.value as HistoryPaymentFilter)}>
                      <option value="all">Tous</option>
                      <option value="teo-adapte">Téo + adapté</option>
                      <option value="teo-card">Téo / carte</option>
                      <option value="cash">Espèces</option>
                      <option value="coupon">Coupon</option>
                      <option value="machine">Machine crédit</option>
                      <option value="adapted">Transport adapté</option>
                      {historyCustomPaymentMethods.map(name => (
                        <option key={name} value={`custom:${name}`}>{name}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </section>
              <div className="history-selection-count" role="status">
                {filteredHistory.length} course{filteredHistory.length !== 1 ? "s" : ""} correspondent aux filtres
              </div>
              <section className="history-highlights" aria-label="Résumé de l’historique">
                <article>
                  <span>Courses</span><b>{filteredHistory.length.toLocaleString("fr-CA")}</b>
                  <small>Dans la sélection</small>
                </article>
                <article>
                  <span>Brut</span><b>{money(historyTotals.gross)}</b>
                  <small>Pourboires inclus</small>
                </article>
                <article>
                  <span>{historyHasCourseFilter ? "Net des courses" : "Net après dépenses"}</span>
                  <b>{money(historyDisplayNet)}</b>
                  <small>{historyHasCourseFilter ? "Hors dépenses communes" : "Frais et dépenses déduits"}</small>
                </article>
                <article>
                  <span>Paie non vérifiée</span><b>{unverifiedHistoryTotals.count}</b>
                  <small>{money(unverifiedHistoryTotals.gross)} brut</small>
                </article>
              </section>
              <details className="history-overview history-breakdown">
                <summary className="history-breakdown-toggle">
                  <strong>Voir les détails des revenus et frais</strong>
                  <span aria-hidden="true">⌄</span>
                </summary>
                <div className="history-breakdown-body">
                <header className="history-block-heading">
                  <div>
                    <b>Résumé de la période</b>
                    <small>{historyHasCourseFilter ? "Courses filtrées : les dépenses communes ne sont pas réparties entre les courses." : "Courses affichées, frais de compagnie et dépenses de la période, même les jours sans course."}</small>
                  </div>
                </header>
                <div className="history-summary">
                  <div>
                    <span>Brut</span>
                    <b>{money(historyTotals.gross)}</b>
                  </div>
                  <div>
                    <span>Pourboires</span>
                    <b>{money(historyTotals.tips)}</b>
                  </div>
                  <div>
                    <span>Frais</span>
                    <b>− {money(historyTotals.fees)}</b>
                  </div>
                  {historyAirportFeeTotal > 0 && (
                    <div>
                      <span>Redevance aéroport</span>
                      <b>− {money(historyAirportFeeTotal)}</b>
                    </div>
                  )}
                  {historyCompanyFeeTotal > 0 && (
                    <div>
                      <span>Frais de compagnie{historyHasCourseFilter ? " (information)" : ""}</span>
                      <b>− {money(historyCompanyFeeTotal)}</b>
                    </div>
                  )}
                  <div>
                    <span>Dépenses taxi de la période{historyHasCourseFilter ? " (information)" : ""}</span>
                    <b>− {money(historyExpenseTotal)}</b>
                  </div>
                  <div>
                    <span>{historyHasCourseFilter ? "Net des courses filtrées, hors dépenses" : "Net après dépenses"}</span>
                    <b>
                      {money(historyDisplayNet)}
                    </b>
                  </div>
                </div>
                <div
                  className={`verification-count ${
                    unverifiedHistoryTotals.count === 0 ? "complete" : "pending"
                  }`}
                >
                  <span>{unverifiedHistoryTotals.count === 0 ? "✓" : "!"}</span>
                  <div>
                    <b>{unverifiedHistoryTotals.count}</b>
                    <small>
                      course{unverifiedHistoryTotals.count !== 1 ? "s" : ""} non
                      vérifiée{unverifiedHistoryTotals.count !== 1 ? "s" : ""} dans
                      cette période
                    </small>
                    <div className="verification-amounts">
                      <div>
                        <span>Brut non vérifié</span>
                        <strong>{money(unverifiedHistoryTotals.gross)}</strong>
                      </div>
                      <div>
                        <span>Net non vérifié</span>
                        <strong>{money(unverifiedHistoryTotals.net)}</strong>
                      </div>
                    </div>
                    <small className="verification-net-note">
                      Net après frais des courses et redevances comptabilisées sur la période, hors frais fixes et dépenses communes.
                    </small>
                  </div>
                </div>
                </div>
              </details>
            </>
          )}
          {courses.length === 0 ? (
            <div className="empty">
              <span>↗</span>
              <h3>Aucune course</h3>
              <p>Votre première course apparaîtra ici.</p>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="empty compact">
              <span>⌕</span>
              <h3>Aucune course trouvée</h3>
              <p>Modifiez la recherche ou les filtres.</p>
            </div>
          ) : (
            <section className="history-results">
              <header className="history-block-heading history-results-heading">
                <div>
                  <b>Courses par date</b>
                  <small>
                    {filteredHistory.length} course
                    {filteredHistory.length !== 1 ? "s" : ""} dans la période
                  </small>
                </div>
              </header>
              {historyGroups.map((group) => (
                <section className="history-day-group" key={group.date}>
                <header className="history-date">
                  <span>
                    {new Date(group.date + "T12:00").toLocaleDateString(
                      "fr-CA",
                      {
                        weekday: "long",
                        day: "numeric",
                        month: "long",
                      },
                    )}
                  </span>
                  <small>
                    {group.courses.length} course{group.courses.length !== 1 ? "s" : ""} ·{" "}
                    {money(round2(group.courses.reduce((sum, course) => sum + course.amount + course.tip, 0)))}
                  </small>
                </header>
                <div className="history-day-courses">
                  {group.courses.map((c) => {
                    const fee = serviceFee(c, settings),
                      perception = c.perception || 0,
                      deductions = fee + perception,
                      gross = c.amount + c.tip,
                      payment = isCardPayment(c.payment)
                        ? "Téo / carte"
                        : c.payment === "Autre"
                          ? "Machine crédit"
                          : c.payment;
                    return (
                      <article
                        className={`course history-course ${
                          c.type === "adapte"
                            ? "history-course-adapte"
                            : c.taxiCategory === "aeroport"
                              ? "history-course-airport"
                              : "history-course-centre-ville"
                        }`}
                        key={c.id}
                      >
                        <div
                          className={`course-icon ${c.type}`}
                          aria-hidden="true"
                        >
                          {courseEmoji(c)}
                        </div>
                        <div className="course-info">
                          <b>
                            {c.type === "taxi"
                              ? c.taxiCategory === "aeroport"
                                ? "Course aéroport"
                                : "Course centre-ville"
                              : c.hob || "Transport adapté"}
                          </b>
                          <span>
                            {c.type === "taxi"
                              ? `${payment}${c.taxiCategory === "aeroport" ? " · Aéroport" : ""}`
                              : `${c.duration?.toFixed(2)} h réelles · ${(c.billedDuration || Math.max(c.duration || 0, settings.adaptedMinimum)).toFixed(2)} h payées`}
                          </span>
                          {c.payment === "Coupon" && (
                            <>
                              <span className="coupon-course-reference">
                                Coupon {c.couponNumber || "sans numéro"} ·
                                Compte {c.couponAccount || "non indiqué"}
                              </span>
                              <span
                                className={`coupon-course-status ${couponStatusOf(c)}`}
                              >
                                {COUPON_STATUS_LABELS[couponStatusOf(c)]}
                              </span>
                            </>
                          )}
                          {c.type === "adapte" && c.longMileage && <span className="history-unverified">Kilométrage élevé · {mileageChecks.find(item => item.course.id === c.id)?.label || "À vérifier"}</span>}
                          {c.verified && (
                            <span className="verified-course">
                              ✓ Vérifiée
                              {c.type === "taxi" && c.payment === "Coupon"
                                ? c.couponNumber
                                  ? ` · Coupon ${c.couponNumber}`
                                  : ""
                                : c.type === "taxi" && c.teoId
                                  ? ` · ID ${c.teoId}`
                                  : c.hob
                                    ? ` · ID ${c.hob}`
                                    : ""}
                              {c.verifiedBillId
                                ? ` · ${c.verifiedBillId}`
                                : ""}
                            </span>
                          )}
                          {!c.verified && isPayrollCourse(c) && (
                            <span className="history-unverified">• Paie non vérifiée</span>
                          )}
                        </div>
                        <div className="course-actions">
                          <button
                            aria-label="Modifier"
                            className="edit"
                            onClick={() => editCourse(c)}
                          >
                            ✎
                          </button>
                          <button
                            aria-label="Supprimer"
                            className="delete"
                            onClick={() =>
                              setCourses(courses.filter((x) => x.id !== c.id))
                            }
                          >
                            ×
                          </button>
                        </div>
                        <div className="history-course-quick">
                          <div className="history-course-quick-money">
                            <span>Total</span><strong>{money(gross)}</strong>
                            <small>Net après frais par course : {money(gross - deductions)}</small>
                          </div>
                          <SevCheckbox ride={c} onChange={setSevStatus} />
                        </div>
                        <details className="history-course-breakdown">
                          <summary>Détail des montants <span aria-hidden="true">⌄</span></summary>
                          <div className="history-course-values">
                          <div>
                            <span>
                              {c.type === "taxi"
                                ? "Total avec pourboire"
                                : "Montant payé"}
                            </span>
                            <b>{money(gross)}</b>
                          </div>
                          {c.type === "taxi" && (
                            <>
                              <div>
                                <span>Avant pourboire</span>
                                <b>{c.tipPending ? "À confirmer" : money(c.amount)}</b>
                              </div>
                              <div>
                                <span>Pourboire</span>
                                <b>{c.tipPending ? "À récupérer" : money(c.tip)}</b>
                              </div>
                            </>
                          )}
                          <div>
                            <span>Frais Téo</span>
                            <b>− {money(fee)}</b>
                          </div>
                          {perception > 0 && (
                            <div>
                              <span>Perception STM</span>
                              <b>− {money(perception)}</b>
                            </div>
                          )}
                          <div className="history-net">
                            <span>Net</span>
                            <b>{money(gross - deductions)}</b>
                          </div>
                        </div>
                        </details>
                      </article>
                    );
                  })}
                </div>
                </section>
              ))}
            </section>
          )}
          {courses.length > 0 && (
            <section className="coupon-history-card history-coupon-footer">
              <header>
                <span aria-hidden="true">🎟️</span>
                <div>
                  <b>Suivi des coupons</b>
                  <small>
                    {historyCouponCount} coupon
                    {historyCouponCount !== 1 ? "s" : ""} ·{" "}
                    {money(historyCouponAmount)} dans la période affichée
                  </small>
                </div>
              </header>
              <div className="coupon-history-grid">
                <div className="deposited">
                  <span>✓ Déposés dans Téo</span>
                  <b>{money(historyCouponSummary.deposited.amount)}</b>
                  <small>
                    {historyCouponSummary.deposited.count} coupon
                    {historyCouponSummary.deposited.count !== 1 ? "s" : ""}
                  </small>
                </div>
                <div className="pending">
                  <span>◷ Non déposés</span>
                  <b>{money(historyCouponSummary.pending.amount)}</b>
                  <small>
                    {historyCouponSummary.pending.count} coupon
                    {historyCouponSummary.pending.count !== 1 ? "s" : ""}
                  </small>
                </div>
                <div className="fuel">
                  <span>⛽ Essence</span>
                  <b>{money(historyCouponSummary.fuel.amount)}</b>
                  <small>
                    {historyCouponSummary.fuel.count} coupon
                    {historyCouponSummary.fuel.count !== 1 ? "s" : ""}
                  </small>
                </div>
              </div>
            </section>
          )}
        </section>
      </div>
      <DateRangePicker
        open={dateRangeTarget !== null}
        start={dateRangeTarget === "history" ? customStart : dateRangeTarget === "bill" ? billCustomStart : expenseStart}
        end={dateRangeTarget === "history" ? customEnd : dateRangeTarget === "bill" ? billCustomEnd : expenseEnd}
        onClose={() => setDateRangeTarget(null)}
        onApply={(start, end) => {
          if (dateRangeTarget === "history") {
            setCustomStart(start);
            setCustomEnd(end);
            setHistoryPeriod("custom");
          } else if (dateRangeTarget === "bill") {
            setBillCustomStart(start);
            setBillCustomEnd(end);
            closeSelectedPayStatement();
          } else if (dateRangeTarget === "expenses") {
            setExpenseStart(start);
            setExpenseEnd(end);
          }
          setDateRangeTarget(null);
        }}
      />
      {notice && <div className="toast">{notice}</div>}
      <nav className="mobile-nav" aria-label="Navigation principale">
        <button type="button" className={mobilePage === "home" ? "selected" : ""} aria-current={mobilePage === "home" ? "page" : undefined} onClick={() => {setMobilePage("home");window.scrollTo({top:0,behavior:"smooth"});}}>
          <House size={23}/><span>Accueil</span>
        </button>
        <button type="button" className={mobilePage === "history" ? "selected" : ""} aria-current={mobilePage === "history" ? "page" : undefined} onClick={() => {setMobilePage("history");if(tab === "settings" || tab === "paie")setTab("taxi");window.scrollTo({top:0,behavior:"smooth"});}}>
          <ListOrdered size={23}/><span>Courses</span>
        </button>
        <button type="button" className={`nav-add ${mobilePage === "add" ? "selected" : ""}`} aria-current={mobilePage === "add" ? "page" : undefined} onClick={() => {setMobilePage("add");if(tab === "settings" || tab === "paie")setTab("taxi");scrollToAddSection();}}>
          <b><Plus size={29} strokeWidth={2.5}/></b><span>Ajouter</span>
        </button>
        <button type="button" className={mobilePage === "pay" ? "selected" : ""} aria-current={mobilePage === "pay" ? "page" : undefined} onClick={() => {setMobilePage("pay");setEditingId(null);setTab("paie");setPayView("statements");window.scrollTo({top:0,behavior:"smooth"});}}>
          <BadgeCheck size={23}/><span>Paie</span>
        </button>
        <button type="button" className={["more","statistics","sev","expenses","inspection","renewals","help","settings","gps"].includes(mobilePage) ? "selected" : ""} aria-current={mobilePage === "more" ? "page" : undefined} onClick={() => {setMobilePage("more");window.scrollTo({top:0,behavior:"smooth"});}}>
          <LayoutGrid size={23}/><span>Plus</span>
        </button>
      </nav>
    </main>
  );
}
