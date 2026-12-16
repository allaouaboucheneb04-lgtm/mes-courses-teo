/**
 * Record the real application, in a disposable copy, using only fictitious data.
 * The production build and Firebase source are never altered. The browser's
 * context is new, service workers are blocked, and all non-local requests fail.
 */
import {readFileSync,writeFileSync,mkdtempSync,cpSync,symlinkSync,mkdirSync,rmSync,existsSync,renameSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve,join,dirname} from "node:path";
import {pathToFileURL} from "node:url";
import {spawn,spawnSync} from "node:child_process";
const root=process.cwd();
const destination=resolve(process.argv[2]||"out/guide-media/v3");
const toolRoot=process.env.GUIDE_TOOLS;
if(!toolRoot)throw new Error("GUIDE_TOOLS must point to the isolated Playwright installation");
const {chromium}=await import(pathToFileURL(join(toolRoot,"node_modules/playwright/index.mjs")).href);
const source=readFileSync(join(root,"app/page.tsx"),"utf8");
const guideText=readFileSync(join(root,"lib/help-guides.ts"),"utf8");
const guides=JSON.parse(guideText.trim().replace(/^export const HELP_GUIDES = /,"").replace(/;$/,""));
const plans=JSON.parse(readFileSync(join(root,"lib/help-capture-plan.json"),"utf8"));
const captured={}, missing=[];
const first="  useEffect(() => {\n    return onAuthStateChanged(auth, (currentUser) => {";
const last="  useEffect(() => {\n    if (!loaded || !user || !baseline.current || sameData(liveData.current, baseline.current)) return;";
const firstIndex=source.indexOf(first),lastIndex=source.indexOf(last);
if(firstIndex<0||lastIndex<=firstIndex)throw new Error("Offline recording anchors have changed. Update capture script.");
const fixture="  // Capture only: this code exists exclusively in the temporary, offline recording build.\n  useEffect(() => {\n    const date = today();\n    const relativeDate = (offset: number) => {\n      const value = new Date(date + \"T12:00:00Z\");\n      value.setUTCDate(value.getUTCDate() + offset);\n      return value.toISOString().slice(0,10);\n    };\n    const sampleCourses: Course[] = [\n      {id:\"demo-a\",type:\"taxi\",date,amount:45.5,tip:7,payment:\"Téo / carte\",taxiCategory:\"aeroport\",teoId:\"DEMO001\",sevAdded:true},\n      {id:\"demo-b\",type:\"taxi\",date,amount:28.5,tip:4,payment:\"Espèces\",taxiCategory:\"centre-ville\",sevAdded:false},\n      {id:\"demo-c\",type:\"adapte\",date,amount:118.92,tip:0,payment:\"Transport adapté\",duration:2,billedDuration:2,hob:\"HOB1045\",start:\"07:55\",end:\"09:55\",longMileage:true,mileageBaseAmount:118.92,perception:0},\n      {id:\"demo-d\",type:\"taxi\",date:relativeDate(-1),amount:78,tip:9,payment:\"Téo / carte\",taxiCategory:\"centre-ville\"},\n      {id:\"demo-e\",type:\"taxi\",date:relativeDate(-2),amount:104,tip:12,payment:\"Téo / carte\",taxiCategory:\"aeroport\"},\n    ];\n    const row: PayRow = {key:\"HOB1045\",type:\"adapte\",date,amount:118.92,tip:0};\n    const invoice: PayStatement = {id:\"BILL000000001\",fileName:\"BILL000000001-demo.pdf\",importedAt:date+\"T12:00:00Z\",invoiceDate:date,periodStart:date,periodEnd:date,subtotal:118.92,total:118.92,paidDate:date,paidAmount:118.92,amountDue:0,rows:[row],rawText:\"[PTR] Course transport adapte (HOB1045_\"+date.split(\"-\").reverse().join(\"/\")+\" to STM1) 1 118,92 118,92 $ Date: \"+date+\" Sous-total 118,92 $ TPS 5% 0,00 $ TVQ 9.975% 0,00 $ Total 118,92 $ Payé le \"+date+\" 118,92 $ Montant dû 0,00 $\"};\n    const demoRenewals: TaxiRenewal[] = [\n      {id:\"registration\",title:\"Immatriculation\",dueDate:relativeDate(15),alertDays:30,note:\"Exemple de renouvellement\"},\n      {id:\"mechanical\",title:\"Vérification mécanique\",dueDate:relativeDate(25),alertDays:30,note:\"\"},\n      {id:\"taximeter\",title:\"Taximètre\",dueDate:relativeDate(110),alertDays:30,note:\"\"},\n      {id:\"authorization\",title:\"Autorisation du véhicule\",dueDate:relativeDate(160),alertDays:30,note:\"\"}\n    ];\n    const demoInspection: VehicleInspection = {id:\"demo-inspection\",date,time:\"07:30\",driverName:\"Chauffeur Démo\",permitNumber:\"DEMO123\",plate:\"TEST123\",odometer:\"12450\",governmentAccessory:\"DEMO\",batteryPercent:\"85\",defects:[],defectDescription:\"\",exteriorDamage:\"\",interiorDamage:\"\",exteriorCondition:\"propre\",interiorCondition:\"propre\",missingEquipment:\"\",signature:\"Chauffeur Démo\",confirmed:true,createdAt:date+\"T12:00:00Z\",updatedAt:date+\"T12:00:00Z\"};\n    const chapter = new URLSearchParams(window.location.search).get(\"guide\") || \"home\";\n    baseline.current = null;\n    applyData(normalizeData({courses:sampleCourses,expenses:[{id:\"demo-expense\",date,category:\"Recharge électrique\",amount:18.5,payment:\"Carte\",note:\"Démonstration\"}],settings:{...DEFAULT_SETTINGS,dailyGoalEnabled:true,companyFee:120},payStatements:[invoice],inspections:[demoInspection],renewals:demoRenewals}));\n    setTaxi(current=>({...current,date,amount:\"52,50\",tip:\"7,00\",category:\"aeroport\"}));\n    setAdapted({date,hob:\"HOB1045\",start:\"07:55\",end:\"09:55\",perception:\"\",longMileage:true});\n    setExpenseForm({date,category:\"Recharge électrique\",amount:\"18,50\",payment:\"Carte\",note:\"Exemple\"});\n    if(chapter===\"adapted\" || chapter===\"add\" || chapter===\"voice\" || chapter===\"photos\"){\n      setMobilePage(\"add\");setTab(chapter===\"adapted\"?\"adapte\":\"taxi\");setTaxiEntryMode(chapter===\"photos\"?\"photos\":\"manual\");\n      if(chapter===\"photos\")setPhotoCourses([{id:\"demo-photo\",date,total:\"32,45\",tip:\"5,00\",category:\"centre-ville\",selected:true}]);\n    }else if(chapter===\"pay\"){setMobilePage(\"pay\");setTab(\"paie\");setPayView(\"statements\");setSelectedStatementId(invoice.id);setPayRows(invoice.rows);setPayFile(invoice.fileName);}\n    else if(chapter===\"settings\"){setMobilePage(\"settings\");setTab(\"settings\");}\n    else if(chapter===\"home\"||chapter===\"history\"||chapter===\"sev\"||chapter===\"expenses\"||chapter===\"statistics\"||chapter===\"inspection\"||chapter===\"renewals\"){setMobilePage(chapter);}\n    setUser({uid:\"guide-demo\",displayName:\"Chauffeur Démo\",email:\"demo@example.invalid\"} as User);\n    setAuthReady(true);setLoaded(true);setSyncState(\"saved\");\n  }, []);\n";
const tmp=mkdtempSync(join(tmpdir(),"teo-guide-"));
const media=join(tmp,"media"),work=join(tmp,"work");
mkdirSync(media);mkdirSync(work);
let server,browser;
const check=(command,args,options={})=>{
 const result=spawnSync(command,args,{encoding:"utf8",maxBuffer:16*1024*1024,...options});
 if(result.status!==0)throw new Error(command+" failed: "+(result.stderr||result.error||"").toString().slice(-1500));
 return result.stdout;
};
const escape=(s)=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const dataUrl=(path)=>"data:image/png;base64,"+readFileSync(path).toString("base64");
const mapping={home:"home",add:"add",voice:"add",photos:"add",adapted:"add",history:"history",pay:"pay",sev:"sev",expenses:"expenses",inspection:"inspection",renewals:"renewals",settings:"settings",statistics:"statistics"};
const detailSelectors={
 home:".home-week-card",add:".taxi-entry-form input[inputmode='decimal']",voice:"input[placeholder*='Total 32,50']",photos:".photo-import",adapted:"input[placeholder='HOB1045']",history:".history",pay:"[aria-label='Vérification du total de la paie']",sev:".sev-status-cards",expenses:".expense-form",inspection:".inspection-official-grid",renewals:".renewals-list",settings:".settings-goal-section",statistics:".statistics-overview"
};
try{
 for(const name of ["app","components","lib","hooks","types","vendor","public","package.json","package-lock.json","tsconfig.json","next.config.ts","postcss.config.mjs","components.json"]){
   const from=join(root,name);if(existsSync(from))cpSync(from,join(work,name),{recursive:true});
 }
 symlinkSync(join(root,"node_modules"),join(work,"node_modules"),"dir");
 writeFileSync(join(work,"app/page.tsx"),source.slice(0,firstIndex)+fixture+source.slice(lastIndex));
 // The recording build cannot contact the real backend, even accidentally.
 writeFileSync(join(work,"app/firebase.ts"),'import type {Auth} from "firebase/auth";\nimport type {Firestore} from "firebase/firestore";\nexport const auth = {} as Auth;\nexport const db = {} as Firestore;\n');
 writeFileSync(join(work,"app/pwa-register.tsx"),"export default function PwaRegister(){return null;}\n");
 const config=readFileSync(join(work,"next.config.ts"),"utf8").replace("const nextConfig: NextConfig = {","const nextConfig: NextConfig = {\n  devIndicators: false,");
 writeFileSync(join(work,"next.config.ts"),config);
 server=spawn(process.execPath,[join(root,"node_modules/next/dist/bin/next"),"dev","--webpack","--hostname","127.0.0.1","--port","4177"],{cwd:work,env:{...process.env,GITHUB_ACTIONS:"false",NEXT_PUBLIC_BASE_PATH:"",NEXT_TELEMETRY_DISABLED:"1"},stdio:["ignore","inherit","inherit"]});
 const base="http://127.0.0.1:4177/";
 for(let i=0;i<100;i++){try{const response=await fetch(base,{signal:AbortSignal.timeout(3000)});if(response.ok)break;}catch{}if(i===99)throw new Error("Recording server unavailable");await new Promise(r=>setTimeout(r,1000));}
 browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:430,height:932},deviceScaleFactor:1,isMobile:true,hasTouch:true,locale:"fr-CA",timezoneId:"America/Toronto",colorScheme:"light",serviceWorkers:"block"});
 await context.route("**/*",route=>route.request().url().startsWith(base)||route.request().url().startsWith("data:")||route.request().url().startsWith("blob:")?route.continue():route.abort());
 const page=await context.newPage();
 const errors=[];
 page.on("pageerror",error=>errors.push(error.message));
 async function openChapter(id){
   await page.goto(base+"?guide="+encodeURIComponent(id),{waitUntil:"domcontentloaded",timeout:120000});
   await page.locator(".shell.page-"+mapping[id]).waitFor({state:"visible",timeout:90000});
   await page.evaluate(()=>document.fonts.ready);
   if(id==="voice"){
     const input=page.locator("input[placeholder*='Total 32,50']").first();
     if(await input.isVisible())await input.fill("Total 52,50 $, pourboire 7 $");
   }
   await page.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
   await page.waitForTimeout(200);
 }
 for(const guide of guides){
   captured[guide.id]=[];
   let ready=false;
   for(const shot of plans[guide.id]||[]){
     try{
       errors.length=0;
       if(!ready||shot.reset){await openChapter(shot.reset||guide.id);ready=true;}
       if(shot.click){
         const trigger=page.locator(shot.click).first();
         await trigger.waitFor({state:"visible",timeout:5000});
         const alreadyOpen=await trigger.evaluate(el=>el.tagName==="SUMMARY" && el.parentElement?.open);
         if(!alreadyOpen)await trigger.click({timeout:5000});
       }
       if(shot.selector){
         const target=page.locator(shot.selector).first();
         await target.waitFor({state:"visible",timeout:5000});
         await target.evaluate(el=>el.scrollIntoView({block:"start",behavior:"instant"}));
       }else await page.evaluate(()=>window.scrollTo({top:0,behavior:"instant"}));
       await page.waitForTimeout(250);
       if(errors.length)throw new Error(errors.join("; "));
       await page.screenshot({path:join(media,shot.file+".png"),animations:"disabled"});
       captured[guide.id].push({file:shot.file,label:shot.label});
       console.log("Captured real screen:",shot.file,shot.label);
     }catch(error){
       missing.push({id:guide.id,file:shot.file,label:shot.label,error:String(error).slice(0,300)});
       console.warn("Capture unavailable:",shot.file,String(error).slice(0,300));
       ready=false;
     }
   }
   const shots=captured[guide.id];
   if(shots.length){
     cpSync(join(media,shots[0].file+".png"),join(media,guide.id+".png"));
     cpSync(join(media,shots[Math.min(1,shots.length-1)].file+".png"),join(media,guide.id+"-detail.png"));
   }
 }
 const manifest={sourceCommit:process.env.GITHUB_SHA||"local",demo:true,captured,missing,video:null};
 mkdirSync(dirname(destination),{recursive:true});rmSync(destination,{recursive:true,force:true});
 writeFileSync(join(media,"manifest.json"),JSON.stringify(manifest));
 cpSync(media,destination,{recursive:true});
 console.log("Real captures:",Object.values(captured).flat().length,"Missing:",missing.length);
 await context.close();
 // A captioned, narrated MP4 with the actual rendered screens, not a mockup.
 const videoContext=await browser.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1});
 await videoContext.route("**/*",route=>route.abort());
 const videoPage=await videoContext.newPage();
 const segments=[];
 const narrationModel=process.env.GUIDE_VOICE_MODEL;
 const narrationPython=process.env.GUIDE_VOICE_PYTHON;
 if(!narrationModel || !narrationPython)throw new Error("Neural narration not configured; refusing to publish the old robotic voice.");
 for(let i=0;i<guides.length;i++){
   const g=guides[i],card=join(tmp,"slide-"+i+".png"),audio=join(tmp,"audio-"+i+".wav"),segment=join(tmp,"segment-"+i+".mp4");
   const shots=captured[g.id]||[];
   if(!shots.length)continue;
   const second=g.id+"-detail";
   const frames=[];
   for(let shotIndex=0;shotIndex<shots.length;shotIndex++){
     const shot=shots[shotIndex],frame=join(tmp,"slide-"+i+"-"+shotIndex+".png");
   await videoPage.setContent('<!doctype html><html lang="fr"><meta charset="utf-8"><style> *{box-sizing:border-box}body{margin:0;width:1280px;height:720px;background:#f3f6f6;color:#122027;font-family:Arial,sans-serif;display:flex;gap:22px;padding:32px} .phones{display:flex;align-items:center;gap:12px}.phone{height:650px;width:300px;object-fit:contain;border:2px solid #c8d9da;border-radius:12px;background:#fff}.content{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center}.brand{color:#006f74;font-size:18px;letter-spacing:1.5px;font-weight:800}h1{font-size:35px;line-height:1.12;margin:13px 0;color:#00565b} .path{font-size:18px;color:#456065;margin:0 0 12px}ol{padding-left:24px;font-size:21px;line-height:1.3;margin:8px 0}li{margin:11px 0}.foot{font-size:14px;color:#536b70;margin-top:12px;line-height:1.3}.progress{height:5px;background:#d9e7e8;border-radius:4px;margin-top:15px}.progress i{display:block;height:5px;background:#006f74;border-radius:4px}</style><body><div class="phones"><img class="phone" src="'+dataUrl(join(media,shot.file+".png"))+'"><img class="phone" src="'+dataUrl(join(media,shots[Math.min(shotIndex+1,shots.length-1)].file+".png"))+'"></div><section class="content"><div class="brand">MES COURSES TÉO · '+(i+1)+' / '+guides.length+'</div><h1>'+escape(shot.label)+'</h1><p class="path">'+escape(g.path)+'</p><ol>'+g.steps.map(step=>"<li>"+escape(step)+"</li>").join("")+'</ol><p class="foot">Captures du véritable écran de l’application · données fictives<br>Voix synthétique Piper / SIWIS (CC BY 4.0)</p><div class="progress"><i style="width:'+((i+1)/guides.length*100)+'%"></i></div></section></body></html>');
   await videoPage.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())));
   await videoPage.screenshot({path:frame,animations:"disabled"});

     frames.push(frame);
   }
   const spoken = (g.title+". "+g.steps.join(" "))
     .replace(/HOB1045/g,"H O B mille quarante-cinq")
     .replace(/\bSEV\b/g,"S E V")
     .replace(/\bPDF\b/g,"P D F")
     .replace(/\bSTM\b/g,"S T M")
     .replace(/\bBILL\b/g,"bill")
     .replace(/(\d+(?:[,.]\d+)?)\s*\$/g,"$1 dollars")
     .replace(/(\d+)\s*%/g,"$1 pour cent");
   check(narrationPython,[join(root,"scripts/narrate-guide.py"),narrationModel,audio,spoken]);
   if(!existsSync(audio))throw new Error("Neural narration missing for "+g.id);
   const seconds=Math.max(g.duration,Math.ceil(Number(check("ffprobe",["-v","error","-show_entries","format=duration","-of","default=noprint_wrappers=1:nokey=1",audio]).trim())+0.6));
   const frameList=join(tmp,"frames-"+i+".txt");
   writeFileSync(frameList,frames.map(frame=>"file '"+frame+"'\nduration "+(seconds/frames.length)).join("\n")+"\nfile '"+frames[frames.length-1]+"'\n");
   check("ffmpeg",["-hide_banner","-loglevel","error","-y","-f","concat","-safe","0","-i",frameList,"-i",audio,"-t",String(seconds),"-r","25","-c:v","libx264","-preset","ultrafast","-tune","stillimage","-pix_fmt","yuv420p","-af","highpass=f=65,loudnorm=I=-16:TP=-1.5:LRA=7,apad","-c:a","aac","-b:a","128k","-ar","44100","-ac","1",segment]);
   segments.push(segment);
 }
 await videoContext.close();
 const list=join(tmp,"concat.txt");
 writeFileSync(list,segments.map(path=>"file '"+path+"'").join("\n"));
 check("ffmpeg",["-hide_banner","-loglevel","error","-y","-f","concat","-safe","0","-i",list,"-c","copy","-movflags","+faststart",join(media,"guide-utilisateur.mp4")]);
 manifest.video="guide-utilisateur.mp4";
 manifest.narration="Piper · fr_FR-siwis-medium";
 writeFileSync(join(media,"manifest.json"),JSON.stringify(manifest));
 mkdirSync(dirname(destination),{recursive:true});rmSync(destination,{recursive:true,force:true});
 cpSync(media,destination,{recursive:true});
 console.log("Verified output: "+destination+" ("+guides.length+" chapters + actual statistics screen)");
}finally{if(browser)await browser.close();if(server)server.kill("SIGTERM");rmSync(tmp,{recursive:true,force:true});}
