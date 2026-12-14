(function () {
  "use strict";
  const settings = window.BIRDCAM_CLOUD || {};
  const base = (settings.url || "").replace(new RegExp("/$"), "");
  const key = settings.publishableKey || "";
  const enabled = /^https:\/\/.+\.supabase\.co$/.test(base) && !!key;
  const bucket = "birdcam-photos";
  const stateKey = "birdcam_cloud_session_v1";
  const doneKey = "birdcam_cloud_uploaded_v1";
  const deviceKey = "birdcam_cloud_device_v1";
  const device = localStorage.getItem(deviceKey) || (Date.now().toString(36) + Math.random().toString(36).slice(2));
  localStorage.setItem(deviceKey, device);
  let session = null, busy = false, timer = null;
  let manage = null,cloudGalleryOpen=false;
  const root = document.createElement("section");
  root.className = "panel";
  root.style.marginTop = "16px";
  root.innerHTML = '<h2>☁️ Condivisione remota (beta)</h2><p class="help">Invio automatico continuo della coda, un originale alla volta; nuovo tentativo ogni 15 secondi in caso di errore. Il backup locale viene liberato solo dopo verifica della copia cloud. Nessuna eliminazione automatica dal cloud.</p><div id="cloudAuth"><input id="cloudEmail" type="email" placeholder="Email" style="width:100%;margin-bottom:8px;padding:10px"><input id="cloudPassword" type="password" placeholder="Password" style="width:100%;margin-bottom:8px;padding:10px"><label id="cloudRememberLabel" style="display:flex;gap:8px;align-items:center;margin:8px 0 12px"><input type="checkbox" id="cloudRemember" style="width:18px;height:18px"> Rimani collegato su questo dispositivo</label><div class="actions"><button id="cloudLogin">Accedi</button><button id="cloudSignup">Crea account</button><button id="cloudLogout" style="display:none">Esci</button><button id="cloudSync">Invia foto in attesa</button></div></div><p id="cloudStatus" class="help" role="status"></p><p id="cloudLinkState" class="help" role="status">Collegamento cloud da verificare</p><button id="cloudCheck" type="button">Verifica sincronizzazione</button><div class="gallery" id="cloudGallery"></div><div class="actions"><button id="cloudRefresh">Apri elenco foto online</button><button id="cloudClose" hidden>Chiudi elenco online</button></div>';
  const main = document.querySelector("main.wrap");
  const footer = main.querySelector(".footer");
  main.insertBefore(root, footer);
  const el = id => document.getElementById(id);
  const status = text => { el("cloudStatus").textContent = text };
  const linkStatus = text => { el("cloudLinkState").textContent = text };
  function headers(token, json) {
    const h = { apikey: key, Authorization: "Bearer " + (token || key) };
    if (json) h["Content-Type"] = "application/json";
    return h;
  }
  // Bound both the HTTP request and the response body. A suspended network
  // request must not keep the sync or remote-control lock forever.
  async function boundedRequest(url,opts={},ms=12000){
    const controller=new AbortController();let timer;
    try{return await Promise.race([
      (async()=>{const r=await fetch(url,{...opts,signal:controller.signal});const raw=await r.text();return {ok:r.ok,status:r.status,json:async()=>JSON.parse(raw),text:async()=>raw};})(),
      new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error("Timeout rete: nuovo tentativo automatico"));},ms);})
    ]);}finally{clearTimeout(timer);}
  }
  async function request(path, opts) {
    const upload=opts&&opts.body instanceof Blob;
    const r=await boundedRequest(base+path,opts,upload?45000:12000);
    if(!r.ok){let msg="";try{const data=await r.json();msg=data.message||data.msg||data.error_description||data.error||"";}catch(_){}
      const e=Error(msg||("HTTP "+r.status));e.status=r.status;throw e;
    }
    return r;
  }
  function saved() { try { return JSON.parse(localStorage.getItem(doneKey + "_" + session.user.id) || "{}"); } catch (_) { return {}; } }
  function updateSession(s) {
    const previous = session && session.user.id;
    session = s;
    if (manage && (!s || previous !== s.user.id)) manage.reset();
    if (s && el("cloudRemember").checked) localStorage.setItem(stateKey, JSON.stringify(s)); else localStorage.removeItem(stateKey);
    el("cloudLogin").style.display = s ? "none" : "";
    el("cloudSignup").style.display = s ? "none" : "";
    el("cloudLogout").style.display = s ? "" : "none";
    el("cloudEmail").style.display = s ? "none" : "";
    el("cloudPassword").style.display = s ? "none" : "";
    el("cloudRememberLabel").style.display = s ? "none" : "";
    linkStatus(s ? "☁️ Account collegato. In attesa di foto da inviare." : "⚠️ Account non collegato: le foto restano soltanto sull’iPad finché non accedi.");
  }
  let refreshing=null;
  async function ensureToken() {
    if(!session)throw Error("Accedi prima di sincronizzare.");
    if(Date.now()<session.expires_at-60000)return session.access_token;
    if(refreshing)return refreshing;
    const old=session;
    refreshing=(async()=>{const r=await request("/auth/v1/token?grant_type=refresh_token",{method:"POST",headers:headers(null,true),body:JSON.stringify({refresh_token:old.refresh_token})});const d=await r.json();if(session!==old)throw Error("Sessione cambiata.");updateSession({...d,expires_at:Date.now()+d.expires_in*1000});return session.access_token;})();
    try{return await refreshing;}finally{refreshing=null;}
  }
  async function login(signup) {
    if (!enabled) return status("Condivisione non configurata: serve un progetto Supabase dedicato.");
    const email = el("cloudEmail").value.trim(), password = el("cloudPassword").value;
    if (!email || !password) return status("Inserisci email e password.");
    try {
      const path = signup ? ("/auth/v1/signup?redirect_to=" + encodeURIComponent(location.origin + "/Birdcam/birdcam-beta.html")) : "/auth/v1/token?grant_type=password";
      const r = await request(path, { method: "POST", headers: headers(null, true), body: JSON.stringify({ email, password }) });
      const d = await r.json();
      if (!d.access_token) return status("Controlla la tua email per confermare l'account, poi accedi.");
      updateSession({ ...d, expires_at: Date.now() + d.expires_in * 1000 });
      el("cloudPassword").value = "";
      status("Connesso. Invio fotografie in attesa…");
      await sync();
      await gallery();
    } catch (e) { status("Accesso non riuscito: " + e.message); }
  }
  function getCaptures(sent, legacy=false, after=null) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("birdcam_v1", 1);
      open.onupgradeneeded = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains("captures")) {
          const store = db.createObjectStore("captures", { keyPath: "id", autoIncrement: true });
          store.createIndex("date", "date");
        }
      };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("captures", "readonly");
        const items = [];
        const store = tx.objectStore("captures");
        const cursor = store.openKeyCursor(after===null?undefined:IDBKeyRange.lowerBound(after,true));
        let last=after,scanned=0;
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (!c) {last=null;return;}
          last=c.primaryKey;scanned++;
          if (Boolean(sent[device+"_"+last])!==legacy) {if(!legacy||scanned<500)c.continue();return;}
          const item=store.get(last);
          item.onsuccess=()=>{const x=item.result;if(x&&x.kind==="foto"){items.push(x);return;}if(!legacy||scanned<500)c.continue();};
          item.onerror=()=>reject(item.error);
        };
        cursor.onerror = () => reject(cursor.error);
        tx.oncomplete = () => {db.close();resolve(legacy?{items,last}:items);};
        tx.onabort=()=>{db.close();reject(tx.error||Error("Lettura backup interrotta"));};
        tx.onerror=()=>reject(tx.error);
      };
    });
  }
  async function checkLink() {
    if (!enabled) return linkStatus("Cloud non configurato.");
    if (!session) return linkStatus("⚠️ Accedi nella sezione Condivisione remota dell’iPad: al momento gli scatti restano soltanto locali.");
    try {
      const sent=saved();
      const pending=await getCaptures(sent);
      const token=await ensureToken();
      const r=await request("/storage/v1/object/list/"+bucket,{
        method:"POST",headers:headers(token,true),
        body:JSON.stringify({prefix:session.user.id,limit:1,offset:0})
      });
      await r.json();
      linkStatus("✅ Accesso cloud verificato. "+(pending.length?("Ci sono almeno "+pending.length+" foto in attesa di invio. Premi «Invia foto in attesa»."):"Nessuna foto locale in attesa di caricamento.")+" Safari deve restare aperto sull’iPad.");
    }catch(e){linkStatus("⚠️ Collegamento cloud: "+e.message+". Le foto restano salvate sull’iPad.");}
  }
  function notifiedEvents() {
    try { return JSON.parse(localStorage.getItem("birdcam_push_notified_v1_" + session.user.id) || "{}"); }
    catch (_) { return {}; }
  }
  function pendingEvents() {
    try { return JSON.parse(localStorage.getItem("birdcam_beta_push_queue_v1_" + session.user.id) || "{}"); }
    catch (_) { return {}; }
  }
  function savePending(events) { localStorage.setItem("birdcam_beta_push_queue_v1_" + session.user.id, JSON.stringify(events)); }
  function queueEvent(eventId) {
    if (!eventId || notifiedEvents()[eventId]) return;
    const pending = pendingEvents();
    if (!pending[eventId]) pending[eventId] = Date.now();
    savePending(pending);
  }
  async function flushPending(token) {
    const pending = pendingEvents();
    const ids = Object.keys(pending).sort((a,b)=>pending[a]-pending[b]).slice(0,10);
    for (const id of ids) {
      try {
        await notifyEvent(id, token);
        delete pending[id];
        savePending(pending);
      } catch(e) {
        status("Foto al sicuro nel cloud; ritenterò l'avviso push: "+e.message);
        break;
      }
    }
  }
  async function notifyEvent(eventId, token) {
    if (!eventId) return;
    const notified = notifiedEvents();
    if (notified[eventId]) return;
    const r = await request("/functions/v1/birdcam-push", {
      method: "POST", headers: headers(token, true), body: JSON.stringify({kind:"capture"})
    });
    const result = await r.json();
    // Accepted by the push endpoint (0 subscribers is valid until the Pixel opts in).
    notified[eventId] = Date.now();
    // Keep history bounded to avoid filling iPad localStorage.
    const keys = Object.keys(notified);
    if (keys.length > 500) {
      keys.sort((a,b)=>notified[a]-notified[b]);
      for (const key of keys.slice(0, keys.length-500)) delete notified[key];
    }
    localStorage.setItem("birdcam_push_notified_v1_" + session.user.id, JSON.stringify(notified));
    if (result.failed) status("Foto online; "+result.failed+" invii push non riusciti.");
  }
  let legacyAfter=null,legacyOwner=null;
  function assertOwner(owner){if(account()!==owner)throw Error("Account cambiato: backup conservato.");}
  async function verifyStored(item,owner,token){
    assertOwner(owner);
    const name=device+"_"+item.id+".jpg";
    const r=await request("/storage/v1/object/list/"+bucket,{method:"POST",headers:headers(token,true),body:JSON.stringify({prefix:owner,search:name,limit:100,offset:0})});
    const files=await r.json();
    assertOwner(owner);
    return Array.isArray(files)&&files.some(f=>f.name===name&&f.metadata&&Number(f.metadata.size)===item.blob.size&&item.blob.size>0);
  }
  async function discardVerified(item,owner,token){
    assertOwner(owner);
    const camera=window.BirdCamCamera;
    if(!camera||!camera.discardUploaded)throw Error("Backup locale non disponibile.");
    if(camera.localFavorite&&camera.localFavorite(item.id)){
      await request("/rest/v1/birdcam_favorites",{method:"POST",headers:{...headers(token,true),Prefer:"resolution=merge-duplicates"},body:JSON.stringify({user_id:owner,object_name:owner+"/"+device+"_"+item.id+".jpg"})});
    }
    assertOwner(owner);
    await camera.discardUploaded(item.id);
  }
  let retryAt=0, drainTimer=null;
  function scheduleDrain(){
    if(drainTimer!==null)return;
    drainTimer=setTimeout(()=>{drainTimer=null;sync();},250);
  }
  async function sync() {
    if (!enabled || !session || busy || !navigator.onLine || Date.now()<retryAt) return;
    busy=true;
    const owner=account();
    let count=0,cleaned=0,more=false;
    try {
      assertOwner(owner);
      const sent=saved();
      // Keep at most one photo Blob per iteration; never load the whole queue.
      for(let i=0;i<8;i++){
        const token=await ensureToken();assertOwner(owner);
        const items=await getCaptures(sent);assertOwner(owner);
        if(!items.length)break;
        const item=items[0],marker=device+"_"+item.id;
        const path=encodeURIComponent(owner)+"/"+encodeURIComponent(marker+".jpg");
        await request("/storage/v1/object/"+bucket+"/"+path,{method:"POST",headers:{...headers(token),"Content-Type":"image/jpeg","x-upsert":"false"},body:item.blob}).catch(e=>{if(e.status!==409&&!/already exists|duplicate/i.test(e.message))throw e;});
        if(!await verifyStored(item,owner,token))throw Error("Copia cloud non verificata: originale conservato.");
        assertOwner(owner);
        if(item.eventId)queueEvent(item.eventId);
        sent[marker]=true;
        localStorage.setItem(doneKey+"_"+owner,JSON.stringify(sent));
        await discardVerified(item,owner,token);
        count++;
        status("Invio in corso: "+count+" foto confermate in questo ciclo.");
      }
      // Clear old already-uploaded local copies too, only if still verified.
      if(legacyOwner!==owner){legacyOwner=owner;legacyAfter=null;}
      const token=await ensureToken();assertOwner(owner);
      const old=await getCaptures(sent,true,legacyAfter);assertOwner(owner);
      legacyAfter=old.last;
      for(const item of old.items){
        if(await verifyStored(item,owner,token)){await discardVerified(item,owner,token);cleaned++;}
      }
      assertOwner(owner);
      more=count===8||cleaned>0;
      status("Cloud collegato. "+count+" nuove foto confermate; "+cleaned+" vecchie copie verificate liberate.");
      linkStatus("✅ Cloud collegato; invio automatico attivo.");
      await flushPending(token);
      retryAt=0;
    } catch(e) {
      more=false;retryAt=Date.now()+15000;
      if(account()===owner&&/invalid refresh token|refresh token not found/i.test(e.message)){updateSession(null);status("Sessione scaduta: accedi nuovamente. Le foto restano sull’iPad.");return;}
      status("Invio sospeso: "+e.message+". Backup non confermato conservato.");
      linkStatus("⚠️ Sincronizzazione: "+e.message+". Nuovo tentativo automatico.");
    } finally {busy=false;if(more&&account()===owner&&navigator.onLine)scheduleDrain();}
  }

  // Quota guard for this private bucket. Storage Free quota is shared across the organization;
  // this is a BirdCam safety threshold, not an authoritative organization usage meter.
  const quotaBytes = 1024 * 1024 * 1024;
  let lastCleanup = 0;
  async function allOnline() {
    const token = await ensureToken(), files = [];
    let offset = 0;
    while (true) {
      const r = await request("/storage/v1/object/list/" + bucket, {
        method: "POST", headers: headers(token, true),
        body: JSON.stringify({prefix: session.user.id, limit: 100, offset, sortBy: {column: "created_at", order: "asc"}})
      });
      const page = await r.json();
      files.push(...page.filter(f => f.name && f.name.endsWith(".jpg")));
      if (page.length < 100) break;
      offset += 100;
      if (offset > 10000) throw Error("Troppi file da verificare: pulizia sospesa.");
    }
    return files.map(f => ({...f, path: session.user.id + "/" + f.name, bytes: Number(f.metadata?.size || 0)}));
  }
  async function favourites() {
    const token = await ensureToken();
    const r = await request("/rest/v1/birdcam_favorites?select=object_name&user_id=eq." + session.user.id, {headers: headers(token)});
    return new Set((await r.json()).map(x => x.object_name));
  }
  async function setFavourite(path, enabled) {
    const token = await ensureToken();
    if (enabled) {
      await request("/rest/v1/birdcam_favorites", {
        method: "POST", headers: {...headers(token, true), Prefer: "resolution=merge-duplicates"},
        body: JSON.stringify({user_id: session.user.id, object_name: path})
      });
    } else {
      await request("/rest/v1/birdcam_favorites?user_id=eq." + session.user.id + "&object_name=eq." + encodeURIComponent(path),
        {method: "DELETE", headers: headers(token)});
    }
  }
  async function cleanup() {
    if (!session || Date.now() - lastCleanup < 300000) return;
    lastCleanup = Date.now();
    const photos = await allOnline();
    if (photos.some(p => !p.bytes)) {status("Pulizia sospesa: dimensioni file mancanti."); return;}
    let bytesUsed = photos.reduce((sum, p) => sum + p.bytes, 0);
    if (bytesUsed < quotaBytes * .80) return;
    const keep = await favourites();
    const candidates = photos.filter(p => !keep.has(p.path)).sort((a,b) => new Date(a.created_at) - new Date(b.created_at));
    const token = await ensureToken();
    let removed = 0;
    for (const photo of candidates) {
      if (bytesUsed <= quotaBytes * .70) break;
      await request("/storage/v1/object/" + bucket, {
        method: "DELETE", headers: headers(token, true), body: JSON.stringify({prefixes: [photo.path]})
      });
      bytesUsed -= photo.bytes;
      removed++;
    }
    status("Pulizia cloud: " + removed + " foto vecchie eliminate. Le preferite sono protette." + (bytesUsed > quotaBytes*.70 ? " Spazio ancora alto: controlla i preferiti." : ""));
  }

  async function gallery() {
    if (!enabled || !session || !cloudGalleryOpen) return;
    try {
      const token = await ensureToken();
      const prefix = session.user.id;
      const r = await request("/storage/v1/object/list/" + bucket, {
        method: "POST", headers: headers(token,true),
        body: JSON.stringify({ prefix, limit: 20, offset: 0, sortBy: { column: "created_at", order: "desc" } })
      });
      const photos = (await r.json()).filter(x => x.name && x.name.endsWith(".jpg"));
      const fav = await favourites();
      el("cloudGallery").replaceChildren();
      manage.begin(photos.map(p=>prefix+"/"+p.name));
      for (const p of photos) {
        const path = prefix + "/" + p.name;
        const tile=document.createElement("div"),name=document.createElement("p"),open=document.createElement("button");
        name.textContent=new Date(p.created_at).toLocaleString("it-IT")+" · "+p.name;
        open.textContent="Apri originale";open.onclick=async()=>{try{const t=await ensureToken();const sr=await request("/storage/v1/object/sign/"+bucket+"/"+path.split("/").map(encodeURIComponent).join("/"),{method:"POST",headers:headers(t,true),body:JSON.stringify({expiresIn:600})});const signed=await sr.json();const a=document.createElement("a");a.href=base+"/storage/v1"+signed.signedURL;a.textContent="Visualizza fotografia";a.target="_blank";a.rel="noopener noreferrer";open.replaceWith(a);}catch(e){status(e.message);}};tile.append(name,open);
        const favourite = document.createElement("button");
        favourite.textContent = fav.has(path) ? "★ Preferita" : "☆ Preferita";
        favourite.addEventListener("click", async () => {
          try {await setFavourite(path, !fav.has(path)); await gallery();}
          catch(e) {status("Preferito non aggiornato: " + e.message);}
        });
        tile.appendChild(favourite);
        tile.appendChild(manage.tile(path));
        el("cloudGallery").appendChild(tile);
      }
      status("Fotografie online: " + photos.length + " (ultime 20 elencate). I comandi Elimina tutte operano sull’intero archivio.");
    } catch (e) { status("Impossibile leggere la galleria: " + e.message); }
  }
  const account=()=>session&&session.user.id;
  const ownPath=id=>account() ? account()+"/"+device+"_"+id+".jpg" : null;
  const removalOptions={account,list:allOnline,favorites:favourites,
    erase:async(paths,user)=>{const t=await ensureToken();if(account()!==user)throw Error("Account cambiato");await request("/storage/v1/object/"+bucket,{method:"DELETE",headers:headers(t,true),body:JSON.stringify({prefixes:paths})});},
    unfavorite:p=>setFavourite(p,false)};
  async function exclusive(fn){if(busy)throw Error("Sincronizzazione in corso: riprova dopo la fine dell’invio.");busy=true;try{return await fn();}finally{busy=false;}}
  async function removeCloud(paths,user,protect){return window.BirdCamManage.removeVerified(removalOptions,paths,user,protect);}
  window.BirdCamLocalCloud={account,ownPath,exclusive,removeCloud,list:allOnline,favorites:favourites,uploaded:id=>!!(session&&saved()[device+"_"+id]),markSent:ids=>{if(!session)throw Error("Account non collegato");const sent=saved();ids.forEach(id=>sent[device+"_"+id]=true);localStorage.setItem(doneKey+"_"+session.user.id,JSON.stringify(sent));},refresh:()=>gallery()};
  manage=window.BirdCamManage.controls({grid:el("cloudGallery"),account,list:allOnline,favorites:favourites,remove:(paths,user,protect)=>exclusive(()=>removeCloud(paths,user,protect)),refresh:gallery,status});
  if(window.BirdCamRemote&&window.BirdCamCamera)window.BirdCamRemote.camera({account,token:ensureToken,headers,request,device,camera:window.BirdCamCamera});
  el("cloudLogin").addEventListener("click", () => login(false));
  el("cloudSignup").addEventListener("click", () => login(true));
  el("cloudLogout").addEventListener("click", () => { updateSession(null); el("cloudGallery").replaceChildren(); status("Disconnesso."); });
  el("cloudSync").addEventListener("click", sync);
  el("cloudCheck").addEventListener("click", checkLink);
  window.addEventListener("birdcam-photo-saved", () => {
    if (session) sync();
    else linkStatus("⚠️ Foto salvata solo sull’iPad: effettua l'accesso in Condivisione remota.");
  });
  el("cloudRefresh").addEventListener("click",()=>{cloudGalleryOpen=true;el("cloudClose").hidden=false;gallery();});el("cloudClose").onclick=()=>{cloudGalleryOpen=false;el("cloudGallery").replaceChildren();manage.reset();el("cloudClose").hidden=true;};
  if (!enabled) {
    status("Funzione in preparazione: Supabase dedicato non ancora configurato. Nessun dato viene trasmesso.");
  } else {
    try {
      const old = JSON.parse(localStorage.getItem(stateKey) || "null");
      if (old && old.refresh_token && old.user && old.user.id) {
        el("cloudRemember").checked = true;
        updateSession(old);
      } else localStorage.removeItem(stateKey);
    } catch (_) { localStorage.removeItem(stateKey); }
    if (session) {
      ensureToken().then(() => { sync(); gallery(); checkLink(); }).catch(e => {
        if(/invalid refresh token|refresh token not found/i.test(e.message)){updateSession(null);status("Sessione scaduta. Accedi nuovamente.");}
        else status("Connessione temporaneamente non disponibile. Riprovo automaticamente: "+e.message);
      });
    }
    timer = setInterval(sync, 15000);
    window.addEventListener("online", ()=>{sync();checkLink();});
    document.addEventListener("visibilitychange",()=>{if(!document.hidden){sync();checkLink();}});
    window.addEventListener("pageshow",()=>{if(!document.hidden){sync();checkLink();}});
  }
})();