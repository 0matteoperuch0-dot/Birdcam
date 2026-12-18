(function(){
"use strict";
const catalog=[{"id":"fringuello","name":"Fringuello","latin":"Fringilla coelebs","winter":50.15,"other":"yellow","file":"Buchfinkenruf.ogg","url":"https://upload.wikimedia.org/wikipedia/commons/transcoded/8/8d/Buchfinkenruf.ogg/Buchfinkenruf.ogg.mp3","author":"Herr Küppers","license":"CC BY-SA 2.0 DE","licenseUrl":"https://creativecommons.org/licenses/by-sa/2.0/de/","note":"Richiamo serale; tipo di contatto da confermare."},{"id":"cinciarella","name":"Cinciarella","latin":"Cyanistes caeruleus","winter":1.54,"other":"yellow","file":"Blue_Tit_(Cyanistes_caeruleus)_(W1CDR0001535_BD30).ogg","url":"https://upload.wikimedia.org/wikipedia/commons/transcoded/d/d7/Blue_Tit_%28Cyanistes_caeruleus%29_%28W1CDR0001535_BD30%29.ogg/Blue_Tit_%28Cyanistes_caeruleus%29_%28W1CDR0001535_BD30%29.ogg.mp3","author":"Aubrey John Williams / British Library Board","license":"CC BY-SA 4.0","licenseUrl":"https://creativecommons.org/licenses/by-sa/4.0/","note":"Registrazione di richiami; tipo di contatto da confermare."},{"id":"verdone","name":"Verdone","latin":"Chloris chloris","winter":0.31,"other":"yellow","file":"European_Greenfinch_(Chloris_chloris)_-_Haugesund,_Norway_2021-08-04.mp3","url":"https://upload.wikimedia.org/wikipedia/commons/4/4a/European_Greenfinch_%28Chloris_chloris%29_-_Haugesund%2C_Norway_2021-08-04.mp3","author":"Ryan Hodnett","license":"CC BY-SA 4.0","licenseUrl":"https://creativecommons.org/licenses/by-sa/4.0/","note":"Vocalizzazioni; tipo di contatto da confermare."},{"id":"merlo","name":"Merlo","latin":"Turdus merula","winter":10.62,"other":"green","file":"Common_Blackbird_(Turdus_merula)_(W1CDR0001525_BD22).ogg","note":"Solo scheda: possibile richiamo d’allarme."},{"id":"pettirosso","name":"Pettirosso","latin":"Erithacus rubecula","winter":5.54,"other":"yellow","file":"European_Robin_(Erithacus_rubecula)_(W1CDR0001525_BD17).ogg","note":"Solo scheda: possibile richiamo d’allarme."},{"id":"cinciallegra","name":"Cinciallegra","latin":"Parus major","winter":4.46,"other":"green","file":"Great_Tit_(Parus_major)_(W1CDR0001393_BD1).ogg","note":"Solo scheda: canto del maschio, non richiamo di contatto."},{"id":"scricciolo","name":"Scricciolo","latin":"Troglodytes troglodytes","winter":1.08,"other":"yellow","category":"Audio_files_of_Troglodytes_troglodytes","note":"Richiamo di contatto e licenza da verificare."}];
const byId=id=>catalog.find(x=>x.id===id);
const month=()=>Number(new Intl.DateTimeFormat("en",{month:"numeric",timeZone:"Europe/Rome"}).format(new Date()));
const winter=m=>[12,1,2].includes(m);
const season=m=>[9,10,11,12,1,2].includes(m);
const rank=(x,m)=>winter(m)?(x.winter>=4?"green":x.winter>=1?"yellow":"white"):x.other;
const labels={green:"Alta",yellow:"Media",white:"Bassa"};
const colors={green:"#c5edb9",yellow:"#fff0b0",white:"#ffffff"};
const validSeq=s=>Array.isArray(s)&&s.length>=1&&s.length<=3&&new Set(s).size===s.length&&s.every(id=>byId(id)?.url);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const id=()=>Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
const activeCtl=c=>!!c&&["pending","playing"].includes(c.audio_status)&&Date.parse(c.audio_until)>Date.now();
function node(tag,text){const e=document.createElement(tag);if(text)e.textContent=text;return e;}
function link(text,url){const a=node("a",text);a.href=url;a.target="_blank";a.rel="noopener noreferrer";return a;}
function audioBlock(s,armed,online,hasAccount,visible,allowed,m){
 if(!hasAccount)return "Accedi a BirdCam.";
 if(!online)return "Connessione Internet assente.";
 if(!visible)return "Safari non è in primo piano.";
 if(!allowed)return "Controllo remoto disattivato.";
 if(!armed)return "Abilita audio remoto sull’iPad.";
 if(!season(m))return "Richiami sospesi nel periodo riproduttivo.";
 if(!s.camera_active)return "Fototrappola ferma.";
 if(!Number.isFinite(s.light_level))return "Misurazione luminosità in attesa.";
 if(s.light_level<35)return "Luce insufficiente: "+s.light_level+"/255 (minimo audio 35/255).";
 if(!s.monitoring)return "Monitoraggio in pausa.";
 return "";
}
function camera(o){
 const c=o.camera,a=o.api,d=o.device;
 const panel=node("section");panel.className="panel";panel.style.marginTop="12px";
 panel.innerHTML='<h2>Richiami uccelli · sperimentale</h2><p class="help">Disattivati a ogni apertura. Abilita l’audio con un tocco solo se il luogo lo consente. Verifica fisicamente che il volume dell’iPad sia basso. Nessun ciclo automatico.</p><div class="actions"><button id="bcAudioEnable">Abilita audio remoto</button><button id="bcAudioDisable" disabled>Disabilita / ferma</button> <button id="bcAudioTest" type="button">Test altoparlante</button> <button id="bcAudioFiles" type="button">Verifica file MP3 (silenziosa)</button></div><p id="bcAudioLocal" role="status">Audio disattivato.</p><p id="bcAudioCondition" class="help" role="status"></p><p id="bcAudioDiagnostic" class="help" role="status">Test altoparlante: esegui solo al chiuso, lontano dagli uccelli. Nessun richiamo riprodotto dal test.</p>';
 document.querySelector("main.wrap").insertBefore(panel,document.querySelector("main.wrap .footer"));
 const el=k=>panel.querySelector("#"+k),msg=t=>{el("bcAudioLocal").textContent=t;};
 let ctx=null,armed=false,job=null,lastKey=null,phase="disabled",source=null;
 const ready=()=>!!(armed&&ctx&&ctx.state==="running"&&!document.hidden&&o.allowed());
 function block(){return audioBlock(c.status(),!!(armed&&ctx&&ctx.state==="running"),navigator.onLine,!!o.account(),!document.hidden,o.allowed(),month());}
 function canRun(){return !block();}
 function condition(){el("bcAudioCondition").textContent=block()||"Condizioni per riproduzione remota soddisfatte.";}
 let testing=false;
 function testButtons(){el("bcAudioTest").disabled=testing||!!job;el("bcAudioFiles").disabled=testing||!!job;}
 function diagnostic(t){el("bcAudioDiagnostic").textContent=t;}
 async function fetchAudio(item,controller){const response=await fetch(item.url,{signal:controller.signal,cache:"force-cache"});if(!response.ok)throw Error("HTTP "+response.status);const data=await response.arrayBuffer();if(!data.byteLength||data.byteLength>4000000)throw Error("Dimensione file non valida");return data;}
 function decodeAudio(ac,data){return new Promise((resolve,reject)=>{let timer=setTimeout(()=>reject(Error("Timeout decodifica MP3")),8000);ac.decodeAudioData(data,b=>{clearTimeout(timer);resolve(b);},e=>{clearTimeout(timer);reject(e||Error("Decodifica MP3 fallita"));});});}
 el("bcAudioTest").onclick=async()=>{
  if(testing||job||document.hidden)return;
  testing=true;testButtons();
  try{
   const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error("Web Audio non supportato");
   ctx=ctx||new AC();await ctx.resume();if(ctx.state!=="running")throw Error("AudioContext "+ctx.state);
   const tone=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime;
   tone.frequency.value=440;gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(.08,t+.03);gain.gain.linearRampToValueAtTime(0,t+.35);tone.connect(gain);gain.connect(ctx.destination);
   tone.onended=()=>{tone.disconnect();gain.disconnect();};tone.start(t);tone.stop(t+.36);
   diagnostic("Tono di prova inviato all’altoparlante. Se non lo senti, controlla il volume multimediale e l’uscita Bluetooth/AirPlay.");
   await wait(450);
  }catch(e){diagnostic("Test audio: "+(e.message||e));}
  finally{testing=false;testButtons();condition();o.changed();}
 };
 el("bcAudioFiles").onclick=async()=>{
  if(testing||job)return;testing=true;testButtons();const report=[];
  try{const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error("Web Audio non supportato");ctx=ctx||new AC();
   for(const item of catalog.filter(x=>x.url)){
    if(document.hidden)break;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
    try{const data=await fetchAudio(item,controller);const b=await decodeAudio(ctx,data);report.push(item.name+": MP3 valido ("+b.duration.toFixed(1)+" s)");}
    catch(e){report.push(item.name+": "+(e.message||e));}finally{clearTimeout(timer);}
    diagnostic(report.join(" · "));
   }
  }catch(e){diagnostic("Diagnostica file: "+(e.message||e));}finally{testing=false;testButtons();condition();}
 };
 function halt(reason){if(job){job.cancelled=true;job.reason=reason;if(job.controller)job.controller.abort();}if(source){try{source.stop();}catch(_){}source=null;}}
 function disarm(reason){armed=false;halt(reason);phase="disabled";el("bcAudioEnable").disabled=false;el("bcAudioDisable").disabled=true;msg(reason);o.changed();}
 el("bcAudioEnable").onclick=async()=>{try{const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error("Audio Web non supportato");ctx=ctx||new AC();await ctx.resume();const silent=ctx.createBufferSource();silent.buffer=ctx.createBuffer(1,1,ctx.sampleRate);silent.connect(ctx.destination);silent.start();if(ctx.state!=="running")throw Error("Safari non ha autorizzato l’audio");armed=true;phase="ready";el("bcAudioEnable").disabled=true;el("bcAudioDisable").disabled=false;msg("Audio abilitato. In attesa di comando dal Pixel.");o.changed();}catch(e){disarm(e.message);}};
 el("bcAudioDisable").onclick=()=>disarm("Audio disattivato localmente.");
 document.addEventListener("visibilitychange",()=>{if(document.hidden)disarm("Pagina in secondo piano: audio disattivato.");});
 window.addEventListener("pagehide",()=>disarm("Pagina chiusa: audio disattivato."));
 window.addEventListener("offline",()=>halt("Rete interrotta."));
 window.addEventListener("birdcam-motion-detected",()=>halt("Movimento rilevato: sequenza fermata per non disturbare."));
 function guard(j){if(j.cancelled||!canRun()||o.account()!==j.owner||Date.now()>=j.deadline)throw Error(j.reason||block()||"Condizioni di sicurezza non soddisfatte.");}
 async function play(j,item){
  guard(j);j.controller=new AbortController();let timer=setTimeout(()=>j.controller.abort(),8000);
  let data;try{data=await fetchAudio(item,j.controller);}catch(e){throw Error(item.name+": file non raggiungibile ("+(e.message||e)+")");}finally{clearTimeout(timer);j.controller=null;}
  guard(j);const buffer=await decodeAudio(ctx,data);guard(j);
  const duration=Math.min(3,buffer.duration);if(!Number.isFinite(duration)||duration<=0)throw Error("Audio non valido");
  const gain=ctx.createGain();gain.gain.value=.10;gain.connect(ctx.destination);
  const s=ctx.createBufferSource();source=s;s.buffer=buffer;s.connect(gain);s.loop=false;
  try{s.start(0,0,duration);const end=Date.now()+duration*1000;while(Date.now()<end){guard(j);await wait(150);}guard(j);}finally{try{s.stop();}catch(_){}s.disconnect();gain.disconnect();if(source===s)source=null;}
 }
 async function run(j){
  let claimed=false,result="error",message="";
  try{
   if(!validSeq(j.sequence))throw Error("Sequenza non valida.");
   claimed=await a.audio(d,"claim",j.key);if(!claimed)throw Error("Comando scaduto o già gestito.");
   guard(j);phase="playing";o.changed();
   for(let i=0;i<j.sequence.length;i++){
    const item=byId(j.sequence[i]);msg("Richiamo "+(i+1)+"/"+j.sequence.length+": "+item.name);await play(j,item);
    if(i<j.sequence.length-1){msg("Pausa tra i richiami.");const end=Date.now()+10000;while(Date.now()<end){guard(j);await wait(250);}}
   }
   result="done";message="Sequenza terminata.";
  }catch(e){result=j.cancelled?"stopped":"error";message=e.message;}
  finally{if(source){try{source.stop();}catch(_){}source=null;}if(job===j)job=null;phase=ready()?"ready":"disabled";msg(message);o.changed();if(claimed&&o.account()===j.owner){try{await a.audio(d,result,j.key,null,message);}catch(_){}}}
 }
 return {status:()=>({audio_ready:ready(),audio_phase:phase,audio_allowed:canRun(),audio_block_reason:block()}),handle(ctl){
  condition();testButtons();
  if(job&&(!activeCtl(ctl)||ctl.audio_key!==job.key||ctl.audio_status==="stopped"||!canRun()))halt("Arresto remoto o condizioni non più valide.");
  if(job||testing||!ctl||ctl.audio_status!=="pending"||!activeCtl(ctl)||ctl.audio_key===lastKey)return;
  lastKey=ctl.audio_key;
  const j={key:ctl.audio_key,sequence:ctl.audio_sequence,owner:o.account(),deadline:Date.now()+85000,cancelled:false};
  job=j;run(j).catch(()=>{});
 },halt};
}
function viewer(o){
 const panel=node("section");panel.style.cssText="margin:14px 0;padding:12px;border:1px solid #52715c;border-radius:10px";
 panel.innerHTML='<h3>🐦 Richiami in sequenza</h3><p class="muted" id="bcBirdSeason"></p><p class="muted">Verde = alta · giallo = media · bianco = bassa presenza indicativa. Treviso, non probabilità misurata nel giardino.</p><div id="bcBirdList"></div><p id="bcBirdOrder"></p><label><input id="bcBirdReview" type="checkbox"> Ho verificato ogni registrazione selezionata: solo richiami di contatto, nessun allarme o canto territoriale; luogo consentito, nessun uccello già presente.</label><p class="muted">Max 3 richiami, 3 secondi ciascuno, 10 secondi di pausa, 30 minuti di intervallo. Solo di giorno da settembre a febbraio. Stop al movimento; nessuna ripetizione automatica.</p><p id="bcBirdGate" class="muted" role="status"></p><div><button id="bcBirdRefresh" type="button">Verifica disponibilità audio</button> <button id="bcBirdStart" type="button" disabled>▶ Avvia sequenza</button> <button id="bcBirdStop" type="button">■ Ferma richiami</button></div><p id="bcBirdStatus" role="status">Abilita prima l’audio sull’iPad.</p><p class="muted"><a href="https://www.birdingveneto.eu/pub/2024_Conteggio_di_Natale_2023.pdf" target="_blank" rel="noopener noreferrer">Fonte invernale: Conteggio di Natale Veneto 2023, tabella Treviso.</a> Altri mesi: stime orientative, non dati in tempo reale.</p>';
 o.root.append(panel);const el=k=>panel.querySelector("#"+k),msg=t=>{el("bcBirdStatus").textContent=t;};
 let seq=[],row=null,busy=false,watch=null,epoch=0;
 try{const x=JSON.parse(localStorage.getItem("birdcam_audio_sequence_v1")||"[]");if(validSeq(x))seq=x;}catch(_){}
 const save=()=>{try{localStorage.setItem("birdcam_audio_sequence_v1",JSON.stringify(seq));}catch(_){}};
 function viewerBlock(){const s=row&&row.state||{};if(!o.account())return "Accedi a BirdCam.";if(!row||row.device_id!==o.device()||Date.now()-Date.parse(row.last_seen)>=50000)return "Aggiorna lo stato della fototrappola.";if(s.audio_block_reason)return s.audio_block_reason;return audioBlock(s,!!s.audio_ready,true,true,s.visible!==false,s.remote_enabled!==false,month());}
 function allowed(){return !viewerBlock()&&!!row.state.audio_allowed;}
 function buttons(){
  const target=!!o.device()&&!!o.account();
  el("bcBirdStart").disabled=busy||!!watch||!target||!validSeq(seq)||!el("bcBirdReview").checked;
  el("bcBirdRefresh").disabled=busy||!!watch||!target;
  el("bcBirdStop").disabled=!target&&!watch;
  el("bcBirdGate").textContent=!target?"Seleziona un dispositivo e accedi.":!validSeq(seq)?"Seleziona almeno un richiamo con MP3 disponibile.":!el("bcBirdReview").checked?"Conferma la verifica dei richiami selezionati.":"Pronto a verificare lo stato attuale del dispositivo prima dell’invio.";
  el("bcBirdOrder").textContent="Ordine: "+(seq.length?seq.map((x,i)=>(i+1)+". "+byId(x).name).join(" → "):"nessuna specie selezionata");
 }
 async function fresh(d,owner,e){
  const next=await o.api.state(d);
  if(e!==epoch||owner!==o.account()||d!==o.device())throw Error("Dispositivo o sessione cambiati: riprova.");
  row=next;
  const why=viewerBlock();
  if(why)throw Error(why);
  if(!allowed())throw Error("Audio non autorizzato dal dispositivo. Controlla BirdCam sull’iPad.");
  return row;
 }
 function paint(){
  const m=month();el("bcBirdSeason").textContent="Treviso · "+new Intl.DateTimeFormat("it-IT",{month:"long",timeZone:"Europe/Rome"}).format(new Date())+(winter(m)?" · dati storici del conteggio natalizio":" · stime stagionali indicative");
  const list=el("bcBirdList");list.replaceChildren();
  catalog.slice().sort((a,b)=>({green:0,yellow:1,white:2}[rank(a,m)]-({green:0,yellow:1,white:2}[rank(b,m)]))).forEach(item=>{
   const box=node("div");box.style.cssText="background:"+colors[rank(item,m)]+";color:#172019;padding:9px;border-radius:8px;margin:6px 0";
   const check=node("input");check.type="checkbox";check.checked=seq.includes(item.id);check.disabled=!item.url;check.setAttribute("aria-label",item.name);
   check.onchange=()=>{if(check.checked){if(seq.length>=3){check.checked=false;msg("Massimo 3 richiami per sequenza.");return;}seq.push(item.id);}else seq=seq.filter(x=>x!==item.id);el("bcBirdReview").checked=false;save();paint();};
   const name=node("strong"," "+item.name+" · "+labels[rank(item,m)]);box.append(check,name,node("div",item.latin+(winter(m)?" · "+item.winter.toLocaleString("it-IT")+" individui/ora nel conteggio":"")));
   box.append(node("div",item.note));
   const src="https://commons.wikimedia.org/wiki/"+(item.file?"File:"+encodeURIComponent(item.file):"Category:"+item.category);
   const credit=link(item.author?item.author+" · "+item.license:"Fonte / registrazioni",src);credit.style.color="#174a2b";box.append(credit);
   if(item.licenseUrl){box.append(" · ",link("Licenza",item.licenseUrl));}
   if(item.url){box.append(" · ",link("Ascolta MP3",item.url));}
   if(seq.includes(item.id)){const idx=seq.indexOf(item.id);[[-1,"↑"],[1,"↓"]].forEach(([delta,label])=>{const b=node("button",label);b.type="button";b.disabled=idx+delta<0||idx+delta>=seq.length;b.onclick=()=>{[seq[idx],seq[idx+delta]]=[seq[idx+delta],seq[idx]];save();paint();};box.append(b);});}
   list.append(box);
  });buttons();
 }
 async function monitor(w){
  while(watch===w&&Date.now()<w.deadline&&o.account()===w.owner){
   try{const ctl=await o.api.control(w.device);if(watch!==w)return;if(ctl.audio_key===w.key){const s=ctl.audio_status;if(!activeCtl(ctl)){msg(s==="pending"?"Comando scaduto senza risposta dall’iPad.":s==="playing"?"Riproduzione scaduta senza conferma finale.":ctl.audio_message||s);w.finished=true;break;}msg(s==="pending"?"Comando ricevuto dal server · in attesa dell’iPad…":"Comando preso in carico dall’iPad · sequenza in riproduzione / pausa.");}}catch(e){msg("Verifica connessione: "+e.message);}
   await wait(1800);
  }
  if(watch===w){if(!w.finished)msg("Nessuna conferma finale: verifica lo stato dell’iPad.");watch=null;buttons();}
 }
 el("bcBirdReview").onchange=buttons;
 el("bcBirdRefresh").onclick=async()=>{
  if(busy||watch||!o.device()||!o.account())return;
  const e=epoch,d=o.device(),owner=o.account();busy=true;buttons();msg("Verifica stato audio in corso…");
  try{const r=await fresh(d,owner,e);msg("Audio autorizzato · iPad "+r.state.version+" · luce "+r.state.light_level+"/255 · ultimo segnale "+Math.round((Date.now()-Date.parse(r.last_seen))/1000)+" s fa.");}
  catch(err){if(e===epoch)msg(err.message);}finally{if(e===epoch){busy=false;buttons();}}
 };
 el("bcBirdStart").onclick=async()=>{
  if(busy||watch||!validSeq(seq)||!el("bcBirdReview").checked||!o.device()||!o.account())return;
  const e=epoch,d=o.device(),owner=o.account(),key=id(),selection=seq.slice();busy=true;buttons();msg("Verifica stato attuale dell’iPad…");
  try{
   await fresh(d,owner,e);
   if(!el("bcBirdReview").checked||selection.join()!==seq.join())throw Error("Selezione cambiata: conferma nuovamente.");
   const ctl=await o.api.control(d);
   if(e!==epoch||d!==o.device()||owner!==o.account())throw Error("Dispositivo cambiato: riprova.");
   if(!el("bcBirdReview").checked||selection.join()!==seq.join())throw Error("Selezione cambiata: conferma nuovamente.");
   if(activeCtl(ctl))throw Error("Sequenza già in corso.");
   if(ctl.audio_last_started&&Date.now()-Date.parse(ctl.audio_last_started)<1800000)throw Error("Intervallo di 30 minuti: riprova tra "+Math.max(1,Math.ceil((1800000-(Date.now()-Date.parse(ctl.audio_last_started)))/60000))+" min.");
   msg("Invio sequenza al server…");const ok=await o.api.audio(d,"start",key,selection);
   if(e!==epoch||owner!==o.account())return;
   if(!ok)throw Error("Il server ha rifiutato il comando: stato o condizioni cambiate. Verifica disponibilità audio.");
   msg("Comando accettato dal server · attendo conferma dall’iPad.");
   watch={key,device:d,owner,deadline:Date.now()+120000};monitor(watch).catch(()=>{});
  }catch(err){if(e===epoch)msg(err.message);}finally{if(e===epoch){busy=false;buttons();}}
 };
 el("bcBirdStop").onclick=async()=>{const d=watch?watch.device:o.device(),owner=o.account();if(!d||!owner)return;if(busy&&!watch){msg("Attendi la risposta all’invio, poi premi Ferma richiami.");return;}try{const c=await o.api.control(d);if(o.account()!==owner)return;if(!activeCtl(c)){msg("Nessuna sequenza attiva.");return;}if(await o.api.audio(d,"stop",c.audio_key))msg("Arresto inviato. In attesa del dispositivo.");else msg("Comando non confermato.");}catch(e){msg(e.message);}};
 paint();
 return {update(r){row=r;if(!watch&&!busy)msg(allowed()?"Audio abilitato sull’iPad. Seleziona e verifica i richiami.":viewerBlock()||"Audio non disponibile: premi Verifica disponibilità audio.");buttons();},reset(){epoch++;row=null;watch=null;busy=false;el("bcBirdReview").checked=false;buttons();}};
}
window.BirdCamAudio={camera,viewer,rank,validSeq,catalog,audioBlock};
})();