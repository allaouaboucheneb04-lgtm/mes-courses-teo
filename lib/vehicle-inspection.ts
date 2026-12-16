export type OfficialCheckStatus = "conforme" | "defaut" | "na";
export type OfficialCheck = { status?: OfficialCheckStatus; observation: string };
export type OfficialNotice = { ownerName: string; attestation: string; date: string; driverSignature: string; signatureDate: string; transmission: string; transmissionDate: string };

export const OFFICIAL_CHECKS = [
  { key: "qc-1", number: "1", label: "Niveau du liquide de freinage" },
  { key: "qc-2", number: "2", label: "Frein de stationnement" },
  { key: "qc-3", number: "3", label: "Phares et feux" },
  { key: "qc-4", number: "4", label: "Pneus" },
  { key: "qc-5", number: "5", label: "Valves des pneus" },
  { key: "qc-6", number: "6", label: "Essuie-glaces et lave-glace" },
  { key: "qc-7", number: "7", label: "Rétroviseurs" },
  { key: "qc-8", number: "8", label: "Voyants lumineux au tableau de bord" },
  { key: "qc-9", number: "9", label: "Rallonge de la ceinture" },
  { key: "qc-10", number: "10", label: "Lanternon (si équipé)" },
  { key: "qc-11", number: "11", label: "Système de géolocalisation" },
  { key: "qc-12", number: "12", label: "État de la charge (électrique seulement)" },
  { key: "qc-13a", number: "13", label: "Rampe ou plate-forme élévatrice (automobile adaptée)" },
  { key: "qc-13b", number: "13", label: "Dispositif d’immobilisation (automobile adaptée)" },
] as const;
export const optionalOfficialCheck = (key: string) => ["qc-10", "qc-12", "qc-13a", "qc-13b"].includes(key);
export const officialStatusLabel = (status?: OfficialCheckStatus) => status === "conforme" ? "✔ Conforme" : status === "defaut" ? "✖ Non conforme" : status === "na" ? "S/O Sans objet" : "Non renseigné";

export type VehicleCondition = "" | "propre" | "a-nettoyer";
export type VehicleInspection = {
  id: string;
  date: string;
  time: string;
  driverName: string;
  permitNumber: string;
  plate: string;
  odometer: string;
  governmentAccessory: string;
  batteryPercent: string;
  defects: string[];
  officialChecks?: Record<string, OfficialCheck>;
  officialNotice?: OfficialNotice;
  defectDescription: string;
  exteriorDamage: string;
  interiorDamage: string;
  exteriorCondition: VehicleCondition;
  interiorCondition: VehicleCondition;
  missingEquipment: string;
  signature: string;
  confirmed: boolean;
  createdAt: string;
  updatedAt: string;
};

export type InspectionDraft = Omit<VehicleInspection, "id" | "createdAt" | "updatedAt">;

export type InspectionGroup = {
  title: string;
  checks: { key: string; label: string }[];
};

// Les cases cochées signalent une anomalie constatée, comme sur la feuille papier.
export const INSPECTION_GROUPS: InspectionGroup[] = [
  {
    title: "Éclairage et visibilité",
    checks: [
      { key: "headlight-left", label: "Phare avant gauche" },
      { key: "headlight-right", label: "Phare avant droit" },
      { key: "lights-front-left", label: "Feux avant gauches" },
      { key: "lights-front-right", label: "Feux avant droits" },
      { key: "lights-rear-left", label: "Feux arrière gauches" },
      { key: "lights-rear-right", label: "Feux arrière droits" },
      { key: "brake-lights-left", label: "Feux de freinage / arrière gauches" },
      { key: "brake-lights-right", label: "Feux de freinage / arrière droits" },
      { key: "license-light", label: "Éclairage de la plaque d’immatriculation" },
      { key: "wipers", label: "Essuie-glaces" },
      { key: "washer-fluid", label: "Niveau du liquide lave-glaces" },
      { key: "mirror-left", label: "Rétroviseur gauche" },
      { key: "mirror-right", label: "Rétroviseur droit" },
      { key: "dashboard-lamps", label: "Voyants lumineux au tableau de bord" },
    ],
  },
  {
    title: "Pneus et freinage",
    checks: [
      { key: "front-tire-left", label: "Pneu avant gauche" },
      { key: "front-tire-right", label: "Pneu avant droit" },
      { key: "rear-tire-left", label: "Pneu arrière gauche" },
      { key: "rear-tire-right", label: "Pneu arrière droit" },
      { key: "valve-front-left", label: "Valve du pneu avant gauche" },
      { key: "valve-front-right", label: "Valve du pneu avant droit" },
      { key: "valve-rear-left", label: "Valve du pneu arrière gauche" },
      { key: "valve-rear-right", label: "Valve du pneu arrière droit" },
      { key: "brake-fluid", label: "Niveau du liquide de frein" },
      { key: "parking-brake", label: "Frein de stationnement" },
    ],
  },
  {
    title: "Sécurité et équipements",
    checks: [
      { key: "horn", label: "Klaxon" },
      { key: "seatbelt-extension", label: "Rallonge de ceinture" },
      { key: "taxi-roof-light", label: "Lanternon / enseigne taxi" },
      { key: "gps", label: "Système de géolocalisation (si vérification prévue)" },
      { key: "immobilizer", label: "Dispositif d’immobilisation" },
      { key: "accessible-ramp", label: "Rampe / plate-forme et ancrages (si applicable)" },
    ],
  },
];

export const inspectionDefectLabels = Object.fromEntries(
  [...INSPECTION_GROUPS.flatMap((group) =>
    group.checks.map((check) => [check.key, check.label] as const),
  ), ...OFFICIAL_CHECKS.map(check => [check.key, check.label] as const)],
) as Record<string, string>;

export const inspectionIssues = (inspection: Pick<
  VehicleInspection,
  "defects" | "exteriorDamage" | "interiorDamage" | "exteriorCondition" | "interiorCondition" | "missingEquipment"
>) =>
  (Array.isArray(inspection.defects) ? inspection.defects.length : 0) +
  Number(Boolean(inspection.exteriorDamage?.trim())) +
  Number(Boolean(inspection.interiorDamage?.trim())) +
  Number(inspection.exteriorCondition === "a-nettoyer") +
  Number(inspection.interiorCondition === "a-nettoyer") +
  Number(Boolean(inspection.missingEquipment?.trim()));

export function newInspectionDraft(driverName = "", date = "", time = ""): InspectionDraft {
  return {
    date, time, driverName, permitNumber: "", plate: "", odometer: "",
    governmentAccessory: "", batteryPercent: "", defects: [], officialChecks: {},
    officialNotice: { ownerName: "", attestation: "", date: "", driverSignature: "", signatureDate: "", transmission: "", transmissionDate: "" },
    defectDescription: "", exteriorDamage: "", interiorDamage: "",
    exteriorCondition: "", interiorCondition: "", missingEquipment: "",
    signature: "", confirmed: false,
  };
}

export function validateInspection(draft: InspectionDraft): string | null {
  if (!draft.driverName.trim()) return "Indiquez le nom du chauffeur.";
  if (!draft.permitNumber.trim()) return "Indiquez le numéro de permis du chauffeur de taxi.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || !Number.isFinite(Date.parse(draft.date + "T12:00:00"))) return "Indiquez une date valide.";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time)) return "Indiquez l’heure de vérification.";
  if (!draft.plate.trim()) return "Indiquez l’immatriculation du véhicule.";
  if (!/^\d{1,7}$/.test(draft.odometer) || Number(draft.odometer) < 0) return "Indiquez un odomètre valide en kilomètres.";
  if (draft.batteryPercent && (!/^\d{1,3}$/.test(draft.batteryPercent) || Number(draft.batteryPercent) > 100)) return "La batterie doit être entre 0 et 100 %.";
  if (draft.officialChecks) {
    for (const check of OFFICIAL_CHECKS) {
      const entry = draft.officialChecks[check.key];
      if (!entry?.status || !["conforme", "defaut", "na"].includes(entry.status) || (entry.status === "na" && !optionalOfficialCheck(check.key))) return "Renseignez : " + check.label + ".";
      if (entry.status === "defaut" && !entry.observation.trim()) return "Décrivez le défaut : " + check.label + ".";
    }
    const charge = draft.officialChecks["qc-12"].status;
    if (charge !== "na" && !draft.batteryPercent) return "Indiquez la charge du véhicule électrique.";
    if (charge === "na" && draft.batteryPercent) return "La charge de batterie est renseignée : vérifiez l’applicabilité du point 12.";
    if ((draft.officialChecks["qc-13a"].status === "na") !== (draft.officialChecks["qc-13b"].status === "na")) return "Précisez les deux points pour l’automobile adaptée.";
  } else if (draft.defects.length > 0 && !draft.defectDescription.trim()) return "Décrivez les défectuosités cochées.";
  if (!draft.exteriorCondition || !draft.interiorCondition) return "Précisez la propreté intérieure et extérieure.";
  if (!draft.signature.trim()) return "Saisissez le nom du chauffeur en guise de signature.";
  if (!draft.confirmed) return "Confirmez avoir procédé à la vérification.";
  return null;
}