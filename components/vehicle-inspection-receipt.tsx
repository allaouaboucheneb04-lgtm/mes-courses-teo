"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import InspectionPrintDocument from "@/components/inspection-print-document";
import type { VehicleInspection } from "@/lib/vehicle-inspection";
import { printableLines, type InspectionReceiptLine as ReceiptLine } from "@/lib/vehicle-inspection-report";
import { auth } from "@/app/firebase";
export { printableLines } from "@/lib/vehicle-inspection-report";

type ReceiptWidth = "58" | "80";

function ReceiptPaper({ lines }: { lines: ReceiptLine[] }) {
  return (
    <div className="inspection-receipt-paper">
      {lines.map((line, index) =>
        line.kind === "rule"
          ? <hr key={index} />
          : <p key={index} className={"inspection-receipt-line " + (line.kind || "text")}>{line.text}</p>,
      )}
    </div>
  );
}

function receiptImage(lines: ReceiptLine[], width: ReceiptWidth): string {
  // 203 dpi / 8 dots per mm. 58 mm rolls typically print within 48 mm.
  const pixels = width === "58" ? 384 : 576;
  const pad = 12;
  const usable = pixels - 2 * pad;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Impossible de créer l’image du reçu.");

  function fontFor(kind?: ReceiptLine["kind"]) {
    if (kind === "title") return "bold 26px Arial, sans-serif";
    if (kind === "heading") return "bold 21px Arial, sans-serif";
    if (kind === "bold") return "bold 21px Arial, sans-serif";
    if (kind === "subtitle" || kind === "small") return "18px Arial, sans-serif";
    return "21px Arial, sans-serif";
  }
  function wrappedText(text: string, font: string) {
    context!.font = font;
    const result: string[] = [];
    const words = text.split(/\s+/).filter(Boolean);
    let current = "";
    const addWord = (word: string) => {
      // Long plates/identifiers must not be cut off on narrow rolls.
      let remainder = word;
      while (remainder && context!.measureText(remainder).width > usable) {
        let count = 1;
        while (count < remainder.length && context!.measureText(remainder.slice(0, count + 1)).width <= usable) count++;
        const part = remainder.slice(0, count);
        result.push(part);
        remainder = remainder.slice(count);
      }
      return remainder;
    };
    for (const word of words) {
      const next = current ? current + " " + word : word;
      if (context!.measureText(next).width <= usable) {
        current = next;
      } else {
        if (current) result.push(current);
        current = addWord(word);
      }
    }
    if (current) result.push(current);
    return result.length ? result : [""];
  }
  const blocks = lines.map((line) => {
    const font = fontFor(line.kind);
    return {
      ...line,
      font,
      wrapped: line.kind === "rule" ? [] : wrappedText(line.text, font),
      lineHeight: line.kind === "title" ? 31 : line.kind === "small" || line.kind === "subtitle" ? 23 : 26,
      gap: line.kind === "heading" ? 7 : line.kind === "rule" ? 4 : 2,
    };
  });
  const height = Math.max(100, Math.ceil(
    pad * 2 + blocks.reduce((sum, block) =>
      sum + (block.kind === "rule" ? 10 : block.wrapped.length * block.lineHeight + (block.kind === "heading" ? 7 : 0)) + block.gap, 0),
  ));
  // Keep the image within mobile browser canvas size limits.
  if (height > 12000) throw new Error("Le ticket est trop long. Raccourcissez les remarques.");
  canvas.width = pixels;
  canvas.height = height;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, pixels, height);
  context.fillStyle = "#000";
  context.textBaseline = "top";
  let y = pad;
  for (const block of blocks) {
    if (block.kind === "rule") {
      y += 4;
      context.strokeStyle = "#000";
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(pad, y);
      context.lineTo(pixels - pad, y);
      context.stroke();
      y += 6 + block.gap;
      continue;
    }
    context.font = block.font;
    context.fillStyle = "#000";
    if (block.kind === "heading") {
      y += 7;
      context.fillRect(pad, y - 5, usable, 2);
    }
    for (const row of block.wrapped) {
      if (block.kind === "title" || block.kind === "subtitle") {
        context.textAlign = "center";
        context.fillText(row, pixels / 2, y);
      } else {
        context.textAlign = "left";
        context.fillText(row, pad, y);
      }
      y += block.lineHeight;
    }
    y += block.gap;
  }
  return canvas.toDataURL("image/png");
}

function dataUrlToFile(dataUrl: string, name: string) {
  const encoded = dataUrl.split(",")[1];
  const binary = atob(encoded);
  const data = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) data[index] = binary.charCodeAt(index);
  return new File([data], name, { type: "image/png" });
}

export default function VehicleInspectionReceipt({
  record,
  onClose,
  autoPrint = false,
}: {
  record: VehicleInspection;
  onClose: () => void;
  autoPrint?: boolean;
}) {
  const [paper, setPaper] = useState<ReceiptWidth>("58");
  const [documentMode, setDocumentMode] = useState(!autoPrint);
  const [portalReady, setPortalReady] = useState(false);
  const [message, setMessage] = useState("");
  const [nativePrinter, setNativePrinter] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [practiLink, setPractiLink] = useState<{ url: string; expiresAt: number } | null>(null);
  const [preparingPracti, setPreparingPracti] = useState(false);
  const [preview, setPreview] = useState<{ url: string; width: ReceiptWidth; lines: ReceiptLine[] } | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [zoomed, setZoomed] = useState(false);
  const [relayConfigured, setRelayConfigured] = useState<boolean | null>(null);
  const requested = useRef(false);
  const jobId = useRef<string | null>(null);
  const lines = useMemo(() => printableLines(record), [record]);
  const close = useCallback(() => onClose(), [onClose]);
  const currentPreview = preview?.width === paper && preview.lines === lines ? preview.url : null;

  useEffect(() => {
    try {
      setPreview({ url: receiptImage(lines, paper), width: paper, lines });
      setPreviewError("");
    } catch (error) {
      setPreview(null);
      setPreviewError(error instanceof Error ? error.message : "Aperçu image indisponible.");
    }
  }, [lines, paper]);

  useEffect(() => {
    let active = true;
    fetch((process.env.NEXT_PUBLIC_BASE_PATH || "") + "/practiprint-config.json", { cache: "no-store" })
      .then(response => response.ok ? response.json() : Promise.reject())
      .then(config => { if (active) setRelayConfigured(typeof config.relayUrl === "string" && config.relayUrl.startsWith("https://")); })
      .catch(() => { if (active) setRelayConfigured(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    setPortalReady(true);
    document.body.classList.add("inspection-print-open");
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = oldOverflow;
      document.body.classList.remove("inspection-print-open");
      document.removeEventListener("keydown", onKey);
    };
  }, [close]);


  // Only the signed iOS wrapper adds this message handler. Safari / PWA does not.
  useEffect(() => {
    setNativePrinter(Boolean(
      (window as Window & { webkit?: { messageHandlers?: { teoPrinter?: { postMessage: (data: unknown) => void } } } })
        .webkit?.messageHandlers?.teoPrinter,
    ));
  }, []);

  const printDirectly = useCallback(() => {
    const handler = (window as Window & {
      webkit?: { messageHandlers?: { teoPrinter?: { postMessage: (data: unknown) => void } } }
    }).webkit?.messageHandlers?.teoPrinter;
    if (!handler || printing) return;
    const id = crypto.randomUUID();
    jobId.current = id;
    setPrinting(true);
    setMessage("Connexion à la Bisofice MPT-II et envoi du ticket…");
    try {
      handler.postMessage({
        type: "print",
        jobId: id,
        lines,
      });
    } catch {
      setPrinting(false);
      setMessage("Impossible de joindre le module Bluetooth de l'application iPhone.");
    }
  }, [lines, printing]);

  useEffect(() => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<{ jobId: string; ok: boolean; message: string }>).detail;
      if (!detail || detail.jobId !== jobId.current) return;
      setPrinting(false);
      setMessage(detail.ok ? "Commande transmise à la MPT-II. Vérifiez que le ticket est sorti." : detail.message);
    };
    window.addEventListener("teo-native-print-result", listener);
    return () => window.removeEventListener("teo-native-print-result", listener);
  }, []);

  useEffect(() => {
    if (!nativePrinter || !autoPrint || requested.current) return;
    requested.current = true;
    printDirectly();
  }, [nativePrinter, autoPrint, printDirectly]);

  const preparePractiPrint = async () => {
    if (preparingPracti) return;
    setPreparingPracti(true);
    setMessage("Préparation du ticket PractiPrint…");
    setPractiLink(null);
    try {
      const config = await fetch((process.env.NEXT_PUBLIC_BASE_PATH || "") + "/practiprint-config.json", { cache: "no-store" });
      if (!config.ok) throw new Error("Configuration PractiPrint introuvable.");
      const { relayUrl } = await config.json();
      if (!relayUrl) throw new Error("Le relais HTTPS PractiPrint n’est pas encore activé. Utilisez le partage d’image en attendant.");
      const relay = new URL(relayUrl);
      if (relay.protocol !== "https:" || relay.username || relay.password || relay.pathname !== "/" || relay.search || relay.hash) throw new Error("Adresse du relais invalide.");
      const current = auth.currentUser;
      if (!current) throw new Error("Reconnectez-vous à Mes Courses Téo.");
      const file = dataUrlToFile(currentPreview || receiptImage(lines, paper), "ticket.png");
      const response = await fetch(new URL("/jobs", relay), {
        method: "POST",
        headers: { Authorization: "Bearer " + await current.getIdToken(), "Content-Type": "image/png" },
        body: file, cache: "no-store",
      });
      if (!response.ok) throw new Error("Le relais d’impression est indisponible. Vérifiez sa configuration.");
      const result = await response.json();
      const image = new URL(result.imageUrl);
      if (image.origin !== relay.origin || !/^\/print\/[a-f0-9-]{68}\.png$/.test(image.pathname) || image.search || image.hash) throw new Error("Lien d’impression invalide.");
      const url = "practiprint://print?url=" + encodeURIComponent(image.href) + "&format=" + paper;
      setPractiLink({ url, expiresAt: Date.now() + 9 * 60 * 1000 });
      setMessage("Ticket prêt. Appuyez sur Ouvrir PractiPrint pour l’envoyer à votre imprimante.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Préparation PractiPrint impossible.");
    } finally { setPreparingPracti(false); }
  };

  const openPractiPrint = () => {
    if (!practiLink || Date.now() >= practiLink.expiresAt) {
      setPractiLink(null);
      setMessage("Lien expiré. Préparez à nouveau le ticket.");
      return;
    }
    window.location.href = practiLink.url;
  };

  const shareImage = () => {
    setMessage("");
    try {
      const dataUrl = currentPreview || receiptImage(lines, paper);
      const file = dataUrlToFile(
        dataUrl,
        "verification-" + record.date + "-" + record.plate.replace(/[^a-zA-Z0-9-]/g, "") + ".png",
      );
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        void navigator.share({
          title: "Vérification sommaire du véhicule",
          files: [file],
        }).catch((error) => {
          if (error?.name !== "AbortError") setMessage("Le partage a échoué. Essayez de sauvegarder l’image.");
        });
      } else {
        const link = document.createElement("a");
        link.href = dataUrl;
        link.download = file.name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setMessage("Image créée. Ouvrez-la avec l’application d’impression Bluetooth de votre imprimante.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Impossible de générer le ticket.");
    }
  };

  return (
    <>
      <div className="inspection-receipt-modal" role="presentation">
        <div className="inspection-receipt-backdrop" onClick={close} />
        <section className="inspection-receipt-panel" role="dialog" aria-modal="true" aria-labelledby="inspection-receipt-title">
          <header className="inspection-receipt-header">
            <div>
              <h3 id="inspection-receipt-title">Imprimer la vérification</h3>
              <p>{record.plate} · {record.date} · {record.time}</p>
            </div>
            <button type="button" onClick={close} aria-label="Fermer l’aperçu" className="inspection-receipt-close">×</button>
          </header>
          <div className="inspection-receipt-controls">
            <div className="inspection-print-mode" role="group" aria-label="Format d’impression">
              <button type="button" aria-pressed={documentMode} disabled={printing || preparingPracti} onClick={() => { setDocumentMode(true); setZoomed(false); }}>PDF / feuille</button>
              <button type="button" aria-pressed={!documentMode} disabled={printing || preparingPracti} onClick={() => { setDocumentMode(false); setZoomed(false); }}>Ticket thermique</button>
            </div>
            {!documentMode && <><div className="inspection-receipt-options">
              <div className="inspection-receipt-printer">
                <strong>Bisofice MPT-II</strong>
                <small>Rapport complet · noir et blanc</small>
              </div>
              <div role="group" aria-label="Largeur du rouleau" className="inspection-receipt-widths">
                {(["58", "80"] as const).map(width => <button key={width} type="button"
                  aria-pressed={paper === width} disabled={preparingPracti || printing}
                  onClick={() => { setPaper(width); setPractiLink(null); setZoomed(false); }}>{width} mm</button>)}
              </div>
            </div>
            <div className="inspection-receipt-preview-bar">
              <span>{paper} mm · {paper === "58" ? "384" : "576"} pixels utiles</span>
              <button type="button" aria-pressed={zoomed} onClick={() => setZoomed(value => !value)}>{zoomed ? "Réduire" : "Agrandir"}</button>
            </div></>}
            {documentMode && <p className="inspection-document-format">Format pleine page · Lettre (Canada) ou A4 selon l’imprimante. Le PDF est généré par le menu d’impression.</p>}
          </div>
          {documentMode ? <div className="inspection-receipt-preview inspection-document-preview"><InspectionPrintDocument record={record} /></div> : <div className={"inspection-receipt-preview receipt-width-" + paper + (zoomed ? " is-zoomed" : "")}>
            {currentPreview ? <img className="inspection-receipt-raster" src={currentPreview} alt="Aperçu du rapport complet de vérification sommaire. Les détails sont disponibles dans le rapport textuel." /> : <>
              {previewError && <p role="status">{previewError}</p>}
              <ReceiptPaper lines={lines} />
            </>}
          </div>}
          {message && <p className="inspection-receipt-message" role="status">{message}</p>}
          <div className="inspection-receipt-buttons">
            {documentMode ? <>
              <button type="button" className="inspection-receipt-primary" onClick={() => window.print()}>Imprimer / enregistrer en PDF</button>
              <small className="inspection-receipt-relay-note">Sur iPhone, ouvrez l’aperçu dans le menu d’impression puis utilisez Partager pour enregistrer le PDF dans Fichiers.</small>
            </> : nativePrinter ? (
              <button type="button" className="inspection-receipt-share" onClick={printDirectly} disabled={printing}>
                {printing ? "Envoi en cours…" : "Imprimer directement (MPT-II)"}
              </button>
            ) : (
              <>
                <aside className="inspection-practiprint-install" aria-label="Installer PractiPrint sur iPhone">
                  <strong>Impression Bluetooth sur iPhone / iPad</strong>
                  <p>Installez PractiPrint gratuitement depuis l’App Store, activez le Bluetooth et choisissez votre imprimante compatible. Si l’application est déjà installée, passez directement à l’impression.</p>
                  <a href="https://apps.apple.com/app/id6801409450" target="_blank" rel="noopener noreferrer">Télécharger PractiPrint sur l’App Store</a>
                  <small>Application externe · iOS / iPadOS 17 ou version ultérieure. Le transfert direct nécessite un relais HTTPS actif.</small>
                </aside>
                <button type="button" className="inspection-receipt-primary" disabled={preparingPracti || relayConfigured !== true} onClick={practiLink ? openPractiPrint : preparePractiPrint}>
                  {preparingPracti ? "Préparation…" : practiLink ? "Ouvrir PractiPrint" : "Imprimer avec PractiPrint"}
                </button>
                {relayConfigured !== true && <small className="inspection-receipt-relay-note">{relayConfigured === null ? "Vérification de PractiPrint…" : "PractiPrint : relais HTTPS non activé. Le partage reste disponible."}</small>}
                <button type="button" className="inspection-receipt-native" onClick={() => window.print()}>
                  Imprimer (AirPrint)
                </button>
                <button type="button" className="inspection-receipt-native" onClick={shareImage}>
                  Partager le ticket en image
                </button>
              </>
            )}
          </div>
        </section>
      </div>
      {portalReady && createPortal(<div className={"inspection-receipt-print-area " + (documentMode ? "inspection-full-page-print" : "receipt-width-" + paper)}>
        {documentMode ? <InspectionPrintDocument record={record} /> : <ReceiptPaper lines={lines} />}
      </div>, document.body)}
    </>
  );
}
