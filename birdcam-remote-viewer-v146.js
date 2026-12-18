(function(){
"use strict";
const uid=()=>Date.now().toString(36)+"-"+Math.random().toString(36).slice(2),wait=ms=>new Promise(r=>setTimeout(r,ms)),enc=encodeURIComponent,S="birdcam_remote_state",C="birdcam_remote_control",valid=t=>!!t&&Date.parse(t)>Date.now();
function api(o){
 async function req(path,method="GET",body,prefer){
  const u=o.account();if(!u)throw Error("Accedi a BirdCam.");
  const t=await o.token();if(o.account()!==u)throw Error("Account cambiato.");
  const h=o.headers(t,body!==undefined);if(prefer)h.Prefer=prefer;
  const r=await o.request("/rest/v1/"+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body),cache:"no-store"});
  if(o.account()!==u)throw Error("Account cambiato.");
  // PostgREST return=minimal may respond 200, 201 or 204 with an empty body.
  if(r.status===204||prefer&&prefer.includes("return=minimal"))return null;
  const raw=await r.text();
  if(!raw.trim())return null;
  return JSON.parse(raw);
 }
 const filter=d=>"user_id=eq."+enc(o.account())+"&device_id=eq."+enc(d);
 return {
  list:()=>req(S+"?select=device_id,last_seen,state&order=last_seen.desc"),
  labels:()=>req("birdcam_device_labels?select=device_id,label,position"),
  label:(d,label,position)=>req("birdcam_device_labels?on_conflict=user_id,device_id","POST",{user_id:o.account(),device_id:d,label,position},"resolution=merge-duplicates,return=minimal"),
  state:async(d,frame=false)=>(await req(S+"?"+filter(d)+"&select=device_id,state,last_seen,ping_ack"+(frame?",frame_key,frame_seq,frame_jpeg,frame_at":"")))[0]||null,
  control:async d=>(await req(C+"?"+filter(d)+"&select=ping_key,ping_until,live_key,live_until,shot_key,shot_until,shot_status,shot_message,sensitivity_key,sensitivity_value,sensitivity_until,power_key,power_value,power_until,power_status,power_message,audio_key,audio_sequence,audio_until,audio_status,audio_message,audio_last_started"))[0]||{},
  publish:(d,fields)=>req(S+"?on_conflict=user_id,device_id","POST",Object.assign({user_id:o.account(),device_id:d},fields),"resolution=merge-duplicates,return=minimal"),
  action:(d,a,k,m="")=>req("rpc/birdcam_remote_action","POST",{p_device:d,p_action:a,p_key:k,p_message:m}),
  power:(d,a,k,value=null,message="")=>req("rpc/birdcam_remote_power","POST",{p_device:d,p_action:a,p_key:k,p_value:value,p_message:message}),
  audio:(d,a,k,sequence=null,message="")=>req("rpc/birdcam_remote_audio","POST",{p_device:d,p_action:a,p_key:k,p_sequence:sequence,p_message:message}),
  sensitivity:(d,k,v)=>req("rpc/birdcam_remote_sensitivity","POST",{p_device:d,p_key:k,p_value:v})
 };
}
function camera(o){
 const a=api(o),c=o.camera,d=o.device;
 const section=document.createElement("section");section.className="panel";section.style.marginTop="12px";
 section.innerHTML='<h2>Controllo remoto BirdCam 1.3.1</h2><label><input type="checkbox" id="remoteEnabled" checked> Consenti stato, anteprima, sensibilità e scatto dal mio account</label><p class="help" id="remoteCameraInfo" role="status">In attesa di accesso cloud.</p>';
 const main=document.querySelector("main.wrap");main.insertBefore(section,main.querySelector(".footer"));
 const check=section.querySelector("#remoteEnabled"),info=section.querySelector("#remoteCameraInfo");
 try{check.checked=localStorage.getItem("birdcam_remote_enabled")!=="0";}catch(_){}
 let owner=null,lastBeat=0,lastFrame=0,frameKey=null,pingAck=null,sensAck=null,running=false,cached={},lastScan=0,lastEnabled=check.checked,liveNow=false,initialized=false;
 check.onchange=()=>{try{localStorage.setItem("birdcam_remote_enabled",check.checked?"1":"0");}catch(_){}lastBeat=0;tick();};
 async function metrics(force){if(force||Date.now()-lastScan>30000){cached=await c.metrics();lastScan=Date.now();}return Object.assign({},c.status(),cached,{version:"1.3.1",remote_enabled:check.checked,sensitivity_ack:sensAck});}
 async function tick(){
  if(running)return;const u=o.account();if(!u){owner=null;initialized=false;liveNow=false;info.textContent="Accedi al cloud per il controllo remoto.";return;}
  if(!navigator.onLine){liveNow=false;info.textContent="Internet non disponibile.";return;}
  running=true;
  try{
   if(owner!==u){owner=u;lastBeat=0;lastFrame=0;frameKey=null;pingAck=null;sensAck=null;lastScan=0;initialized=false;}
   if(!initialized){await a.publish(d,{state:await metrics(true),frame_key:null,frame_seq:uid(),frame_jpeg:null,ping_ack:null});initialized=true;lastBeat=Date.now();frameKey=null;}
   const ctl=await a.control(d);if(o.account()!==u)return;
   const ping=ctl.ping_key&&ctl.ping_key!==pingAck&&valid(ctl.ping_until);
   const sensitivity=check.checked&&ctl.sensitivity_key&&ctl.sensitivity_key!==sensAck&&valid(ctl.sensitivity_until);
   if(sensitivity){c.sensitivity(ctl.sensitivity_value);sensAck=ctl.sensitivity_key;}
   if(ping||sensitivity||!lastBeat||Date.now()-lastBeat>=25000||lastEnabled!==check.checked){
    const fields={state:await metrics(!!ping)};
    if(ping)fields.ping_ack=ctl.ping_key;
    await a.publish(d,fields);if(ping)pingAck=ctl.ping_key;lastBeat=Date.now();lastEnabled=check.checked;
   }
   liveNow=!!(check.checked&&ctl.live_key&&valid(ctl.live_until)&&c.status().camera_active&&!document.hidden);
   if(liveNow&&(frameKey!==ctl.live_key||Date.now()-lastFrame>=2500)){
    const jpeg=c.preview();if(jpeg&&jpeg.length<=160000){await a.publish(d,{frame_key:ctl.live_key,frame_seq:uid(),frame_jpeg:jpeg});frameKey=ctl.live_key;lastFrame=Date.now();}
   }else if(!liveNow&&frameKey){await a.publish(d,{frame_key:null,frame_seq:uid(),frame_jpeg:null});frameKey=null;}
   if(check.checked&&ctl.shot_key&&ctl.shot_status==="pending"&&valid(ctl.shot_until)){
    const key=ctl.shot_key;
    if(await a.action(d,"claim",key)){
     let result="done",message="";
     try{if(!check.checked||o.account()!==u)throw Error("Controllo remoto disattivato.");await c.shot();message="Scatto salvato sull’iPad. Invio automatico al cloud in corso.";lastScan=0;lastBeat=0;}
     catch(e){result="error";message=e.message;}
     await a.action(d,result,key,message);
    }
   }
   info.textContent=check.checked?(liveNow?"Anteprima remota in corso.":"Controllo remoto disponibile. Ultimo controllo comandi: "+new Date().toLocaleTimeString("it-IT")):"Controllo remoto disattivato.";
  }catch(e){info.textContent="Controllo remoto: "+e.message;liveNow=false;}
  finally{running=false;}
 }
 async function loop(){try{await tick();}finally{setTimeout(loop,liveNow?2500:5000);}}
 window.addEventListener("online",tick);document.addEventListener("visibilitychange",()=>{lastBeat=0;tick();});loop();
}
function viewer(o){
 const a=api(o),root=document.createElement("section");root.id="remotePanel";root.hidden=true;
 root.innerHTML='<h3>📡 Le tue fototrappole</h3><p class="muted">Apri BirdCam su un nuovo dispositivo e accedi con lo stesso account: apparirà qui.</p><button id="remoteReload" type="button">Aggiorna dispositivi</button><div id="remoteCards" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:8px 0"></div><label for="remoteDevice">Dispositivo selezionato</label> <select id="remoteDevice" style="max-width:100%;margin:6px 0"></select><div><button id="remoteStatus" type="button">Verifica stato</button> <button id="remotePowerOn" type="button" disabled>▶ Avvia fototrappola</button> <button id="remotePowerOff" type="button" disabled>■ Ferma fototrappola</button> <button id="remoteLive" type="button" disabled>▶ Apri live</button> <button id="remoteShot" type="button" disabled>📷 Scatta da remoto</button></div><p id="remoteMessage" role="status" class="status">Premi Verifica stato.</p><dl id="remoteMetrics" style="font-size:14px"></dl><div><label for="remoteSensitivity">Sensibilità: <span id="remoteSensValue">85%</span></label><input type="range" id="remoteSensitivity" min="5" max="95" value="85" style="width:95%"><button id="remoteApply" type="button" disabled>Applica sensibilità</button></div><div id="remoteLiveBox" hidden><img id="remoteLiveImage" alt="Anteprima remota" style="width:100%;max-height:65vh;object-fit:contain;background:#000;display:block"><p id="remoteLiveInfo" class="muted" role="status"></p><button id="remoteStop" type="button">■ Chiudi live</button></div>';
 const cloud=document.getElementById("cloud");cloud.parentNode.insertBefore(root,cloud);
 const el=k=>root.querySelector("#"+k),sel=el("remoteDevice"),message=t=>el("remoteMessage").textContent=t;
 let live=null,shotBusy=false,statusBusy=false,sensBusy=false,known=null,epoch=0,devicesCache=[],deviceBusy=false,powerBusy=false;
 const audioPanel=window.BirdCamAudio.viewer({root,api:a,device:()=>sel.value,account:o.account});
 function buttons(){const ok=!!known&&known.online&&known.state.remote_enabled!==false;
  const locked=powerBusy||statusBusy||shotBusy||sensBusy||deviceBusy;
  const capable=ok&&known.state.power_control===true;
  el("remotePowerOn").disabled=!capable||locked||!!live||(known.state.camera_active&&known.state.monitor_requested);
  el("remotePowerOff").disabled=!capable||locked||(!known.state.monitor_requested&&!known.state.camera_active);
  el("remoteStatus").disabled=locked||!!live;el("remoteLive").disabled=!ok||!known.state.camera_active||!!live||locked;el("remoteShot").disabled=!ok||!known.state.camera_active||locked;el("remoteApply").disabled=!ok||locked;sel.disabled=!!live||locked;el("remoteReload").disabled=sel.disabled;el("remoteCards").querySelectorAll("button").forEach(b=>b.disabled=sel.disabled);}
 function fmt(t){return t?new Date(t).toLocaleString("it-IT"):"—";}
 function duration(s){if(s===null||s===undefined)return "—";const n=Math.max(0,Math.floor(s));return Math.floor(n/3600)+" h "+Math.floor(n%3600/60)+" min";}
 function render(row,rtt,pingOk){
  if(!row){known=null;audioPanel.update(null);buttons();return;}
  const age=Math.max(0,(Date.now()-Date.parse(row.last_seen))/1000),s=row.state||{};
  const online=age<=50;known={online,state:s};audioPanel.update(row);
  const items=[["Connessione",online?"Online · ultimo segnale "+Math.round(age)+" s fa":"Offline / nessun segnale recente"],["Risposta richiesta",pingOk===null?"Ultimo stato registrato":pingOk?"Confermata":"Non confermata"],["Ultimo segnale",fmt(row.last_seen)],["Avvio/arresto remoto",s.power_control===true?"Disponibile":"Aggiorna BirdCam sul dispositivo"],["Fotocamera",online?(s.camera_active?"Attiva":"Non attiva"):"Non verificabile"],["Monitoraggio",online?(s.night_paused?"Pausa notturna":s.night_low_light?"Luce insufficiente":s.monitoring?"Attivo":s.monitor_requested?(s.recovery_blocked?"Serve autorizzazione locale":s.recovering?"Ripristino automatico":"In attesa"):"Non attivo"):"Non verificabile"],["Luminosità",s.light_level==null?"—":s.light_level+"/255"],["Soglia notte",s.light_threshold==null?"—":s.light_threshold+"/255"],["Ripristini automatici",s.recovery_count==null?"—":String(s.recovery_count)],["Ultimo ripristino",fmt(s.last_recovery)],["Motivo interruzione",s.camera_reason||"—"],["Safari in primo piano",online?(s.visible?"Sì":"No"):"Non verificabile"],["Risoluzione",s.resolution||"—"],["Tempo di funzionamento",duration(s.uptime_seconds)],["Ultimo movimento",fmt(s.last_motion)],["Ultimo scatto",fmt(s.last_photo)],["Foto in attesa",s.pending_photos==null?"—":String(s.pending_photos)],["Foto nel backup",s.backup_photos==null?"—":String(s.backup_photos)],["Archivio locale",s.local_bytes==null?"—":(s.local_bytes/1048576).toFixed(1)+" MB"],["Sensibilità",s.sensitivity==null?"—":s.sensitivity+"%"],["Zona",s.region==="full"?"Intera inquadratura":s.region==="center"?"Centrale":"—"],["Latenza richiesta",rtt==null?"—":rtt+" ms (include attesa interrogazione)"],["Versione",s.version||"—"],["Batteria / temperatura","Non accessibili da Safari o Chrome su iPad"]];
  const dl=el("remoteMetrics");dl.replaceChildren();items.forEach(([k,v])=>{const dt=document.createElement("dt"),dd=document.createElement("dd");dt.textContent=k;dt.style.fontWeight="bold";dd.textContent=v;dd.style.margin="0 0 8px";dl.append(dt,dd);});
  if(s.sensitivity!=null&&!sensBusy){el("remoteSensitivity").value=s.sensitivity;el("remoteSensValue").textContent=s.sensitivity+"%";}buttons();
 }
 function selectDevice(id){if(sel.disabled)return;sel.value=id;const row=devicesCache.find(r=>r.device_id===id);render(row,null,null);message("Selezionata: "+(row?row.label:id));paintCards();}
 function paintCards(){const wrap=el("remoteCards");wrap.replaceChildren();devicesCache.forEach((r,i)=>{const box=document.createElement("div");box.style.cssText="padding:9px;border:1px solid "+(r.device_id===sel.value?"#b4e9ad":"#52715c")+";border-radius:8px;background:#10261a";const title=document.createElement("strong"),sub=document.createElement("p");title.textContent=r.label;const online=Date.now()-Date.parse(r.last_seen)<=50000;sub.className="muted";sub.textContent=(online?(r.state&&r.state.camera_active?"🟢 Attiva":"🟡 Online · ferma"):"⚪ Offline")+" · "+fmt(r.last_seen);const button=(txt,fn)=>{const b=document.createElement("button");b.type="button";b.textContent=txt;b.onclick=fn;b.style.fontSize="13px";box.appendChild(b);};box.append(title,sub);button("Seleziona",()=>selectDevice(r.device_id));button("Foto",()=>{if(o.onPhotos)o.onPhotos(r.device_id);});button("Rinomina",()=>{const existing=box.querySelector("input[data-rename]");if(existing){existing.focus();return;}const field=document.createElement("input");field.setAttribute("data-rename","");field.setAttribute("aria-label","Nome fototrappola");field.value=r.label;field.maxLength=60;field.style.cssText="box-sizing:border-box;width:100%;margin-top:5px";const save=document.createElement("button"),cancel=document.createElement("button");save.type=cancel.type="button";save.textContent="Salva nome";cancel.textContent="Annulla";const submit=()=>{const name=field.value.trim();if(name)changeLabel(r,name,i);};save.onclick=submit;cancel.onclick=()=>{field.remove();save.remove();cancel.remove();};field.onkeydown=e=>{if(e.key==="Enter")submit();if(e.key==="Escape")cancel.click();};box.append(field,save,cancel);field.focus();field.select();});if(i>0)button("↑",()=>move(i,-1));if(i<devicesCache.length-1)button("↓",()=>move(i,1));wrap.appendChild(box);});buttons();}
 async function changeLabel(r,label,position){if(deviceBusy)return;deviceBusy=true;buttons();try{await a.label(r.device_id,label,position);await devices();message("Nome salvato.");}catch(e){message("Nome: "+e.message);}finally{deviceBusy=false;buttons();}}
 async function move(i,delta){if(deviceBusy)return;deviceBusy=true;buttons();try{const arr=devicesCache.slice(),j=i+delta;[arr[i],arr[j]]=[arr[j],arr[i]];for(let k=0;k<arr.length;k++)await a.label(arr[k].device_id,arr[k].label,k);await devices();message("Ordine salvato.");}catch(e){message("Ordine: "+e.message);}finally{deviceBusy=false;buttons();}}
 async function devices(){const e=epoch,user=o.account(),[rows,labels]=await Promise.all([a.list(),a.labels()]);if(e!==epoch||user!==o.account())throw Error("Sessione cambiata.");const map=new Map(labels.map(r=>[r.device_id,r]));const prev=sel.value;devicesCache=rows.map(r=>({...r,label:map.get(r.device_id)?.label||"Fototrappola "+r.device_id.slice(-6),position:map.get(r.device_id)?.position??1000})).sort((a,b)=>a.position-b.position||a.device_id.localeCompare(b.device_id));sel.replaceChildren();devicesCache.forEach(r=>{const opt=document.createElement("option");opt.value=r.device_id;opt.textContent=r.label;sel.appendChild(opt);});if(devicesCache.some(r=>r.device_id===prev))sel.value=prev;else if(devicesCache.length)sel.value=devicesCache.slice().sort((a,b)=>Date.parse(b.last_seen)-Date.parse(a.last_seen))[0].device_id;paintCards();if(o.onDevices)o.onDevices(devicesCache);if(!rows.length)throw Error("Nessuna fototrappola registrata. Apri BirdCam sul dispositivo e accedi al cloud.");return sel.value;}
 async function reload(){if(powerBusy||deviceBusy||live||shotBusy||statusBusy||sensBusy)return;deviceBusy=true;buttons();try{const d=await devices();render(devicesCache.find(r=>r.device_id===d),null,null);message("Dispositivi aggiornati.");}catch(e){message(e.message);}finally{deviceBusy=false;buttons();}}
 async function verify(){
  if(powerBusy||statusBusy||shotBusy||live||sensBusy)return;statusBusy=true;known=null;buttons();const e=epoch;
  try{const d=await devices();if(e!==epoch)return;const k=uid(),start=Date.now();message("Interrogazione dispositivo in corso…");
   if(!await a.action(d,"ping",k))throw Error("Richiesta non accettata.");
   let row=null,ok=false;while(Date.now()-start<18000&&e===epoch){row=await a.state(d);if(row&&row.ping_ack===k){ok=true;break;}await wait(1300);}
   if(e!==epoch)return;render(row,ok?Date.now()-start:null,ok);message(ok?"Stato ricevuto dal dispositivo.":"Il dispositivo non ha risposto. Mostro l’ultimo stato disponibile.");
  }catch(err){if(e===epoch){known=null;message(err.message);}}finally{if(e===epoch){statusBusy=false;buttons();}}
 }
 async function stopLive(notify=true){
  const l=live;live=null;el("remoteLiveBox").hidden=true;el("remoteLiveImage").removeAttribute("src");buttons();
  if(l&&notify&&o.account()===l.owner){try{await a.action(l.device,"stop",l.key);}catch(_){}}
 }
 async function liveLoop(l){
  if(live!==l)return;
  try{
   if(document.hidden||o.account()!==l.owner){await stopLive();return;}
   if(Date.now()-l.renew>=6000){if(!await a.action(l.device,"live",l.key))throw Error("Anteprima già occupata o richiesta rifiutata.");l.renew=Date.now();}
   const row=await a.state(l.device,true);if(live!==l)return;
   if(row&&row.frame_key===l.key&&row.frame_jpeg&&Date.now()-Date.parse(row.frame_at)<12000){
    if(row.frame_seq!==l.seq){el("remoteLiveImage").src=row.frame_jpeg;l.seq=row.frame_seq;l.last=Date.now();}
    el("remoteLiveInfo").textContent="Fotogramma "+fmt(row.frame_at)+" · anteprima a intervalli, senza audio.";
   }else{el("remoteLiveImage").removeAttribute("src");el("remoteLiveInfo").textContent="In attesa di un fotogramma recente…";}
   if(Date.now()-l.last>18000)throw Error("Nessun fotogramma recente dal dispositivo.");
  }catch(err){if(live===l){await stopLive();message("Live interrotta: "+err.message);}return;}
  if(live===l)setTimeout(()=>liveLoop(l),2000);
 }
 function startLive(){if(live||!known||!known.online)return;live={device:sel.value,key:uid(),owner:o.account(),renew:0,last:Date.now(),seq:null};el("remoteLiveBox").hidden=false;el("remoteLiveInfo").textContent="Richiesta anteprima…";buttons();liveLoop(live);}
 async function shoot(){
  if(shotBusy||!known||!known.online)return;const e=epoch,d=sel.value,k=uid();shotBusy=true;buttons();message("Scatto remoto richiesto…");
  try{if(!await a.action(d,"shot",k))throw Error("Un altro scatto è in corso.");
   const start=Date.now();let claimed=false;while(e===epoch&&Date.now()-start<(claimed?100000:22000)){const r=await a.control(d);if(r.shot_key===k){if(r.shot_status==="claimed")claimed=true;if(r.shot_status==="done"||r.shot_status==="error"){message(r.shot_message||r.shot_status);if(r.shot_status==="done"&&o.refresh){try{await o.refresh();}catch(_){}}return;}}await wait(1500);}
   if(e===epoch)message("Nessuna conferma dello scatto. Verifica stato e galleria prima di riprovare.");
  }catch(err){if(e===epoch)message(err.message);}finally{if(e===epoch){shotBusy=false;buttons();}}
 }
 async function sensitivity(){
  if(sensBusy||!known||!known.online)return;const e=epoch,k=uid(),d=sel.value,v=Number(el("remoteSensitivity").value);sensBusy=true;buttons();
  try{if(!await a.sensitivity(d,k,v))throw Error("Richiesta non accettata.");
   const start=Date.now();message("Invio sensibilità "+v+"%…");
   while(e===epoch&&Date.now()-start<18000){const r=await a.state(d);if(r&&r.state&&r.state.sensitivity_ack===k){render(r,null,true);message("Sensibilità "+r.state.sensitivity+"% applicata sull’iPad.");return;}await wait(1300);}
   if(e===epoch)message("Sensibilità non confermata dall’iPad.");
  }catch(err){if(e===epoch)message(err.message);}finally{if(e===epoch){sensBusy=false;buttons();}}
 }
 async function setPower(on){
  if(powerBusy||!known||!known.online||known.state.remote_enabled===false||known.state.power_control!==true||statusBusy||shotBusy||sensBusy||deviceBusy)return;
  const e=epoch,d=sel.value,k=uid(),owner=o.account();powerBusy=true;buttons();
  try{
   if(live)await stopLive();
   if(e!==epoch||owner!==o.account())return;
   message(on?"Richiesta avvio…":"Richiesta arresto…");
   if(!await a.power(d,"request",k,on))throw Error("Comando non accettato: verifica connessione, versione e richieste in corso.");
   const began=Date.now();let claimed=false;
   while(e===epoch&&owner===o.account()&&Date.now()-began<(claimed?85000:28000)){
    const c=await a.control(d);
    if(c.power_key===k){
     if(c.power_status==="claimed"){claimed=true;message(on?"Avvio in corso sul dispositivo…":"Arresto in corso sul dispositivo…");}
     if(c.power_status==="done"||c.power_status==="error"){
      const row=await a.state(d);
      if(e!==epoch||owner!==o.account())return;
      if(row){devicesCache=devicesCache.map(x=>x.device_id===d?{...x,...row}:x);render(row,null,true);paintCards();}
      const actual=row&&row.state,consistent=actual&&(on?actual.camera_active&&actual.monitor_requested:!actual.camera_active&&!actual.monitor_requested);
      message(c.power_status==="done"&&consistent?(c.power_message||"Comando eseguito."):c.power_status==="error"?(c.power_message||"Comando non riuscito."):"Comando ricevuto, ma stato attuale non confermato. Verifica stato.");
      return;
     }
    }
    await wait(1300);
   }
   if(e===epoch){known=null;message("Nessuna conferma dal dispositivo. Premi Verifica stato prima di riprovare.");}
  }catch(err){if(e===epoch){known=null;message(err.message);}}
  finally{if(e===epoch){powerBusy=false;buttons();}}
 }
 el("remotePowerOn").onclick=()=>setPower(true);el("remotePowerOff").onclick=()=>setPower(false);
 el("remoteStatus").onclick=verify;el("remoteLive").onclick=startLive;el("remoteStop").onclick=()=>stopLive();el("remoteShot").onclick=shoot;el("remoteApply").onclick=sensitivity;
 el("remoteSensitivity").oninput=()=>el("remoteSensValue").textContent=el("remoteSensitivity").value+"%";
 sel.onchange=()=>selectDevice(sel.value);el("remoteReload").onclick=reload;
 document.addEventListener("visibilitychange",()=>{if(document.hidden)stopLive();});window.addEventListener("pagehide",()=>stopLive());
 return {show(){root.hidden=false;buttons();reload();},hide(){audioPanel.reset();epoch++;stopLive(false);root.hidden=true;known=null;statusBusy=shotBusy=sensBusy=deviceBusy=powerBusy=false;devicesCache=[];el("remoteCards").replaceChildren();sel.replaceChildren();el("remoteMetrics").replaceChildren();message("Premi Verifica stato.");buttons();}};
}
window.BirdCamRemote={camera,viewer};
})();