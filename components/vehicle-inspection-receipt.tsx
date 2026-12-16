"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  const pad = 15;
  const usable = pixels - 2 * pad;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Impossible de créer l’image du reçu.");

  function fontFor(kind?: ReceiptLine["kind"]) {
    if (kind === "title") return "bold 25px Arial, sans-serif";
    if (kind === "heading") return "bold 23px Arial, sans-serif";
    if (kind === "bold") return "bold 22px Arial, sans-serif";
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
      lineHeight: line.kind === "title" ? 34 : line.kind === "small" ? 25 : 30,
      gap: line.kind === "heading" ? 11 : line.kind === "rule" ? 13 : 6,
    };
  });
  const height = Math.max(100, Math.ceil(
    pad * 2 + blocks.reduce((sum, block) =>
      sum + (block.kind === "rule" ? 16 : block.wrapped.length * block.lineHeight) + block.gap, 0),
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
      y += 12 + block.gap;
      continue;
    }
    context.font = block.font;
    context.fillStyle = "#000";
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
  const [message, setMessage] = useState("");
  const [nativePrinter, setNativePrinter] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [practiLink, setPractiLink] = useState<{ url: string; expiresAt: number } | null>(null);
  const [preparingPracti, setPreparingPracti] = useState(false);
  const requested = useRef(false);
  const jobId = useRef<string | null>(null);
  const lines = useMemo(() => printableLines(record), [record]);
  const close = useCallback(() => onClose(), [onClose]);

  useEffect(() => {
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = oldOverflow;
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
      const file = dataUrlToFile(receiptImage(lines, paper), "ticket.png");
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
      const dataUrl = receiptImage(lines, paper);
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
              <p>Ticket thermique Bisofice · format reçu</p>
            </div>
            <button type="button" onClick={close} aria-label="Fermer l’aperçu" className="inspection-receipt-close">×</button>
          </header>
          <div className="inspection-receipt-controls">
            <label>
              Largeur du rouleau
              <select value={paper} onChange={(event) => { setPaper(event.target.value as ReceiptWidth); setPractiLink(null); }} disabled={preparingPracti}>
                <option value="58">58 mm — Bisofice (recommandé)</option>
                <option value="80">80 mm — autre imprimante</option>
              </select>
            </label>
            <p>{nativePrinter
              ? "La version iPhone envoie directement le ticket ESC/POS en Bluetooth BLE à la Bisofice MPT-II. Gardez l’imprimante allumée et déconnectez-la de nRF Connect."
              : "Sur iPhone, utilisez PractiPrint pour la MPT-II lorsque le relais HTTPS est activé. AirPrint et le partage d’image restent disponibles."}</p>
          </div>
          <div className={"inspection-receipt-preview receipt-width-" + paper}>
            <ReceiptPaper lines={lines} />
          </div>
          {message && <p className="inspection-receipt-message" role="status">{message}</p>}
          <div className="inspection-receipt-buttons">
            {nativePrinter ? (
              <button type="button" className="inspection-receipt-share" onClick={printDirectly} disabled={printing}>
                {printing ? "Envoi en cours…" : "Imprimer directement (MPT-II)"}
              </button>
            ) : (
              <>
                <button type="button" className="inspection-receipt-share" disabled={preparingPracti} onClick={practiLink ? openPractiPrint : preparePractiPrint}>
                  {preparingPracti ? "Préparation…" : practiLink ? "Ouvrir PractiPrint" : "Imprimer avec PractiPrint"}
                </button>
                <button type="button" className="inspection-receipt-native" onClick={() => window.print()}>
                  Imprimer (AirPrint)
                </button>
                <button type="button" className="inspection-receipt-share" onClick={shareImage}>
                  Partager le ticket en image
                </button>
              </>
            )}
          </div>
        </section>
      </div>
      <div className={"inspection-receipt-print-area receipt-width-" + paper}>
        <ReceiptPaper lines={lines} />
      </div>
    </>
  );
}
