import {
  INSPECTION_GROUPS,
  OFFICIAL_CHECKS,
  inspectionIssues,
  type VehicleInspection,
} from "./vehicle-inspection";

export type InspectionReceiptLine = {
  text: string;
  kind?: "title" | "subtitle" | "heading" | "rule" | "bold" | "small";
};

/**
 * A faithful report of the saved inspection. An unchecked box means that no
 * defect was reported for that item; it must not be presented as a certified
 * roadworthiness result.
 */
function officialPrintableLines(record: VehicleInspection): InspectionReceiptLine[] {
  const details = (value?: string) => value?.trim() || "Non renseigné";
  const condition = (value: string) => value === "propre" ? "Propre" : value === "a-nettoyer" ? "À nettoyer" : "Non précisé";
  const lines: InspectionReceiptLine[] = [
    { text: "RAPPORT DE VÉRIFICATION SOMMAIRE", kind: "title" },
    { text: "Article 55 · Grille Québec adaptée", kind: "subtitle" },
    { text: "PARTIE A : IDENTIFICATION", kind: "heading" },
    { text: "Date : " + record.date + " · " + record.time },
    { text: "Chauffeur : " + record.driverName },
    { text: "Plaque : " + record.plate, kind: "bold" },
    { text: "Permis : " + record.permitNumber },
    { text: "Accessoire gouvernemental : " + details(record.governmentAccessory) },
    { text: "PARTIE B : VÉRIFICATION", kind: "heading" },
    { text: "Odomètre : " + record.odometer + " km" },
    { text: "12 Charge : " + (record.batteryPercent ? record.batteryPercent + " %" : "Non renseignée / sans objet") },
    { text: "[✔] Conforme · [✖] Non conforme · [S/O] Sans objet · [?] Non renseigné", kind: "small" },
  ];
  const statuses = record.officialChecks || {};
  for (const check of OFFICIAL_CHECKS) {
    const entry = statuses[check.key];
    const code = entry?.status === "conforme" ? "✔" : entry?.status === "defaut" ? "✖" : entry?.status === "na" ? "S/O" : "?";
    if (check.key === "qc-13a") lines.push({ text: "AUTOMOBILE ADAPTÉE SEULEMENT", kind: "heading" });
    lines.push({ text: "[" + code + "] " + check.number + " " + check.label, kind: code === "✖" || code === "?" ? "bold" : undefined });
    if (entry?.observation?.trim()) lines.push({ text: "Obs./action : " + entry.observation.trim() });
  }
  lines.push(
    { text: "ÉTAT DU VÉHICULE", kind: "heading" },
    { text: "Propreté extérieure : " + condition(record.exteriorCondition) },
    { text: "Propreté intérieure : " + condition(record.interiorCondition) },
    { text: "Dommages extérieurs : " + details(record.exteriorDamage) },
    { text: "Dommages intérieurs : " + details(record.interiorDamage) },
    { text: "Équipement manquant : " + details(record.missingEquipment) },
    { text: "Remarques générales : " + details(record.defectDescription) },
    { text: "Vérification confirmée : " + (record.confirmed ? "Oui" : "Non") },
    { text: "Signature saisie : " + details(record.signature), kind: "bold" },
  );
  const flagged = OFFICIAL_CHECKS.filter(check => statuses[check.key]?.status === "defaut");
  if (flagged.length) {
    const notice = record.officialNotice;
    lines.push(
      { text: "AVIS DE DÉFECTUOSITÉ MÉCANIQUE", kind: "heading" },
      { text: "Article 59", kind: "small" },
      ...flagged.map(check => ({ text: check.number + " " + check.label + " : " + details(statuses[check.key]?.observation) })),
      { text: "Date de l’avis : " + details(notice?.date) },
      { text: "Plaque : " + record.plate },
      { text: "Propriétaire : " + details(notice?.ownerName) },
      { text: "Attestation : " + details(notice?.attestation) },
      { text: "Signature chauffeur : " + details(notice?.driverSignature) },
      { text: "Date de signature : " + details(notice?.signatureDate) },
      { text: "Preuve de transmission (référence déclarée) : " + details(notice?.transmission) },
      { text: "Date de transmission : " + details(notice?.transmissionDate) },
      { text: "Conserver la preuve réelle. Aucun envoi automatique.", kind: "small" },
    );
  }
  lines.push({ text: "", kind: "rule" }, { text: "Mes Courses Téo · Adaptation numérique, non émise par le gouvernement.", kind: "small" });
  return lines;
}

export function printableLines(record: VehicleInspection): InspectionReceiptLine[] {
  if (record.officialChecks) return officialPrintableLines(record);
  const defects = new Set(record.defects ?? []);
  const issueCount = inspectionIssues({
    ...record,
    defects: record.defects ?? [],
    exteriorDamage: record.exteriorDamage ?? "",
    interiorDamage: record.interiorDamage ?? "",
    missingEquipment: record.missingEquipment ?? "",
  });
  const condition = (value: string) =>
    value === "propre" ? "Propre" : value === "a-nettoyer" ? "À nettoyer" : "Non précisé";
  const details = (value: string | undefined) => value?.trim() || "Non mentionné";
  const lines: InspectionReceiptLine[] = [
    { text: "RAPPORT DE VÉRIFICATION SOMMAIRE", kind: "title" },
    { text: "Taxi · vérification avant départ", kind: "subtitle" },
    { text: "", kind: "rule" },
    { text: "Date : " + record.date },
    { text: "Heure : " + record.time },
    { text: "Chauffeur : " + record.driverName },
    { text: "Permis taxi : " + record.permitNumber },
    { text: "Plaque : " + record.plate, kind: "bold" },
    { text: "Odomètre : " + record.odometer + " km" },
    { text: "Accessoire gouvernemental : " + details(record.governmentAccessory) },
  ];
  if (record.batteryPercent) lines.push({ text: "Batterie : " + record.batteryPercent + " %" });

  lines.push(
    { text: "", kind: "rule" },
    { text: "RÉSULTAT ET DÉTAILS", kind: "heading" },
    { text: issueCount ? issueCount + " élément(s) à signaler" : "Aucune anomalie signalée", kind: "bold" },
    { text: "X = anomalie cochée ; - = aucune anomalie cochée", kind: "small" },
  );

  // Print every checkpoint, not only the flagged ones. Group names and labels
  // come from the exact inspection form the driver completed.
  for (const group of INSPECTION_GROUPS) {
    lines.push({ text: group.title.toUpperCase(), kind: "heading" });
    for (const check of group.checks) {
      lines.push({
        text: (defects.has(check.key) ? "[X] " : "[-] ") + check.label,
        kind: defects.has(check.key) ? "bold" : undefined,
      });
    }
  }
  const unknownDefects = [...defects].filter(
    key => !INSPECTION_GROUPS.some(group => group.checks.some(check => check.key === key)),
  );
  if (unknownDefects.length) {
    lines.push({ text: "AUTRES ANOMALIES ENREGISTRÉES", kind: "heading" });
    unknownDefects.forEach(key => lines.push({ text: "[X] " + key, kind: "bold" }));
  }

  lines.push(
    { text: "", kind: "rule" },
    { text: "OBSERVATIONS ET ÉTAT DU VÉHICULE", kind: "heading" },
    { text: "Description des défectuosités : " + details(record.defectDescription) },
    { text: "Propreté extérieure : " + condition(record.exteriorCondition) },
    { text: "Dommages extérieurs : " + details(record.exteriorDamage) },
    { text: "Propreté intérieure : " + condition(record.interiorCondition) },
    { text: "Dommages intérieurs : " + details(record.interiorDamage) },
    { text: "Équipement absent ou endommagé : " + details(record.missingEquipment) },
    { text: "", kind: "rule" },
    { text: "Vérification confirmée : " + (record.confirmed ? "Oui" : "Non") },
    { text: "Signature saisie : " + details(record.signature), kind: "bold" },
    { text: "", kind: "rule" },
    { text: "Mes Courses Téo · rapport numérique", kind: "small" },
    { text: "Une case non cochée ne constitue pas une certification d'état mécanique.", kind: "small" },
    { text: "Ce rapport ne remplace pas nécessairement le formulaire officiel.", kind: "small" },
  );
  return lines;
}
