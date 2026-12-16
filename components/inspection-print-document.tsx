import { INSPECTION_GROUPS, OFFICIAL_CHECKS, officialStatusLabel, type VehicleInspection } from "@/lib/vehicle-inspection";

const value = (text?: string) => text?.trim() || "Non renseigné";
const condition = (text?: string) => text === "propre" ? "Propre" : text === "a-nettoyer" ? "À nettoyer" : "Non renseigné";

export default function InspectionPrintDocument({ record }: { record: VehicleInspection }) {
  const official = record.officialChecks;
  const defects = new Set(record.defects ?? []);
  const rows = official ? OFFICIAL_CHECKS.map(check => ({
    key: check.key, number: check.number, label: check.label,
    status: officialStatusLabel(official[check.key]?.status),
    observation: official[check.key]?.observation || "",
    flagged: official[check.key]?.status === "defaut",
  })) : INSPECTION_GROUPS.flatMap(group => group.checks.map(check => ({
    key: check.key, number: "", label: check.label,
    status: defects.has(check.key) ? "Anomalie" : "Non cochée",
    observation: "", flagged: defects.has(check.key),
  })));
  const unknown = official ? [] : [...defects].filter(key => !rows.some(row => row.key === key));
  const flagged = rows.filter(row => row.flagged);
  const notice = record.officialNotice;
  const facts = [
    ["Date", record.date], ["Heure", record.time], ["Plaque d’immatriculation", record.plate],
    ["Chauffeur", record.driverName], ["Permis du chauffeur", record.permitNumber],
    ["Accessoire gouvernemental", record.governmentAccessory],
  ];
  const observations = [
    ["Propreté extérieure", condition(record.exteriorCondition)],
    ["Propreté intérieure", condition(record.interiorCondition)],
    ["Dommages extérieurs", record.exteriorDamage], ["Dommages intérieurs", record.interiorDamage],
    ["Équipement manquant ou endommagé", record.missingEquipment],
    ["Observations générales", record.defectDescription],
  ];
  return <article className="inspection-document">
    <header className="inspection-document-header">
      <div className="inspection-document-brand">MES COURSES TÉO <span>· RAPPORT NUMÉRIQUE</span></div>
      <h1>Rapport de vérification sommaire</h1>
      <p>Transport rémunéré de personnes par automobile · Article 55</p>
      <p className="inspection-document-reference">{value(record.date)} · {value(record.time)} | Véhicule : {value(record.plate)}</p>
    </header>
    <section>
      <h2>Partie A — Identification</h2>
      <dl className="inspection-document-facts">{facts.map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{value(text)}</dd></div>)}</dl>
    </section>
    <section>
      <h2>Partie B — Vérification</h2>
      <dl className="inspection-document-facts inspection-document-metrics">
        <div><dt>Odomètre</dt><dd>{record.odometer ? record.odometer + " km" : "Non renseigné"}</dd></div>
        <div><dt>Charge électrique</dt><dd>{record.batteryPercent ? record.batteryPercent + " %" : official?.["qc-12"]?.status === "na" ? "Sans objet" : "Non renseignée"}</dd></div>
      </dl>
      {!official && <p className="inspection-document-note">Ancienne grille : une case non cochée ne confirme pas la conformité.</p>}
      <table className="inspection-document-table">
        <colgroup><col className="inspection-doc-number"/><col className="inspection-doc-element"/><col className="inspection-doc-status"/><col/></colgroup>
        <thead><tr><th scope="col">N°</th><th scope="col">Élément vérifié</th><th scope="col">Résultat</th><th scope="col">Observation ou action réalisée</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.key}><td>{row.number || "—"}</td><td>{row.label}</td><td className={row.flagged ? "inspection-doc-defect" : ""}>{row.status}</td><td>{row.observation || "—"}</td></tr>)}
        {unknown.map(key => <tr key={key}><td>—</td><td>{key}</td><td className="inspection-doc-defect">Anomalie</td><td>—</td></tr>)}</tbody>
      </table>
    </section>
    <section>
      <h2>Observations et état du véhicule</h2>
      <dl className="inspection-document-facts inspection-document-observations">{observations.map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{value(text)}</dd></div>)}</dl>
    </section>
    <section className="inspection-document-signature">
      <h2>Confirmation du chauffeur</h2>
      <dl className="inspection-document-facts inspection-document-metrics"><div><dt>Vérification confirmée</dt><dd>{record.confirmed ? "Oui" : "Non"}</dd></div><div><dt>Signature saisie</dt><dd>{value(record.signature)}</dd></div></dl>
    </section>
    {official && flagged.length > 0 && <section className="inspection-document-notice">
      <h2>Avis de défectuosité mécanique — Article 59</h2>
      <ul>{flagged.map(row => <li key={row.key}><strong>{row.number} · {row.label} :</strong> {value(row.observation)}</li>)}</ul>
      <dl className="inspection-document-facts">
        {[
          ["Date de l’avis", notice?.date], ["Plaque", record.plate], ["Propriétaire", notice?.ownerName],
          ["N° d’attestation", notice?.attestation], ["Signature du chauffeur", notice?.driverSignature],
          ["Date de signature", notice?.signatureDate], ["Référence de la preuve de transmission", notice?.transmission],
          ["Date de transmission", notice?.transmissionDate],
        ].map(([label, text]) => <div key={label}><dt>{label}</dt><dd>{value(text)}</dd></div>)}
      </dl>
      <p className="inspection-document-note">Conserver la preuve réelle de transmission. Aucun envoi automatique effectué par l’application.</p>
    </section>}
    <footer>Mes Courses Téo · Adaptation numérique de la grille québécoise, non émise par le gouvernement. Les résultats sont ceux déclarés par le chauffeur.</footer>
  </article>;
}
