(function(){
"use strict";
function choose(items,mode,selected,fav,key){return items.filter(p=>mode==="all"||(mode==="nonfav"?!fav.has(key(p)):selected.has(key(p))));}
function confirmDelete(n,fav,mode,scope){
 return new Promise(resolve=>{
  const overlay=document.createElement("div");overlay.style.cssText="position:fixed;inset:0;z-index:10001;background:#000b;display:flex;align-items:center;justify-content:center;padding:16px";
  const panel=document.createElement("div");panel.style.cssText="max-width:420px;width:100%;background:#183226;color:#fff;padding:18px;border-radius:12px";panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","true");
  const title=document.createElement("h3");title.textContent="Eliminare "+n+" foto?";
  const detail=document.createElement("p");detail.textContent=scope+". Solo dal cloud. "+(mode==="nonfav"?"Le foto preferite saranno conservate. ":fav?fav+" preferite comprese. ":"")+"Le copie locali non vengono toccate.";
  const yes=document.createElement("button"),no=document.createElement("button");yes.type=no.type="button";yes.textContent="Elimina "+n+" foto";yes.style.cssText="background:#8c3030;color:white;margin-right:8px";no.textContent="Annulla";
  const finish=v=>{overlay.remove();resolve(v);};no.onclick=()=>finish(false);yes.onclick=()=>finish(true);
  if(mode==="all"||fav){const label=document.createElement("label"),input=document.createElement("input");input.placeholder="Scrivi ELIMINA";input.autocomplete="off";yes.disabled=true;input.oninput=()=>yes.disabled=input.value.trim().toUpperCase()!=="ELIMINA";label.textContent="Per confermare scrivi ELIMINA: ";label.appendChild(input);panel.append(title,detail,label,document.createElement("br"),no,yes);}else panel.append(title,detail,no,yes);
  overlay.appendChild(panel);document.body.appendChild(overlay);no.focus();
 });
}
function controls(o){
  const root=document.createElement("div");root.className="actions";root.style.margin="12px 0";root.hidden=true;root.style.display="none";
  const note=document.createElement("p");note.className="help";note.setAttribute("role","status");root.appendChild(note);
  let picked=new Set(),shown=[],owner=null,running=false,scope=null;
  function button(label,fn,danger){const b=document.createElement("button");b.type="button";b.textContent=label;if(danger){b.className="danger";b.style.background="#722f32";b.style.color="#fff";}b.onclick=fn;root.appendChild(b);return b;}
  function paint(){note.textContent=picked.size+" selezionate · "+(o.scopeLabel?o.scopeLabel():"Solo archivio cloud");selected.disabled=running||!picked.size;[all,nonfav,select,clear].forEach(b=>b.disabled=running);}
  function boxes(){o.grid.querySelectorAll("input[data-birdcam-path]").forEach(b=>b.checked=picked.has(b.getAttribute("data-birdcam-path")));paint();}
  const select=button("Seleziona visibili",()=>{shown.forEach(p=>picked.add(p));boxes();});
  const clear=button("Deseleziona",()=>{picked.clear();boxes();});
  const selected=button("Elimina selezionate",()=>run("selected"),true);
  const nonfav=button("Elimina tutte tranne ★",()=>run("nonfav"),true);
  const all=button("Elimina tutte",()=>run("all"),true);
  o.grid.parentNode.insertBefore(root,o.grid);
  async function run(mode){
    if(running||!o.account())return;
    running=true;paint();let message="";
    try{
      const account=o.account(),snapshotScope=o.scopeKey?o.scopeKey():null,items=await o.list(),fav=await o.favorites();
      if(account!==o.account()||(o.scopeKey&&snapshotScope!==o.scopeKey()))throw Error("Account o filtro cambiato: operazione annullata.");
      const targets=choose(items,mode,picked,fav,p=>p.path);
      if(!targets.length){message="Nessuna fotografia da eliminare.";return;}
      const n=targets.filter(p=>fav.has(p.path)).length;
      if(!await confirmDelete(targets.length,n,mode,o.scopeLabel?o.scopeLabel():"Tutte le fototrappole"))return;
      if(o.scopeKey&&snapshotScope!==o.scopeKey())throw Error("Filtro cambiato: operazione annullata.");
      const result=await o.remove(targets.map(p=>p.path),account,mode==="nonfav");
      result.removed.forEach(p=>picked.delete(p));
      message=result.removed.length+" foto eliminate dal cloud."+(result.remaining?" "+result.remaining+" non eliminate.":"")+(result.warning?" "+result.warning:"");
      await o.refresh();
    }catch(e){message="Eliminazione non completata: "+e.message;try{await o.refresh();}catch(_){}}
    finally{running=false;paint();if(message){note.textContent=message;o.status(message);}}
  }
  return {begin(paths){const account=o.account();const nextScope=o.scopeKey?o.scopeKey():null;if(owner!==account||scope!==nextScope){picked.clear();owner=account;scope=nextScope;}shown=paths;root.hidden=!account;root.style.display=account?"flex":"none";root.style.flexWrap="wrap";paint();},reset(){picked.clear();shown=[];owner=null;root.hidden=true;root.style.display="none";paint();},tile(path){const label=document.createElement("label");label.style.display="block";const check=document.createElement("input");check.type="checkbox";check.setAttribute("data-birdcam-path",path);check.checked=picked.has(path);check.onchange=()=>{if(running){check.checked=picked.has(path);return;}if(check.checked)picked.add(path);else picked.delete(path);paint();};label.appendChild(check);label.appendChild(document.createTextNode(" Seleziona"));return label;}};
}
async function removeVerified(o,paths,account,protect){
 if(!account||o.account()!==account)throw Error("Account non valido.");
 const unique=Array.from(new Set(paths));if(unique.some(p=>typeof p!=="string"||!p.startsWith(account+"/")||p.split("/").length!==2||!p.endsWith(".jpg")))throw Error("Percorso non valido.");
 const initial=new Set((await o.list()).map(p=>p.path));
 const wanted=unique.filter(p=>initial.has(p));let skipped=new Set(),warnings=[];
 async function allowed(batch){if(o.account()!==account)throw Error("Account cambiato.");if(!protect)return batch;const f=await o.favorites();return batch.filter(p=>{if(f.has(p)){skipped.add(p);return false;}return true;});}
 for(let i=0;i<wanted.length;i+=25){const batch=await allowed(wanted.slice(i,i+25));if(!batch.length)continue;try{await o.erase(batch,account);}catch(e){warnings.push(e.message);}}
 // Verify actual storage membership; if bulk returned success without removing everything,
 // retry only the exact existing paths with the single-object Storage API.
 let remaining=new Set((await o.list()).map(p=>p.path));
 if(o.eraseOne){for(const p of wanted.filter(p=>remaining.has(p)&&!skipped.has(p))){if(!(await allowed([p])).length)continue;try{await o.eraseOne(p,account);}catch(e){warnings.push(e.message);}}}
 if(o.account()!==account)throw Error("Account cambiato: impossibile verificare il risultato.");
 remaining=new Set((await o.list()).map(p=>p.path));const removed=wanted.filter(p=>!remaining.has(p));
 if(!protect)for(const p of removed){try{if(o.account()===account)await o.unfavorite(p);}catch(e){warnings.push("Riferimento preferito non rimosso.");}}
 const failed=wanted.filter(p=>remaining.has(p)&&!skipped.has(p)).length;
 return {removed,remaining:failed,warning:(skipped.size?skipped.size+" nuove preferite protette. ":"")+(failed?(warnings[0]||"Il server non ha rimosso tutti i file."):"")};
}
window.BirdCamManage={controls,removeVerified,choose};
})();