(function(){
"use strict";
function choose(items,mode,selected,fav,key){return items.filter(p=>mode==="all"||(mode==="nonfav"?!fav.has(key(p)):selected.has(key(p))));}
function controls(o){
  const root=document.createElement("div");root.className="actions";root.style.margin="12px 0";root.hidden=true;root.style.display="none";
  const note=document.createElement("p");note.className="help";note.setAttribute("role","status");root.appendChild(note);
  let picked=new Set(),shown=[],owner=null,running=false;
  function button(label,fn,danger){const b=document.createElement("button");b.type="button";b.textContent=label;if(danger){b.className="danger";b.style.background="#722f32";b.style.color="#fff";}b.onclick=fn;root.appendChild(b);return b;}
  function paint(){note.textContent=picked.size+" selezionate · Operazioni sul solo archivio cloud";selected.disabled=running||!picked.size;[all,nonfav,select,clear].forEach(b=>b.disabled=running);}
  function boxes(){o.grid.querySelectorAll("input[data-birdcam-path]").forEach(b=>b.checked=picked.has(b.getAttribute("data-birdcam-path")));paint();}
  const select=button("Seleziona visibili",()=>{shown.forEach(p=>picked.add(p));boxes();});
  const clear=button("Deseleziona",()=>{picked.clear();boxes();});
  const selected=button("Elimina selezionate",()=>run("selected"),true);
  const nonfav=button("Elimina tutte tranne preferite",()=>run("nonfav"),true);
  const all=button("Elimina tutte",()=>run("all"),true);
  o.grid.parentNode.insertBefore(root,o.grid);
  async function run(mode){
    if(running||!o.account())return;
    running=true;paint();let message="";
    try{
      const account=o.account(),items=await o.list(),fav=await o.favorites();
      if(account!==o.account())throw Error("Account cambiato: operazione annullata.");
      const targets=choose(items,mode,picked,fav,p=>p.path);
      if(!targets.length){message="Nessuna fotografia da eliminare.";return;}
      const n=targets.filter(p=>fav.has(p.path)).length;
      if(!confirm("Eliminare DEFINITIVAMENTE "+targets.length+" fotografie dal CLOUD? "+(n?n+" sono preferite. ":"")+"Le copie locali non saranno cancellate."))return;
      if(n||mode==="all"){if(prompt("Per confermare scrivi ELIMINA")!=="ELIMINA")return;}
      const result=await o.remove(targets.map(p=>p.path),account,mode==="nonfav");
      result.removed.forEach(p=>picked.delete(p));
      message=result.removed.length+" foto eliminate dal cloud."+(result.remaining?" "+result.remaining+" non eliminate.":"")+(result.warning?" "+result.warning:"");
      await o.refresh();
    }catch(e){message="Eliminazione non completata: "+e.message;try{await o.refresh();}catch(_){}}
    finally{running=false;paint();if(message)o.status(message);}
  }
  return {begin(paths){const account=o.account();if(owner!==account){picked.clear();owner=account;}shown=paths;root.hidden=!account;root.style.display=account?"flex":"none";root.style.flexWrap="wrap";paint();},reset(){picked.clear();shown=[];owner=null;root.hidden=true;root.style.display="none";paint();},tile(path){const label=document.createElement("label");label.style.display="block";const check=document.createElement("input");check.type="checkbox";check.setAttribute("data-birdcam-path",path);check.checked=picked.has(path);check.onchange=()=>{if(running){check.checked=picked.has(path);return;}if(check.checked)picked.add(path);else picked.delete(path);paint();};label.appendChild(check);label.appendChild(document.createTextNode(" Seleziona"));return label;}};
}
async function removeVerified(o,paths,account,protect){
  if(!account||o.account()!==account)throw Error("Account non valido.");
  const unique=Array.from(new Set(paths));if(unique.some(p=>typeof p!=="string"||!p.startsWith(account+"/")||p.split("/").length!==2||!p.endsWith(".jpg")))throw Error("Percorso non valido.");
  const snapshot=new Set((await o.list()).map(p=>p.path));
  let targets=unique.filter(p=>snapshot.has(p)),warning="";
  if(protect){const fav=await o.favorites();targets=targets.filter(p=>!fav.has(p));}
  for(let i=0;i<targets.length;i+=50){
    if(o.account()!==account){warning="Account cambiato: invio interrotto.";break;}
    try{await o.erase(targets.slice(i,i+50),account);}catch(e){warning=e.message;break;}
  }
  if(o.account()!==account)throw Error("Account cambiato: impossibile verificare il risultato.");
  const remaining=new Set((await o.list()).map(p=>p.path));
  const removed=targets.filter(p=>!remaining.has(p));
  for(const p of removed){try{if(o.account()===account)await o.unfavorite(p);}catch(e){warning="Foto eliminate; alcuni riferimenti ai preferiti non rimossi.";}}
  return {removed,remaining:unique.length-removed.length,warning};
}
window.BirdCamManage={controls,removeVerified,choose};
})();