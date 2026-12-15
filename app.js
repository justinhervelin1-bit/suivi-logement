/* Suivi logement — application autonome (GitHub Pages).
   Données : localStorage du navigateur. Synchronisation optionnelle avec une feuille Google (Code.gs). */
(function(){
"use strict";
var LS="suivi-logement-v1", LSCFG="suivi-logement-sync";
var AVIS=["NOUVEAU","TOP","OK","A VOIR","BOF"];
var SUIVI=["À contacter","Mail envoyé","Réponse reçue","Visite prévue","Visité","Dossier déposé","Plus disponible"];
var state={biens:{},supprimes:{}}, cfg={url:"",key:""}, loaded=false, pending=false, statFilter="", syncTimer=null, syncing=false;
var $=function(id){return document.getElementById(id)};
function h(tag,attrs,kids){var e=document.createElement(tag);if(attrs)for(var k in attrs){var v=attrs[k];if(v==null||v===false)continue;if(k==="text")e.textContent=v;else if(k==="cls")e.className=v;else if(k.slice(0,2)==="on")e.addEventListener(k.slice(2),v);else if(k==="value")e.value=v;else if(k==="checked")e.checked=!!v;else e.setAttribute(k,v===true?"":v)}
  (kids||[]).forEach(function(c){if(c!=null)e.appendChild(typeof c==="string"?document.createTextNode(c):c)});return e}
function toast(t){var e=$("toast");e.textContent=t;e.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(function(){e.hidden=true},3500)}
function note(t){var n=$("note");n.textContent=t||"";n.hidden=!t}
function today(){var d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")}
function frDate(s){if(!s)return"";var p=String(s).split("-");return p.length===3?p[2]+"/"+p[1]+"/"+p[0]:s}
function days(s){if(!s)return null;var d=new Date(s+"T12:00:00");return Math.floor((Date.now()-d.getTime())/864e5)}
function norm(s){return String(s||"").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"")}
function slug(s){return norm(s).replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,90)||"x"}
function num(v){if(v==null||v==="")return null;var n=typeof v==="number"?v:parseFloat(String(v).replace(/\s/g,"").replace(",","."));return isFinite(n)?n:null}
function specific(u){return !!u&&/^https:\/\//.test(u)&&!/\/cl\/|\/recherche/.test(u)&&/\/ad\/|\/annonces?\/|\/fiches\/|\/listings\/|\/offre\/|\d{6,}/.test(u)}
function keyOf(b){if(specific(b.url))return slug(b.url.replace(/^https:\/\/(www\.)?/,"").split("?")[0]);return slug([b.ville,b.type,b.surface==null?"":Math.round(b.surface),b.loyer==null?"":b.loyer].join("-"))}
function sig(b){if(b.surface==null||b.loyer==null||!b.ville)return null;return norm(b.ville)+"|"+Math.round(b.surface)+"|"+Math.round(b.loyer)}
function has(t,w){return norm(t).indexOf(w)>=0}
function hasExt(b){var e=b.exterieur||"";return has(e,"jardin")||has(e,"terrasse")||has(e,"cour")||has(e,"balcon")||has(e,"loggia")}
function score(b){var s=0;if(b.baignoire==="Oui")s+=3;else if(b.baignoire==="À confirmer")s+=1.5;
  if(b.type==="Maison")s+=2;if(b.surface!=null){if(b.surface>=70)s+=2;else if(b.surface>=65)s+=1}
  if(hasExt(b))s+=2;if(has(b.cuisine,"equipee"))s+=1;if(b.grandeSdb)s+=1;if(b.meuble==="Oui")s-=1;return Math.max(0,Math.min(10,s))}
function relance(b){var d=days(b.dateContact);return b.suivi==="Mail envoyé"&&d!=null&&d>=3?d:null}
function ids(){return Object.keys(state.biens)}

/* ---------- stockage local ---------- */
function loadLocal(){try{var s=JSON.parse(localStorage.getItem(LS)||"null");if(s&&s.biens){state={biens:s.biens,supprimes:s.supprimes||{}};return true}}catch(e){}return false}
function saveLocal(){try{localStorage.setItem(LS,JSON.stringify(state))}catch(e){note("Ce navigateur refuse d'enregistrer les données (navigation privée ?). Les modifications seront perdues à la fermeture.")}}
function changed(){saveLocal();render();planSync()}
function patch(id,data){var b=state.biens[id];if(!b)return;for(var k in data)b[k]=data[k];b.maj=Date.now();saveLocal();planSync();refreshCard(id)}
function bury(id,doublon){var b=state.biens[id];if(!b)return;
  state.supprimes[id]={ville:b.ville||"",type:b.type||"",surface:b.surface==null?null:b.surface,loyer:b.loyer==null?null:b.loyer,url:b.url||"",sig:sig(b),date:today(),maj:Date.now(),doublon:!!doublon};
  delete state.biens[id]}

/* ---------- synchronisation (feuille Google, optionnelle) ---------- */
function merge(a,b){var out={biens:{},supprimes:{}};
  [a,b].forEach(function(s){["biens","supprimes"].forEach(function(col){var src=(s&&s[col])||{};for(var id in src){var cur=out[col][id];if(!cur||(src[id].maj||0)>(cur.maj||0))out[col][id]=src[id]}})});
  for(var id in out.supprimes){var x=out.biens[id];if(x){if((x.maj||0)<=(out.supprimes[id].maj||0))delete out.biens[id];else delete out.supprimes[id]}}
  return out}
function setStatus(t){$("sync-status").textContent=t}
function hhmm(){var d=new Date();return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0")}
function sync(manual){
  if(!cfg.url){if(manual)toast("Synchronisation non configurée");return Promise.resolve(false)}
  if(syncing)return Promise.resolve(false);syncing=true;setStatus("Synchronisation en cours…");
  return fetch(cfg.url,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({key:cfg.key,state:state})})
    .then(function(r){return r.json()})
    .then(function(res){if(!res||res.error||!res.state)throw new Error(res&&res.error||"réponse vide");
      var before=JSON.stringify(state);state=merge(state,res.state);if(JSON.stringify(state)!==before){saveLocal();render()}setStatus("Synchronisé à "+hhmm());if(manual)toast("Synchronisation terminée");return true})
    .catch(function(e){setStatus("Synchronisation impossible ("+(e&&e.message==="cle"?"mot de passe refusé":e&&e.message==="config"?"mot de passe non défini dans les paramètres du script":"feuille injoignable")+") · données gardées sur cet appareil");if(manual)toast("Synchronisation impossible");return false})
    .then(function(ok){syncing=false;return ok})}
function planSync(){if(!cfg.url)return;clearTimeout(syncTimer);syncTimer=setTimeout(function(){sync(false)},2500)}
function loadCfg(){try{var c=JSON.parse(localStorage.getItem(LSCFG)||"null");if(c&&c.url)cfg=c}catch(e){}}
$("btn-sync").addEventListener("click",function(){
  var url=h("input",{type:"url",id:"s-url",placeholder:"https://script.google.com/macros/s/…/exec",value:cfg.url||""}),key=h("input",{type:"password",id:"s-key",placeholder:"Celui des paramètres du script",value:cfg.key||"",autocomplete:"off"}),err=h("p",{cls:"note",hidden:true});
  modal("Synchronisation entre appareils",[
    h("p",{text:"Sans réglage, les données restent dans ce navigateur. Pour les retrouver sur ton téléphone et ton ordinateur, colle ici l'adresse de l'application web Apps Script et son mot de passe (voir le fichier README). À faire une fois sur chaque appareil."}),
    h("label",{cls:"f"},["Adresse de l'application web",url]),h("label",{cls:"f"},["Mot de passe",key]),err],
    [{label:"Fermer"},{label:"Désactiver",fn:function(){cfg={url:"",key:""};try{localStorage.removeItem(LSCFG)}catch(e){}setStatus("Données enregistrées sur cet appareil")}},
     {label:"Enregistrer et synchroniser",cls:"primary",keep:true,fn:function(){var u=url.value.trim();
        if(!/^https:\/\/script\.google\.com\/.+\/exec$/.test(u)){err.textContent="L'adresse doit commencer par https://script.google.com/ et finir par /exec.";err.hidden=false;return}
        cfg={url:u,key:key.value.trim()};try{localStorage.setItem(LSCFG,JSON.stringify(cfg))}catch(e){}closeModal();sync(true)}}])});

/* ---------- fenêtres ---------- */
function modal(title,body,buttons){var root=$("modal-root");root.textContent="";
  var box=h("div",{cls:"box",role:"dialog","aria-modal":"true","aria-label":title},[h("h3",{text:title})].concat(body||[]));
  var btns=h("div",{cls:"btns"});buttons.forEach(function(b){btns.appendChild(h("button",{cls:b.cls||"",text:b.label,onclick:function(){if(b.keep!==true)root.textContent="";if(b.fn)b.fn()}}))});
  box.appendChild(btns);root.appendChild(h("div",{cls:"modal"},[box]));var f=btns.querySelector("button");if(f)f.focus();return box}
function closeModal(){$("modal-root").textContent=""}
document.addEventListener("keydown",function(e){if(e.key==="Escape")closeModal()});

/* ---------- rendu ---------- */
function visible(){var q=norm($("q").value),fa=$("f-avis").value,fs=$("f-suivi").value,arr=[];
  ids().forEach(function(id){var b=state.biens[id];
    if(fa&&(b.avis||"NOUVEAU")!==fa)return;
    if(fs){if(fs==="__none"){if(b.suivi)return}else if(b.suivi!==fs)return}
    if($("f-maison").checked&&b.type!=="Maison")return;
    if($("f-70").checked&&!(b.surface>=70))return;
    if($("f-ext").checked&&!hasExt(b))return;
    if(statFilter==="relance"&&relance(b)==null)return;
    if(statFilter==="acontacter"&&!((b.avis==="TOP"||b.avis==="OK")&&(!b.suivi||b.suivi==="À contacter")))return;
    if(q&&norm([b.ville,b.type,b.detail,b.commentaire,b.exterieur,b.cuisine,b.source].join(" ")).indexOf(q)<0)return;
    arr.push([id,b])});
  var mode=$("sort").value,rank=function(b){var i=["TOP","OK","A VOIR","NOUVEAU","BOF"].indexOf(b.avis||"NOUVEAU");return i<0?9:i};
  arr.sort(function(x,y){var a=x[1],b=y[1];
    if(mode==="loyer")return (a.loyer==null?1e9:a.loyer)-(b.loyer==null?1e9:b.loyer);
    if(mode==="surface")return (b.surface||0)-(a.surface||0);
    if(mode==="date")return String(b.ajoute||"").localeCompare(String(a.ajoute||""));
    if(mode==="avis"&&rank(a)!==rank(b))return rank(a)-rank(b);
    return score(b)-score(a)||(a.loyer||0)-(b.loyer||0)});
  return arr}
function stats(){var c={tot:0,top:0,nouv:0,acont:0,mail:0,rel:0,vis:0};
  ids().forEach(function(id){var b=state.biens[id];c.tot++;if(b.avis==="TOP")c.top++;if((b.avis||"NOUVEAU")==="NOUVEAU")c.nouv++;
    if((b.avis==="TOP"||b.avis==="OK")&&(!b.suivi||b.suivi==="À contacter"))c.acont++;
    if(b.suivi==="Mail envoyé")c.mail++;if(relance(b)!=null)c.rel++;if(b.suivi==="Visite prévue")c.vis++});
  var defs=[["tot","Annonces suivies","",""],["nouv","Nouvelles à trier","avis","NOUVEAU"],["top","Notées TOP","avis","TOP"],["acont","TOP et OK à contacter","stat","acontacter"],["mail","Mails envoyés","suivi","Mail envoyé"],["rel","À relancer","stat","relance"],["vis","Visites prévues","suivi","Visite prévue"]];
  var box=$("stats");box.textContent="";
  defs.forEach(function(d){var on=(d[2]==="stat"&&statFilter===d[3])||(d[2]==="avis"&&$("f-avis").value===d[3]&&!statFilter)||(d[2]==="suivi"&&$("f-suivi").value===d[3]);
    box.appendChild(h("button",{cls:"stat"+(on?" on":""),"aria-pressed":on?"true":"false",onclick:function(){
      var was=on;statFilter="";$("f-avis").value="";$("f-suivi").value="";
      if(!was){if(d[2]==="stat")statFilter=d[3];if(d[2]==="avis")$("f-avis").value=d[3];if(d[2]==="suivi")$("f-suivi").value=d[3]}
      render(true)}},[h("b",{text:String(c[d[0]])}),h("span",{text:d[1]})]))})}
function cardLeft(id,b){
  var sc=score(b),rel=relance(b);
  var head=h("div",{cls:"head"},[h("h2",{text:(b.ville||"Ville ?")+" · "+(b.type||"?")}),
    h("span",{cls:"price",text:b.loyer!=null?Math.round(b.loyer).toLocaleString("fr-FR")+" €":"Loyer ?"}),
    h("span",{cls:"meta",text:[b.surface!=null?String(b.surface).replace(".",",")+" m²":"surface ?",b.chambres!=null?b.chambres+" ch.":"chambres ?",b.surface&&b.loyer?(b.loyer/b.surface).toFixed(1).replace(".",",")+" €/m²":null].filter(Boolean).join(" · ")}),
    h("span",{cls:"score",title:"Score sur 10",text:String(sc).replace(".",",")+"/10"})]);
  var chips=h("div",{cls:"chips"},[
    h("span",{cls:"chip "+(b.baignoire==="Oui"?"good":b.baignoire==="À confirmer"?"warn":""),text:"Baignoire : "+(b.baignoire||"non indiqué")}),
    h("span",{cls:"chip "+(hasExt(b)?"good":"bad"),text:"Extérieur : "+(b.exterieur||"non précisé")}),
    h("span",{cls:"chip",text:"Cuisine : "+(b.cuisine||"non précisé")}),
    b.meuble==="Oui"?h("span",{cls:"chip warn",text:"Meublé"}):null,
    b.surface!=null&&b.surface<65?h("span",{cls:"chip bad",text:"Moins de 65 m²"}):null,
    rel!=null?h("span",{cls:"chip bad",text:"À relancer (mail il y a "+rel+" j)"}):null]);
  var link=/^https:\/\//.test(b.url||"")?h("a",{href:b.url,target:"_blank",rel:"noopener noreferrer",text:specific(b.url)?"Voir l'annonce ›":"Voir la page de résultats ›"}):h("span",{cls:"meta",text:"Pas de lien"});
  return h("div",{cls:"infos"},[head,chips,b.detail?h("p",{cls:"detail",text:b.detail}):null,
    h("div",null,[link,h("span",{cls:"src",text:[b.source,b.ajoute?"ajoutée le "+frDate(b.ajoute):null].filter(Boolean).join(" · ")})])])}
/* Après une saisie : on met à jour la partie gauche de la fiche et les compteurs, sans reconstruire la liste (les champs en cours de saisie restent en place). */
function refreshCard(id){var b=state.biens[id],el=document.querySelector('.card[data-id="'+id+'"]');stats();if(!b||!el)return;
  el.replaceChild(cardLeft(id,b),el.firstChild);
  [["suivi-",b.suivi||""],["dc-",b.dateContact||""],["dv-",b.dateVisite||""]].forEach(function(x){var c=$(x[0]+id);if(c&&c!==document.activeElement&&c.value!==x[1])c.value=x[1]})}
function card(id,b0){
  var b=b0,live=function(){return state.biens[id]||b0};
  var left=cardLeft(id,b);
  var avis=h("select",{id:"avis-"+id,onchange:function(e){var v=e.target.value;
    b=live();if(v==="NOK"){e.target.value=AVIS.indexOf(b.avis)>=0?b.avis:"NOUVEAU";
      modal("Supprimer définitivement cette annonce ?",[h("p",{text:(b.ville||"")+" · "+(b.type||"")+(b.loyer!=null?" · "+b.loyer+" €":"")+". Elle disparaît de la liste avec son suivi et ses commentaires, et ne reviendra pas lors d'un prochain import."})],
        [{label:"Non, la garder"},{label:"Oui, supprimer",cls:"danger",fn:function(){bury(id,false);changed();toast("Annonce supprimée définitivement")}}]);return}
    patch(id,{avis:v})}});
  AVIS.concat(["NOK"]).forEach(function(a){avis.appendChild(h("option",{value:a,text:a==="NOK"?"NOK (supprimer)":a}))});avis.value=AVIS.indexOf(b.avis)>=0?b.avis:"NOUVEAU";
  var suivi=h("select",{id:"suivi-"+id,onchange:function(e){var v=e.target.value,p={suivi:v};b=live();if(v==="Mail envoyé"&&!b.dateContact)p.dateContact=today();patch(id,p)}});
  suivi.appendChild(h("option",{value:"",text:"Pas commencé"}));SUIVI.forEach(function(s){suivi.appendChild(h("option",{value:s,text:s}))});suivi.value=b.suivi||"";
  var right=h("div",{cls:"suivi"},[
    h("div",{cls:"row"},[h("label",{cls:"f"},["Mon avis",avis]),h("label",{cls:"f"},["Étape",suivi])]),
    h("div",{cls:"row"},[
      h("label",{cls:"f"},["Contact le",h("input",{type:"date",id:"dc-"+id,value:b.dateContact||"",onchange:function(e){patch(id,{dateContact:e.target.value})}})]),
      h("label",{cls:"f"},["Visite le",h("input",{type:"date",id:"dv-"+id,value:b.dateVisite||"",onchange:function(e){var p={dateVisite:e.target.value};b=live();if(e.target.value&&(!b.suivi||b.suivi==="À contacter"||b.suivi==="Mail envoyé"||b.suivi==="Réponse reçue"))p.suivi="Visite prévue";patch(id,p)}})])]),
    h("label",{cls:"f"},["Commentaires",h("textarea",{id:"com-"+id,placeholder:"Contact, réponse du propriétaire, impressions de visite…",value:b.commentaire||"",oninput:function(e){var c=live();c.commentaire=e.target.value;c.maj=Date.now();saveLocal();planSync()}})]),
    h("label",{cls:"chk"},[h("input",{type:"checkbox",id:"sdb-"+id,checked:!!b.grandeSdb,onchange:function(e){patch(id,{grandeSdb:e.target.checked})}}),"Grande salle de bains"])]);
  return h("article",{cls:"card","data-id":id},[left,right])}
function render(force){
  var list=$("list"),a=document.activeElement;
  if(!force&&a&&list.contains(a)&&(a.tagName==="TEXTAREA"||(a.tagName==="INPUT"&&a.type!=="checkbox"))){pending=true;stats();return}
  pending=false;var fid=a&&list.contains(a)?a.id:null,y=window.scrollY;
  stats();list.textContent="";
  if(!loaded){list.appendChild(h("div",{cls:"empty",text:"Chargement des annonces…"}));return}
  var arr=visible();
  if(!ids().length)list.appendChild(h("div",{cls:"empty",text:"Aucune annonce pour l'instant. Importe ton classeur Excel ou ajoute une annonce à la main."}));
  else if(!arr.length)list.appendChild(h("div",{cls:"empty",text:"Aucune annonce ne correspond à ces filtres."}));
  arr.forEach(function(x){list.appendChild(card(x[0],x[1]))});
  if(fid&&$(fid))$(fid).focus({preventScroll:true});window.scrollTo(0,y)}
$("list").addEventListener("focusout",function(){setTimeout(function(){if(pending&&!$("list").contains(document.activeElement))render()},0)});
["q","f-avis","f-suivi","sort","f-maison","f-70","f-ext"].forEach(function(id){$(id).addEventListener(id==="q"?"input":"change",function(){if(id==="f-avis"||id==="f-suivi")statFilter="";try{localStorage.setItem("sl-sort",$("sort").value)}catch(e){}render(true)})});
AVIS.forEach(function(a){$("f-avis").appendChild(h("option",{value:a,text:a}))});
$("f-suivi").appendChild(h("option",{value:"__none",text:"Pas commencé"}));SUIVI.forEach(function(s){$("f-suivi").appendChild(h("option",{value:s,text:s}))});
try{var sv=localStorage.getItem("sl-sort");if(sv)$("sort").value=sv}catch(e){}

/* ---------- import Excel ---------- */
function cellDate(v,fallback){if(v==null||v==="")return fallback;
  if(v instanceof Date){var d=new Date(v.getTime()+12*36e5);return d.getUTCFullYear()+"-"+String(d.getUTCMonth()+1).padStart(2,"0")+"-"+String(d.getUTCDate()).padStart(2,"0")}
  var s=String(v).trim(),m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);if(m)return m[0];m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);if(m)return m[3]+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0");return fallback}
function parseBook(buf){var wb=XLSX.read(buf,{type:"array",cellDates:true}),name=wb.SheetNames.indexOf("Annonces")>=0?"Annonces":wb.SheetNames[0],ws=wb.Sheets[name];
  if(!ws||!ws["!ref"])return [];var r=XLSX.utils.decode_range(ws["!ref"]),col={},out=[];
  function cell(R,C){return ws[XLSX.utils.encode_cell({r:R,c:C})]}
  for(var C=r.s.c;C<=r.e.c;C++){var hc=cell(r.s.r,C);if(hc&&hc.v!=null)col[norm(hc.v).trim()]=C}
  function find(){for(var i=0;i<arguments.length;i++){for(var k in col)if(k.indexOf(arguments[i])===0)return col[k]}return -1}
  var ix={date:find("ajoute"),ville:find("ville"),type:find("type"),bien:find("bien"),surf:find("surface"),ch:find("chambres"),loyer:find("loyer"),bain:find("baignoire"),ext:find("exterieur"),cui:find("cuisine"),meu:find("meuble"),det:find("detail"),lien:find("lien"),src:find("source"),url:find("url"),avis:find("mon avis"),suivi:find("mon suivi"),sdb:find("grande salle"),dc:find("contact le"),dv:find("visite le"),com:find("commentaires")};
  function val(R,k){if(ix[k]<0)return null;var c=cell(R,ix[k]);return c&&c.v!=null&&c.v!==""?c.v:null}
  for(var R=r.s.r+1;R<=r.e.r;R++){var ville=val(R,"ville");if(!ville)continue;
    var b={ajoute:cellDate(val(R,"date"),today()),ville:String(ville).trim(),type:val(R,"type")?String(val(R,"type")).trim():"",surface:num(val(R,"surf")),chambres:num(val(R,"ch")),loyer:num(val(R,"loyer")),
      baignoire:String(val(R,"bain")||"Non indiqué"),exterieur:String(val(R,"ext")||""),cuisine:String(val(R,"cui")||""),meuble:String(val(R,"meu")||"Non"),detail:String(val(R,"det")||""),source:String(val(R,"src")||""),url:""};
    var bien=val(R,"bien");if(bien){bien=String(bien);b.detail=b.detail||bien;var m;
      if(!b.type){m=bien.match(/^\s*(Maison|[FT]\d)/i);b.type=m?(/^maison/i.test(m[1])?"Maison":m[1].toUpperCase().replace("T","F")):""}
      if(b.surface==null){m=bien.match(/(\d+(?:[.,]\d+)?)\s*m²/);if(m)b.surface=num(m[1])}
      if(b.chambres==null){m=bien.match(/(\d)\s*chambres?/);if(m)b.chambres=num(m[1])}
      if(/MEUBLÉ/.test(bien))b.meuble="Oui"}
    var u=val(R,"url"),lc=ix.lien>=0?cell(R,ix.lien):null;if(lc&&lc.l&&lc.l.Target)u=lc.l.Target;else if(!u&&lc&&/^https:\/\//.test(String(lc.v||"")))u=lc.v;
    b.url=/^https:\/\//.test(String(u||""))?String(u):"";
    var avRaw=String(val(R,"avis")||"").trim(),av=avRaw.toUpperCase();b._nok=av.indexOf("NOK")===0;b.avis=av.indexOf("TOP")===0?"TOP":AVIS.indexOf(av)>=0?av:"NOUVEAU";
    var sv=String(val(R,"suivi")||"").trim();b.suivi=SUIVI.indexOf(sv)>=0?sv:"";
    b.dateContact=cellDate(val(R,"dc"),"");b.dateVisite=cellDate(val(R,"dv"),"");
    b.commentaire=String(val(R,"com")||"")||(/^TOP\s*\(/i.test(avRaw)?avRaw.replace(/^TOP\s*/i,"").replace(/^\(|\)$/g,""):"");
    b.grandeSdb=String(val(R,"sdb")||"").trim().toLowerCase()==="oui";
    out.push(b)}
  return out}
function planImport(rows){var bySig={},goneSig={},plan={add:[],upd:[],nok:[],skipDel:0,skipNok:0,dup:0,same:0},seen={};
  ids().forEach(function(id){var s=sig(state.biens[id]);if(s)bySig[s]=id});
  for(var g in state.supprimes){var t=state.supprimes[g];if(t.sig&&!t.doublon)goneSig[t.sig]=1}
  rows.forEach(function(b){var id=keyOf(b),s=sig(b);
    if(b._nok){plan.skipNok++;if(!state.biens[id]&&!(s&&bySig[s])&&!state.supprimes[id]&&!(s&&goneSig[s])&&!seen["n:"+id]){seen["n:"+id]=1;plan.nok.push([id,b])}return}
    if(seen[id]||(s&&seen["s:"+s])){plan.dup++;return}seen[id]=1;if(s)seen["s:"+s]=1;
    var ex=state.biens[id]?id:(s&&bySig[s])||null;
    if(ex){var cur=state.biens[ex],p={};
      ["surface","chambres","loyer"].forEach(function(k){if(b[k]!=null&&b[k]!==cur[k])p[k]=b[k]});
      ["type","baignoire","exterieur","cuisine","meuble","detail","source"].forEach(function(k){if(b[k]&&b[k]!==cur[k]&&!(k==="baignoire"&&b[k]==="Non indiqué"&&cur[k]))p[k]=b[k]});
      if(specific(b.url)&&!specific(cur.url))p.url=b.url;
      if((cur.avis||"NOUVEAU")==="NOUVEAU"&&b.avis!=="NOUVEAU")p.avis=b.avis;
      ["suivi","dateContact","dateVisite","commentaire"].forEach(function(k){if(b[k]&&!cur[k])p[k]=b[k]});
      if(b.grandeSdb&&!cur.grandeSdb)p.grandeSdb=true;
      if(Object.keys(p).length)plan.upd.push([ex,p]);else plan.same++;return}
    if(state.supprimes[id]||(s&&goneSig[s])){plan.skipDel++;return}
    plan.add.push([id,{ajoute:b.ajoute,ville:b.ville,type:b.type,surface:b.surface,chambres:b.chambres,loyer:b.loyer,baignoire:b.baignoire,exterieur:b.exterieur,cuisine:b.cuisine,meuble:b.meuble,detail:b.detail,url:b.url,source:b.source,avis:b.avis,suivi:b.suivi,dateContact:b.dateContact,dateVisite:b.dateVisite,commentaire:b.commentaire,grandeSdb:b.grandeSdb}])});
  return plan}
function runImport(plan){var now=Date.now();
  plan.add.forEach(function(x){x[1].maj=now;state.biens[x[0]]=x[1]});
  plan.upd.forEach(function(x){var b=state.biens[x[0]];if(!b)return;for(var k in x[1])b[k]=x[1][k];b.maj=now});
  plan.nok.forEach(function(x){var b=x[1];state.supprimes[x[0]]={ville:b.ville||"",type:b.type||"",surface:b.surface,loyer:b.loyer,url:b.url||"",sig:sig(b),date:today(),maj:now,doublon:false}});
  closeModal();note("");changed();toast("Import terminé : "+plan.add.length+" ajoutées, "+plan.upd.length+" mises à jour")}
$("btn-import").addEventListener("click",function(){if(typeof XLSX==="undefined"){toast("Le lecteur Excel n'a pas pu se charger, recharge la page");return}$("file").value="";$("file").click()});
$("file").addEventListener("change",function(e){var f=e.target.files[0];if(!f)return;var rd=new FileReader();
  rd.onload=function(){var rows;try{rows=parseBook(new Uint8Array(rd.result))}catch(err){toast("Fichier illisible");return}
    if(!rows.length){modal("Rien à importer",[h("p",{text:"Aucune ligne avec une ville n'a été trouvée. Le fichier doit contenir un onglet « Annonces » avec une colonne « Ville »."})],[{label:"Fermer"}]);return}
    var plan=planImport(rows),ul=h("ul");
    plan.add.slice(0,12).forEach(function(x){ul.appendChild(h("li",{text:x[1].ville+" · "+x[1].type+(x[1].surface!=null?" · "+x[1].surface+" m²":"")+(x[1].loyer!=null?" · "+x[1].loyer+" €":"")}))});
    if(plan.add.length>12)ul.appendChild(h("li",{text:"… et "+(plan.add.length-12)+" autres"}));
    var sum=h("ul");[plan.add.length+" nouvelle(s) annonce(s) à ajouter",plan.upd.length+" annonce(s) existante(s) à mettre à jour (avis, suivi et commentaires conservés)",plan.same+" déjà à jour",plan.dup+" doublon(s) dans le fichier, ignorés",plan.skipDel+" déjà supprimée(s) ici, ignorée(s)",plan.skipNok+" notée(s) NOK dans le fichier, non ajoutée(s)"+(plan.nok.length?" (dont "+plan.nok.length+" mémorisée(s) comme supprimée(s))":"")].forEach(function(t){sum.appendChild(h("li",{text:t}))});
    modal("Import de "+f.name,[h("p",{text:rows.length+" lignes lues."}),sum,plan.add.length?h("p",{text:"Nouvelles annonces :"}):null,plan.add.length?ul:null],
      plan.add.length+plan.upd.length+plan.nok.length?[{label:"Annuler"},{label:"Importer",cls:"primary",keep:true,fn:function(){runImport(plan)}}]:[{label:"Fermer"}])};
  rd.readAsArrayBuffer(f)});

/* ---------- doublons ---------- */
$("btn-dedupe").addEventListener("click",function(){var groups={};
  ids().forEach(function(id){var s=sig(state.biens[id]);if(s)(groups[s]=groups[s]||[]).push(id)});
  var kill=[],ul=h("ul"),w=function(b){return (b.suivi?4:0)+(b.commentaire?3:0)+((b.avis||"NOUVEAU")!=="NOUVEAU"?2:0)+(specific(b.url)?1:0)};
  Object.keys(groups).forEach(function(s){var g=groups[s];if(g.length<2)return;g.sort(function(a,b){return w(state.biens[b])-w(state.biens[a])});
    var k=state.biens[g[0]];ul.appendChild(h("li",{text:k.ville+" · "+k.type+" · "+k.surface+" m² · "+k.loyer+" € : "+g.length+" fiches, je garde la plus renseignée"}));kill=kill.concat(g.slice(1))});
  if(!kill.length){modal("Aucun doublon",[h("p",{text:"Aucune annonce n'a la même ville, la même surface et le même loyer qu'une autre."})],[{label:"Fermer"}]);return}
  modal("Supprimer "+kill.length+" doublon(s) ?",[h("p",{text:"Même ville, même surface et même loyer :"}),ul],[{label:"Non"},{label:"Oui, supprimer les doublons",cls:"danger",fn:function(){kill.forEach(function(id){bury(id,true)});changed();toast(kill.length+" doublon(s) supprimé(s)")}}])});

/* ---------- ajout manuel ---------- */
$("btn-add").addEventListener("click",function(){
  function fld(l,id,type,ph){return h("label",{cls:"f"},[l,h("input",{type:type||"text",id:id,placeholder:ph||""})])}
  var bain=h("select",{id:"a-bain"},["Oui","À confirmer","Non indiqué"].map(function(v){return h("option",{value:v,text:v})}));
  var meu=h("select",{id:"a-meu"},["Non","Oui"].map(function(v){return h("option",{value:v,text:v})}));
  var form=h("div",{cls:"formgrid"},[fld("Lien de l'annonce","a-url","url","https://…"),fld("Ville","a-ville"),fld("Type (Maison, F3, F4…)","a-type"),fld("Surface (m²)","a-surf","number"),fld("Chambres","a-ch","number"),fld("Loyer charges comprises (€)","a-loyer","number"),
    h("label",{cls:"f"},["Baignoire",bain]),fld("Extérieur","a-ext","text","Balcon, jardin clos…"),fld("Cuisine","a-cui","text","Équipée…"),h("label",{cls:"f"},["Meublé",meu])]);
  var err=h("p",{cls:"note",hidden:true});
  modal("Ajouter une annonce",[form,err],[{label:"Annuler"},{label:"Ajouter",cls:"primary",keep:true,fn:function(){
    var b={ajoute:today(),url:$("a-url").value.trim(),ville:$("a-ville").value.trim(),type:$("a-type").value.trim(),surface:num($("a-surf").value),chambres:num($("a-ch").value),loyer:num($("a-loyer").value),baignoire:$("a-bain").value,exterieur:$("a-ext").value.trim(),cuisine:$("a-cui").value.trim(),meuble:$("a-meu").value,detail:"",source:"Ajout manuel",avis:"NOUVEAU",suivi:"",dateContact:"",dateVisite:"",commentaire:"",grandeSdb:false,maj:Date.now()};
    if(!b.ville){err.textContent="Indique au moins la ville.";err.hidden=false;return}
    if(b.url&&!/^https:\/\//.test(b.url)){err.textContent="Le lien doit commencer par https://";err.hidden=false;return}
    var id=keyOf(b),s=sig(b),dupe=!!state.biens[id];ids().forEach(function(x){if(s&&sig(state.biens[x])===s)dupe=true});
    if(dupe){err.textContent="Cette annonce est déjà dans la liste (même lien, ou même ville, surface et loyer).";err.hidden=false;return}
    delete state.supprimes[id];state.biens[id]=b;closeModal();changed();toast("Annonce ajoutée")}}])});

/* ---------- export ---------- */
$("btn-export").addEventListener("click",function(){if(typeof XLSX==="undefined"){toast("Export indisponible, recharge la page");return}
  var rows=[["Ajouté le","Ville","Type","Surface (m²)","Chambres","Loyer (€/mois)","Baignoire","Extérieur","Cuisine","Meublé","Score /10","Mon avis","Mon suivi","Contact le","Visite le","Commentaires","Grande salle de bains","Détail de l'annonce","Source","URL"]];
  ids().map(function(id){return state.biens[id]}).sort(function(x,y){return score(y)-score(x)}).forEach(function(b){rows.push([b.ajoute||"",b.ville||"",b.type||"",b.surface,b.chambres,b.loyer,b.baignoire||"",b.exterieur||"",b.cuisine||"",b.meuble||"",score(b),b.avis||"NOUVEAU",b.suivi||"",b.dateContact||"",b.dateVisite||"",b.commentaire||"",b.grandeSdb?"Oui":"",b.detail||"",b.source||"",b.url||""])});
  var ws=XLSX.utils.aoa_to_sheet(rows);ws["!cols"]=[11,18,8,10,9,11,13,26,22,8,8,10,15,11,11,40,10,60,14,40].map(function(w){return {wch:w}});
  var wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Annonces");XLSX.writeFile(wb,"Suivi_logement_"+today()+".xlsx")});

/* ---------- démarrage ---------- */
function start(){
  loadCfg();
  var had=loadLocal();
  var ready=function(){loaded=true;render(true);if(cfg.url)sync(false)};
  var vide=!ids().length&&!Object.keys(state.supprimes).length;
  if(had&&!vide){ready()}
  else{fetch("annonces.json",{cache:"no-store"}).then(function(r){return r.ok?r.json():{}}).catch(function(){return {}}).then(function(seed){seed=seed||{};state=seed.biens?{biens:seed.biens,supprimes:seed.supprimes||{}}:{biens:seed,supprimes:{}};
      if(!ids().length)note("Les annonces de départ n'ont pas pu être chargées (fichier annonces.json introuvable dans le dépôt). Utilise « Importer un Excel » avec ton classeur pour les charger.");
      saveLocal();ready()})}
  document.addEventListener("visibilitychange",function(){if(document.visibilityState==="visible"&&cfg.url)sync(false)});
  if("serviceWorker" in navigator&&(location.protocol==="https:"||location.hostname==="localhost"))navigator.serviceWorker.register("sw.js").catch(function(){})}
window.__suivi={merge:merge,state:function(){return state}};
start();
})();
