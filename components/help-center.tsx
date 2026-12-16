"use client";
import {useEffect,useMemo,useState} from "react";
import {BookOpen, Search, Play, Pause, ChevronLeft, ChevronRight, ArrowRight, Volume2, VolumeX, RotateCcw} from "lucide-react";
import {HELP_GUIDES} from "@/lib/help-guides";

type Guide = typeof HELP_GUIDES[number];
const sectionNames=["Démarrage","Courses","Paie et finances","Véhicule"];
const destinations:Record<string,"home"|"add"|"history"|"pay"|"sev"|"expenses"|"statistics"|"inspection"|"renewals"|"settings">={home:"home",add:"add",voice:"add",photos:"add",adapted:"add",history:"history",pay:"pay",sev:"sev",expenses:"expenses",inspection:"inspection",renewals:"renewals",settings:"settings"};
// Assets are recorded from the actual app in an offline demo build, never redrawn.
const mediaBase=(process.env.NEXT_PUBLIC_BASE_PATH || "https://allaouaboucheneb04-lgtm.github.io/mes-courses-teo")+"/guide-media/v3/";
type Capture={file:string;label:string};
type Manifest={captured:Record<string,Capture[]>;missing:{id:string;file:string;label:string}[];video:string|null};
function DemoScreen({guide,step=-1,captures=[]}:{guide:Guide;step?:number;captures?:Capture[]}){
 const [selected,setSelected]=useState(0);
 const [failed,setFailed]=useState<string|null>(null);
 useEffect(()=>{setSelected(0);setFailed(null)},[guide.id]);
 const active=Math.min(step>=0?step:selected,captures.length-1);
 const shot=captures[active];
 return <figure className="help-real-screen">
   {shot&&failed!==shot.file?<img key={shot.file} src={mediaBase+shot.file+".png"} alt={shot.label+" — interface réelle de démonstration"} onError={()=>setFailed(shot.file)} loading="lazy"/>:<p className="help-real-missing">Capture indisponible. Les instructions et l’accès direct à la fonction restent disponibles.</p>}
   {shot&&<figcaption>{active+1} / {captures.length} · {shot.label} · Données fictives</figcaption>}
   {step<0&&captures.length>1&&<><div className="help-capture-nav"><button type="button" disabled={active===0} onClick={()=>setSelected(active-1)} aria-label="Capture précédente"><ChevronLeft size={19}/> Précédente</button><button type="button" disabled={active===captures.length-1} onClick={()=>setSelected(active+1)} aria-label="Capture suivante">Suivante <ChevronRight size={19}/></button></div>
   <div className="help-capture-thumbs">{captures.map((item,i)=><button key={item.file} type="button" aria-pressed={active===i} onClick={()=>setSelected(i)}><img src={mediaBase+item.file+".png"} loading="lazy" alt=""/><span>{i+1}. {item.label}</span></button>)}</div></>}
 </figure>
}
function GuideVideo({video}:{video:string|null}){
 const [failed,setFailed]=useState(false);
 return <section className="help-real-video"><h3>Vidéo explicative · interface réelle</h3>
 {failed||!video?<p className="help-footnote">La vidéo avec narration n’est pas disponible. Les captures et guides restent accessibles ci-dessous.</p>:<><video controls playsInline preload="metadata" src={mediaBase+video} poster={mediaBase+"home.png"} onError={()=>setFailed(true)}/><a href={mediaBase+video} target="_blank" rel="noreferrer">Ouvrir la vidéo MP4</a><p className="help-footnote">Narration synthétique · Piper / SIWIS · CC BY 4.0.</p></>}
 </section>
}
export default function HelpCenter({onBack,onNavigate}:{onBack:()=>void;onNavigate:(page:typeof destinations[string],guide:string)=>void}){
 const [query,setQuery]=useState("");
 const [media,setMedia]=useState<Manifest|null>(null);
 useEffect(()=>{let cancelled=false;fetch(mediaBase+"manifest.json",{cache:"no-store"}).then(r=>{if(!r.ok)throw Error("media");return r.json()}).then(value=>{if(!cancelled&&value?.captured)setMedia(value)}).catch(()=>{});return()=>{cancelled=true}},[]);
 const [category,setCategory]=useState("Tous");
 const [open,setOpen]=useState<string|null>(null);
 const [playing,setPlaying]=useState(false);
 const [sound,setSound]=useState(false);
 const [index,setIndex]=useState(0);
 const [elapsed,setElapsed]=useState(0);
 const guide=HELP_GUIDES[index];
 const total=HELP_GUIDES.reduce((sum,item)=>sum+item.duration,0);
 const before=HELP_GUIDES.slice(0,index).reduce((sum,item)=>sum+item.duration,0);
 const shots=media?.captured[guide.id]||[];
 const step=Math.min(Math.max(0,shots.length-1),Math.floor(elapsed/(guide.duration/Math.max(1,shots.length))));
 const textStep=Math.min(guide.steps.length-1,Math.floor(elapsed/(guide.duration/guide.steps.length)));
 const filtered=useMemo(()=>HELP_GUIDES.filter(item=>(category==="Tous"||item.section===category)&&[item.title,item.path,item.tip,...item.steps].join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().includes(query.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim())),[query,category]);
 const next=(offset:number)=>{setIndex(current=>Math.max(0,Math.min(HELP_GUIDES.length-1,current+offset)));setElapsed(0)};
 useEffect(()=>{if(!playing)return;const timer=window.setInterval(()=>setElapsed(value=>value+1),1000);return()=>window.clearInterval(timer)},[playing]);
 useEffect(()=>{if(elapsed<guide.duration)return;if(index<HELP_GUIDES.length-1){setIndex(index+1);setElapsed(0)}else{setPlaying(false);setElapsed(guide.duration)}},[elapsed,guide.duration,index]);
 useEffect(()=>{if(!("speechSynthesis" in window))return;window.speechSynthesis.cancel();if(playing&&sound){const speech=new SpeechSynthesisUtterance(guide.title+". "+guide.steps.join(" "));speech.lang="fr-CA";speech.rate=1.05;window.speechSynthesis.speak(speech)}return()=>window.speechSynthesis.cancel()},[guide,playing,sound]);
 return <section className="help-center" aria-label="Centre d’aide">
 <button className="help-back" type="button" onClick={onBack}><ChevronLeft size={18}/> Accueil</button>
 <header className="help-hero"><div><span>GUIDE UTILISATEUR</span><h2>Bienvenue dans Mes Courses Téo</h2><p>Découvrez les outils de votre journée de travail, étape par étape.</p></div><BookOpen size={32} aria-hidden="true"/></header>
 <GuideVideo video={media?.video||null}/>
 <article className="help-player">
 <div className="help-player-heading"><div><small>TUTORIEL ANIMÉ · {HELP_GUIDES.length} CHAPITRES</small><h3>Prise en main de l’application</h3></div><span>{Math.floor(total/60)} min {total%60} s</span></div>
 <div className="help-stage"><DemoScreen guide={guide} step={step} captures={shots}/><div className="help-stage-caption"><small>CHAPITRE {index+1} / {HELP_GUIDES.length}</small><h4>{guide.title}</h4><p>{shots[step]?.label || guide.steps[textStep]}</p><small>{guide.steps[textStep]}</small><small>Captures de l’interface réelle · données fictives</small></div></div>
 <progress max={total} value={Math.min(total,before+elapsed)} aria-label="Progression du tutoriel"/>
 <div className="help-player-controls">
 <button type="button" onClick={()=>next(-1)} disabled={index===0} aria-label="Chapitre précédent"><ChevronLeft size={20}/></button>
 <button type="button" className="help-play" onClick={()=>{if(index===HELP_GUIDES.length-1&&elapsed>=guide.duration){setIndex(0);setElapsed(0)}setPlaying(value=>!value)}}>{playing?<Pause size={18}/>:<Play size={18}/>} {playing?"Pause":"Lire le tutoriel"}</button>
 <button type="button" onClick={()=>next(1)} disabled={index===HELP_GUIDES.length-1} aria-label="Chapitre suivant"><ChevronRight size={20}/></button>
 <button type="button" onClick={()=>setSound(value=>!value)} aria-pressed={sound} aria-label={sound?"Couper la narration":"Activer la narration"}>{sound?<Volume2 size={19}/>:<VolumeX size={19}/>}</button>
 <button type="button" onClick={()=>{setIndex(0);setElapsed(0);setPlaying(false)}} aria-label="Recommencer"><RotateCcw size={18}/></button>
 </div>
 <label className="help-chapter-select">Choisir un chapitre<select value={index} onChange={e=>{setIndex(Number(e.target.value));setElapsed(0)}}>{HELP_GUIDES.map((item,i)=><option value={i} key={item.id}>{i+1}. {item.title}</option>)}</select></label>
 <p className="help-footnote">Narration facultative par la voix de l’appareil. Le tutoriel n’utilise ni vos courses ni vos documents personnels.</p>
 </article>
 <div className="help-guide-heading"><h3>Guides détaillés</h3>{media&&<p>{Object.values(media.captured).flat().length} captures réelles disponibles{media.missing?.length? " · "+media.missing.length+" capture(s) à compléter":""}</p>}<p>Recherchez une fonction ou choisissez une catégorie.</p></div>
 <label className="help-search"><Search size={19}/><input type="search" placeholder="Rechercher : paie, PDF, kilométrage…" value={query} onChange={e=>setQuery(e.target.value)} aria-label="Rechercher dans les guides"/></label>
 <div className="help-filters" role="group" aria-label="Catégories">{["Tous",...sectionNames].map(item=><button type="button" key={item} aria-pressed={category===item} onClick={()=>setCategory(item)}>{item}</button>)}</div>
 <div className="help-guides">{filtered.map(item=><article key={item.id} className="help-guide">
 <button type="button" className="help-guide-toggle" aria-expanded={open===item.id} onClick={()=>{setOpen(open===item.id?null:item.id);setPlaying(false)}}><div><small>{item.section}</small><b>{item.title}</b><span>{item.path} · {media?.captured[item.id]?.length||0} capture(s)</span></div><ChevronRight size={20} className={open===item.id?"expanded":""}/></button>
 {open===item.id&&<div className="help-guide-content"><DemoScreen guide={item} captures={media?.captured[item.id]||[]}/><p className="help-footnote">Captures de l’application réelle, avec un compte de démonstration.</p><ol>{item.steps.map(text=><li key={text}>{text}</li>)}</ol><p className="help-tip">{item.tip}</p>{item.id==="inspection"&&<a className="inspection-store-link" href="https://apps.apple.com/ca/app/br-rawprinter/id6751583298" target="_blank" rel="noopener noreferrer">Télécharger BR RawPrinter sur l’App Store</a>}<button type="button" className="help-open-tool" onClick={()=>onNavigate(destinations[item.id],item.id)}>Ouvrir cette fonction <ArrowRight size={17}/></button></div>}
 </article>)}</div>
 {filtered.length===0&&<p role="status" className="help-footnote">Aucun guide trouvé. Essayez un autre mot-clé.</p>}
 <footer className="help-footer">Mes Courses Téo · Guide de prise en main. Les exemples de montants et dates ne sont pas des tarifs ou échéances officiels.</footer>
 </section>
}
