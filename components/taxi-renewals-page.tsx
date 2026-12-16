"use client";
import {useState, type FormEvent} from "react";
import {Bell, CalendarDays, ChevronLeft, Plus, Pencil, Trash2} from "lucide-react";
import {DEFAULT_RENEWALS, visibleRenewals, renewalAlerts, renewalStatus, dateStamp, formatRenewalDate, type TaxiRenewal} from "@/lib/taxi-renewals";

type Props = {renewals:TaxiRenewal[]; currentDate:string; onSave:(record:TaxiRenewal)=>void; onDelete:(id:string)=>void; onBack:()=>void};

export default function TaxiRenewalsPage({renewals,currentDate,onSave,onDelete,onBack}:Props) {
  const [draft,setDraft]=useState<TaxiRenewal|null>(null);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const entries=visibleRenewals(renewals);
  const alerts=renewalAlerts(renewals,currentDate);
  const expired=alerts.filter(item=>item.level==="overdue").length;
  const unset=entries.filter(item=>!item.dueDate).length;
  const fixed=!!draft && DEFAULT_RENEWALS.some(item=>item.id===draft.id);
  const open=(entry:TaxiRenewal)=>{setDraft({...entry});setError("");setMessage("");};
  const save=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    if(!draft)return;
    if(!draft.title.trim()){setError("Indiquez le nom du rappel.");return;}
    if(dateStamp(draft.dueDate)===null){setError("Indiquez une date d’échéance valide.");return;}
    if(!Number.isInteger(draft.alertDays)||draft.alertDays<1||draft.alertDays>365){setError("Choisissez un délai de 1 à 365 jours.");return;}
    onSave({...draft,title:draft.title.trim(),note:draft.note.trim()});
    setDraft(null);setError("");setMessage("Rappel enregistré. Vérifiez l’indicateur de synchronisation du compte.");
  };
  return <section className="taxi-renewals-page" aria-label="Renouvellements taxi">
    <button type="button" className="renewals-back" onClick={onBack}><ChevronLeft size={19}/> Accueil</button>
    <header className="renewals-hero">
      <div><span>SUIVI ADMINISTRATIF</span><h2>Renouvellements taxi</h2><p>Anticipez vos échéances et évitez les oublis.</p></div><Bell size={30} aria-hidden="true"/>
    </header>
    <div className="renewals-summary">
      <div><strong>{expired}</strong><small>À traiter maintenant</small></div>
      <div><strong>{alerts.length-expired}</strong><small>À renouveler bientôt</small></div>
      <div><strong>{unset}</strong><small>Dates à renseigner</small></div>
    </div>
    <p className="renewals-note">Les alertes apparaissent sur l’accueil 30 jours avant l’échéance par défaut. Le délai est modifiable. Les dates proviennent de vos documents, pas d’un calcul réglementaire. Aucune notification système n’est envoyée lorsque l’application est fermée.</p>
    {message && <p role="status" className="renewals-message">{message}</p>}
    <div className="renewals-heading"><h3>Mes échéances</h3><button type="button" onClick={()=>open({id:crypto.randomUUID(),title:"",dueDate:"",alertDays:30,note:""})}><Plus size={17}/> Ajouter</button></div>
    {draft && <form className="renewals-editor" onSubmit={save}>
      <h3>{fixed?"Configurer "+draft.title:"Configurer le rappel"}</h3>
      <label>Nom du rappel<input required maxLength={100} readOnly={fixed} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
      <label>Date d’échéance<input required type="date" value={draft.dueDate} onChange={e=>setDraft({...draft,dueDate:e.target.value})}/></label>
      <label>Alerte avant l’échéance (jours)<input required type="number" min={1} max={365} step={1} value={Number.isFinite(draft.alertDays)?draft.alertDays:""} onChange={e=>setDraft({...draft,alertDays:e.target.valueAsNumber})}/></label>
      <label>Note (facultative)<textarea maxLength={500} rows={2} value={draft.note} onChange={e=>setDraft({...draft,note:e.target.value})}/></label>
      {error && <p role="alert" className="renewals-error">{error}</p>}
      <div className="renewals-actions"><button type="submit">Enregistrer</button><button type="button" onClick={()=>{setDraft(null);setError("");}}>Annuler</button></div>
    </form>}
    <div className="renewals-list">{entries.map(item=>{
      const status=renewalStatus(item,currentDate);
      const isDefault=DEFAULT_RENEWALS.some(entry=>entry.id===item.id);
      return <article className={"renewals-card "+status.level} key={item.id}>
        <div className="renewals-card-header"><CalendarDays size={22} aria-hidden="true"/><h3>{item.title}</h3><span className="renewals-status">{status.label}</span></div>
        <dl><div><dt>Échéance</dt><dd>{formatRenewalDate(item.dueDate)}</dd></div><div><dt>Rappel</dt><dd>{item.alertDays} jours avant</dd></div></dl>
        {item.note && <p className="renewals-item-note">{item.note}</p>}
        <div className="renewals-actions"><button type="button" onClick={()=>open(item)}><Pencil size={15}/>{item.dueDate?"Modifier / renouveler":"Ajouter une date"}</button>
          {!isDefault && <button type="button" aria-label={"Supprimer "+item.title} onClick={()=>{if(window.confirm("Supprimer ce rappel ?")){onDelete(item.id);if(draft?.id===item.id)setDraft(null);setMessage("Rappel supprimé.");}}}><Trash2 size={16}/></button>}
        </div>
      </article>;
    })}</div>
  </section>;
}
