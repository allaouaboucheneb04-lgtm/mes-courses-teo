import { extractAdaptedPayrollRows } from "./adapted-payroll";
import { extractCardPayrollRows } from "./card-payroll";
import { extractCouponPayrollRows } from "./coupon-payroll";
import { extractPayrollTransfers, summarizePayrollTransfers, type PayrollTransfer } from "./payroll-payments";
import { getPayrollCourseDates } from "./payroll-dates";
import type { BankReceipt } from "./payroll-summary";
export type PayRow = {
  key: string;
  type: "taxi" | "adapte";
  date: string;
  amount: number;
  tip: number;
  paymentKind?: "card" | "coupon";
  couponNumber?: string;
  couponAccount?: string;
};
export type PayStatement = {
  id: string;
  fileName: string;
  importedAt: string;
  invoiceDate: string;
  periodStart: string;
  periodEnd: string;
  subtotal: number;
  total: number;
  paidDate: string;
  paidAmount: number;
  payments?: PayrollTransfer[];
  bankReceipt?: BankReceipt | null;
  amountDue: number;
  rows: PayRow[];
  rawText: string;
  assistantImported?: boolean;
};

export function auditPayrollTotal(rawText: string) {
  const text = (rawText || "").replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, "").replace(/[\u00a0\u202f]/g, " ").replace(/\u2212/g, "-");
  const amount = "([+-]?\\s*(?:\\d{1,3}(?: \\d{3})+|\\d+)[,.]\\d{2})";
  const cents = (value: string) => Math.round(Number(value.replace(/\s/g, "").replace(",", ".")) * 100);
  const subtotalMatch = new RegExp("\\bSous[- ]total\\s+" + amount + "\\s*\\$", "i").exec(text);
  const afterSubtotal = subtotalMatch ? text.slice(subtotalMatch.index + subtotalMatch[0].length) : "";
  const totalMatch = new RegExp("(?:^|\\s)Total\\s+" + amount + "\\s*\\$", "i").exec(afterSubtotal);
  const declared = totalMatch ? cents(totalMatch[1]) : null;
  const beforeSubtotal = subtotalMatch ? text.slice(0, subtotalMatch.index) : text;
  const blocks = beforeSubtotal.split(/(?=\[[A-Z0-9_-]{2,20}\])/).filter(block => /^\[[A-Z0-9_-]{2,20}\]/.test(block));
  let lines = 0, recognized = 0;
  for (const block of blocks) {
    const unit = new RegExp("(?:^|\\s)[+-]?\\d+\\s+" + amount + "(?=\\s|\\$|$)").exec(block);
    if (!unit) continue;
    const rest = block.slice(unit.index + unit[0].length);
    const printed = new RegExp(amount + "\\s*\\$").exec(rest);
    if (!printed) continue;
    lines += cents(printed[1]);
    recognized++;
  }
  const lineTotal = subtotalMatch && blocks.length > 0 && recognized === blocks.length ? lines : null;
  const taxesText = totalMatch ? afterSubtotal.slice(0, totalMatch.index) : "";
  const taxPattern = new RegExp("\\b(?:TPS|TVQ)(?:\\s+(?:TAXI|STM))?\\s+\\d+(?:[.,]\\d+)?\\s*%\\s*" + amount + "\\s*\\$", "gi");
  const taxMatches = [...taxesText.matchAll(taxPattern)];
  const taxRemainder = taxesText.replace(taxPattern, "").trim();
  const taxes = totalMatch && !taxRemainder ? taxMatches.reduce((sum, match) => sum + cents(match[1]), 0) : null;
  const subtotal = subtotalMatch ? cents(subtotalMatch[1]) : null;
  const taxTotal = subtotal !== null && taxes !== null ? subtotal + taxes : null;
  const afterTotal = totalMatch ? afterSubtotal.slice(totalMatch.index + totalMatch[0].length) : "";
  const dueMatch = new RegExp("Montant\\s+d[ûu]\\s+" + amount + "\\s*\\$", "i").exec(afterTotal);
  const paymentText = dueMatch ? afterTotal.slice(0, dueMatch.index) : afterTotal;
  const paymentPattern = new RegExp("Pay[ée]\\s+le\\s+\\d{4}-\\d{2}-\\d{2}\\s+" + amount + "\\s*\\$", "gi");
  const payments = [...paymentText.matchAll(paymentPattern)];
  const paymentRemainder = paymentText.replace(paymentPattern, "").trim();
  const paid = dueMatch && !paymentRemainder ? payments.reduce((sum, match) => sum + cents(match[1]), 0) : null;
  const due = dueMatch ? cents(dueMatch[1]) : null;
  const paymentTotal = paid !== null && due !== null ? paid + due : null;
  const checks = [lineTotal, taxTotal, paymentTotal];
  const status = declared !== null && checks.some(value => value !== null && value !== declared) ? "difference" :
    declared !== null && checks.every(value => value !== null) ? "ok" : "unknown";
  return { declared, lineTotal, subtotal, taxes, taxTotal, paid, due, paymentTotal, status, recognized, count: blocks.length };
}


export async function readPayrollPdf(file: File): Promise<string> {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
      const doc = await pdfjs.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
      }).promise;
      let text = "";
      for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
        const content = await (await doc.getPage(pageNo)).getTextContent();
        text +=
          (content.items as Array<{ str?: string }>)
            .map((item) => item.str || "")
            .join(" ") + "\n";
      }
      return text;
}

export function parsePayrollText(text: string, fileName: string): PayStatement {
const rows: PayRow[] = [
        ...extractCardPayrollRows(text),
        ...extractAdaptedPayrollRows(text),
      ];
      for (const coupon of extractCouponPayrollRows(text))
        rows.push({
          key:
            coupon.couponNumber ||
            coupon.couponAccount ||
            `Coupon-${coupon.date}`,
          type: "taxi",
          date: coupon.date,
          amount: coupon.amount,
          tip: coupon.tip,
          paymentKind: "coupon",
          couponNumber: coupon.couponNumber,
          couponAccount: coupon.couponAccount,
        });
      if (!rows.length) throw new Error("Aucune course reconnue");
      const valueAfter = (label: RegExp) => {
        const found = text.match(label);
        return found
          ? Number(found[1].replace(/\s/g, "").replace(",", "."))
          : 0;
      };
      const billId = text.match(/Facture fournisseur\s+(BILL\d+)/i)?.[1];
      if (!billId) throw new Error("Numéro BILL introuvable");
      const invoiceDate =
        text.match(
          /Date de la facture[\s\S]{0,180}?(\d{4}-\d{2}-\d{2})/i,
        )?.[1] || "";
      const transfers = extractPayrollTransfers(text);
      const paymentSummary = summarizePayrollTransfers(transfers);
      const dates = getPayrollCourseDates(rows);
      const statement: PayStatement = {
        id: billId,
        fileName,
        importedAt: new Date().toISOString(),
        invoiceDate,
        periodStart: dates[0] || "",
        periodEnd: dates[dates.length - 1] || "",
        subtotal: valueAfter(/Sous-total\s+([\d\s]+,\d{2})\s*\$/i),
        total: valueAfter(/(?:^|\s)Total\s+([\d\s]+,\d{2})\s*\$/im),
        paidDate: paymentSummary.paidDate,
        paidAmount: paymentSummary.paidAmount,
        payments: transfers,
        amountDue: valueAfter(/Montant dû\s+([\d\s]+,\d{2})\s*\$/i),
        rows,
        rawText: text,
      };

    return statement;
  }
