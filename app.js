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
/* ---------- cotation ----------
   Barème revu avec Juju le 15/12/2026. Chaque critère coté a des niveaux [code, libellé, points] ;
   auto(b,t) lit l'annonce (t = texte normalisé) et renvoie un code, ou null si c'est à coter à la main (NA).
   Les critères obligatoires renvoient "ok", "adefinir" ou "ko" et ne donnent pas de points. */
var CRIT=[
  {id:"sdb",label:"Salle de bains",aide:"Grande, avec de la place pour des rangements et une grande douche où mettre un siège",niv:[["petite","Petite",0],["indices","Indices favorables",1.5],["grande","Grande",3]],
   auto:function(b,t){if(/petite salle (de bains?|d'eau)/.test(t))return "petite";if(/grande salle (de bains?|d'eau)|spacieuse salle|salle de bains? (de|d'environ) \d/.test(t)||b.grandeSdb)return "grande";if(/italienne|double vasque|douche et baignoire|baignoire et douche|douche \+ baignoire|salle de bains? renovee|salle de bains? avec rangement/.test(t))return "indices";return null}},
  {id:"bain",label:"Baignoire",aide:"Un plus, pas une obligation",niv:[["non","Non",0],["oui","Oui",1]],
   auto:function(b,t){if(b.baignoire==="Oui")return "oui";if(/douche seule|salle d'eau/.test(t))return "non";return null}},
  {id:"maison",label:"Maison",niv:[["non","Appartement",0],["oui","Maison",2]],auto:function(b){return b.type==="Maison"?"oui":b.type?"non":null}},
  {id:"surface",label:"Surface",niv:[["s0","Moins de 65 m²",0],["s1","De 65 à 70 m²",1],["s2","70 m² et plus",2]],auto:function(b){return b.surface==null?null:b.surface>=70?"s2":b.surface>=65?"s1":"s0"}},
  {id:"cave",label:"Cave, buanderie ou cellier",niv:[["non","Non",0],["oui","Oui",2]],
   auto:function(b,t){if(/sans cave|pas de cave/.test(t))return "non";return /\bcave|cellier|buanderie|debarras|grenier|dependance/.test(t)?"oui":null}},
  {id:"piece",label:"Pièce en plus",aide:"Une 3e chambre, un bureau ou équivalent",niv:[["non","Non",0],["oui","Oui",2]],
   auto:function(b,t){if((b.chambres||0)>=3||/bureau|3e possible|piece en plus/.test(t))return "oui";return b.chambres!=null?"non":null}},
  {id:"cuisine",label:"Cuisine",niv:[["semi","Semi-équipée ou aménagée",0.5],["equipee","Équipée",1]],auto:function(b){return niveauCuisine(b)}},
  {id:"stat",label:"Stationnement",aide:"Garage ou place privative",niv:[["non","Non",0],["oui","Oui",1]],
   auto:function(b,t){if(/pas de parking|sans parking|pas de stationnement/.test(t))return "non";return /garage|parking|\bbox\b|place privee|place privative/.test(t)?"oui":null}},
  {id:"energie",label:"Énergie",niv:[["non","Classe E à G",0],["moyen","Classe D",0.5],["oui","Classe A à C",1]],
   auto:function(b,t){var m=t.match(/classe energie ([a-g])\b/);return m?("abc".indexOf(m[1])>=0?"oui":m[1]==="d"?"moyen":"non"):null}}
];
var OBLIG=[
  {id:"ext",label:"Extérieur avec accès direct pour le chat",court:"extérieur",aide:"Balcon, loggia, terrasse ou jardin accessible depuis le logement. Un jardin seulement commun ne compte pas.",
   auto:function(b){var e=norm(b.exterieur);if(/balcon|loggia|terrasse|\bcour\b/.test(e))return "ok";if(/jardin/.test(e))return /commun|partage/.test(e)?"ko":"adefinir";return /aucun|^pas d/.test(e)?"ko":"adefinir"}},
  {id:"cuisineOk",label:"Cuisine au moins meublée",court:"cuisine",aide:"Équipée, semi-équipée ou aménagée. Sans cuisine, l'annonce est écartée.",
   auto:function(b){if(/sans cuisine|pas de cuisine|cuisine nue|non amenagee|non equipee/.test(norm(b.cuisine+" "+b.detail)))return "ko";return niveauCuisine(b)?"ok":"adefinir"}},
  {id:"loyerOk",label:"Loyer jusqu'à 1 050 € charges comprises",court:"loyer",auto:function(b){return b.loyer==null?"adefinir":b.loyer<=1050?"ok":"ko"}}
];
var ETATS=[["ko","Non"],["adefinir","À définir"],["ok","Oui"]];
function niveauCuisine(b){var c=norm(b.cuisine);if(/semi/.test(c))return "semi";if(/equipee/.test(c))return "equipee";if(/amenage|meublee|meubles|coin cuisine/.test(c))return "semi";return null}
function cotation(b){var t=norm([b.detail,b.exterieur,b.cuisine].join(" ")),m=b.cot||{},pts=0,max=0,na=[];
  var rows=CRIT.map(function(c){var top=c.niv[c.niv.length-1][2],auto=c.auto(b,t),v=m[c.id]||auto||null,niv=null;
    c.niv.forEach(function(n){if(n[0]===v)niv=n});max+=top;if(niv)pts+=niv[2];else na.push(c.label);
    return {c:c,v:niv?v:null,niv:niv,auto:auto,manuel:!!m[c.id],pts:niv?niv[2]:0,max:top}});
  var ob=OBLIG.map(function(o){var auto=o.auto(b),v=m[o.id]||auto;return {o:o,etat:v,auto:auto,manuel:!!m[o.id]}});
  return {pts:pts,max:max,score:Math.round(pts/max*100)/10,rows:rows,ob:ob,na:na,ko:ob.filter(function(x){return x.etat==="ko"}),adef:ob.filter(function(x){return x.etat==="adefinir"})}}
function score(b){return cotation(b).score}
function hasExt(b){return cotation(b).ob[0].etat==="ok"}
function horsCriteres(b){return cotation(b).ko.length>0}
function fr1(x){return String(x).replace(".",",")}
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
function setStatus(t){var e=$("sync-status");e.textContent=t;e.className="sync"+(/^Synchronisé/.test(t)?" ok":/impossible/.test(t)?" err":/en cours/.test(t)?" wait":"")}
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

/* Lien d'invitation : il contient l'adresse de la feuille et le mot de passe, pour relier un autre appareil sans rien saisir.
   Tout est placé après le # : cette partie de l'adresse n'est jamais envoyée à GitHub. */
function lienInvitation(){var j=JSON.stringify({u:cfg.url,k:cfg.key});
  return location.origin+location.pathname+"#inviter="+btoa(unescape(encodeURIComponent(j))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}
function lireInvitation(){var m=location.hash.match(/^#inviter=([A-Za-z0-9_-]+)/);if(!m)return false;
  try{var t=m[1].replace(/-/g,"+").replace(/_/g,"/");while(t.length%4)t+="=";var o=JSON.parse(decodeURIComponent(escape(atob(t))));
    if(!o||!/^https:\/\/script\.google\.com\/.+\/exec$/.test(o.u||""))return false;
    cfg={url:o.u,key:String(o.k||"")};try{localStorage.setItem(LSCFG,JSON.stringify(cfg))}catch(e){}
    try{history.replaceState(null,"",location.pathname+location.search)}catch(e){location.hash=""}
    return true}catch(e){return false}}
$("btn-invite").addEventListener("click",function(){
  if(!cfg.url){modal("Inviter un autre appareil",[h("p",{text:"Relie d'abord cet appareil à la feuille Google (menu Plus, Synchronisation). Tu pourras ensuite créer un lien d'invitation."})],[{label:"Fermer"}]);return}
  var lien=lienInvitation(),zone=h("textarea",{id:"inv-lien",readonly:true,rows:"4",value:lien,onfocus:function(e){e.target.select()}}),etat=h("p",{cls:"note",hidden:true});
  modal("Inviter un autre appareil",[
    h("p",{text:"Envoie ce lien par message à la personne, ou à toi-même pour ton téléphone. En l'ouvrant, son appli se relie toute seule à vos annonces : aucune adresse ni mot de passe à saisir."}),
    h("label",{cls:"f"},["Lien d'invitation",zone]),
    h("p",{text:"Ce lien contient le mot de passe de la synchronisation. Ne l'envoie qu'aux personnes qui doivent voir et modifier vos annonces."}),etat],
    [{label:"Fermer"},{label:"Copier le lien",cls:"primary",keep:true,fn:function(){
      var ok=function(){etat.textContent="Lien copié. Colle-le dans un message.";etat.hidden=false},ko=function(){zone.focus();zone.select();etat.textContent="Copie automatique impossible : le lien est sélectionné, copie-le à la main.";etat.hidden=false};
      if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(lien).then(ok,ko);else ko()}}])});

/* ---------- fenêtres ---------- */
function modal(title,body,buttons){var root=$("modal-root");root.textContent="";
  var box=h("div",{cls:"box",role:"dialog","aria-modal":"true","aria-label":title},[h("h3",{text:title})].concat(body||[]));
  var btns=h("div",{cls:"btns"});buttons.forEach(function(b){btns.appendChild(h("button",{cls:b.cls||"",text:b.label,onclick:function(){if(b.keep!==true)root.textContent="";if(b.fn)b.fn()}}))});
  box.appendChild(btns);root.appendChild(h("div",{cls:"modal"},[box]));var f=btns.querySelector("button");if(f)f.focus();return box}
function closeModal(){$("modal-root").textContent=""}
document.addEventListener("keydown",function(e){if(e.key==="Escape")closeModal()});

/* ---------- rendu ---------- */
/* Ordre d'affichage des avis, et libellés. Les valeurs enregistrées restent TOP, OK, A VOIR, BOF, NOUVEAU. */
var ORDRE=["NOUVEAU","TOP","OK","A VOIR","BOF"];
var AVIS_UI={NOUVEAU:{k:"new",onglet:"Nouveaux",groupe:"Nouveaux, à trier"},TOP:{k:"top",onglet:"TOP",groupe:"TOP"},OK:{k:"ok",onglet:"OK",groupe:"OK"},"A VOIR":{k:"voir",onglet:"À voir",groupe:"À voir"},BOF:{k:"bof",onglet:"Bof",groupe:"Bof"}};
var avisFilter="", openSet={};
function avisOf(b){return AVIS.indexOf(b.avis)>=0?b.avis:"NOUVEAU"}
function aContacter(b){return (b.avis==="TOP"||b.avis==="OK")&&(!b.suivi||b.suivi==="À contacter")}
function visible(){var q=norm($("q").value),fs=$("f-suivi").value,arr=[];
  ids().forEach(function(id){var b=state.biens[id];
    if(avisFilter&&avisOf(b)!==avisFilter)return;
    if(fs){if(fs==="__none"){if(b.suivi)return}else if(b.suivi!==fs)return}
    if($("f-allume").checked&&!b.allume)return;
    if($("f-maison").checked&&b.type!=="Maison")return;
    if($("f-70").checked&&!(b.surface>=70))return;
    if($("f-ext").checked&&!hasExt(b))return;
    if(statFilter==="relance"&&relance(b)==null)return;
    if(statFilter==="acontacter"&&!aContacter(b))return;
    if(statFilter==="hors"&&!horsCriteres(b))return;
    if(q&&norm([b.ville,b.type,b.detail,b.commentaire,b.exterieur,b.cuisine,b.source].join(" ")).indexOf(q)<0)return;
    arr.push([id,b])});
  var mode=$("sort").value,rank=function(b){return ORDRE.indexOf(avisOf(b))};
  arr.sort(function(x,y){var a=x[1],b=y[1];
    if(mode==="loyer")return (a.loyer==null?1e9:a.loyer)-(b.loyer==null?1e9:b.loyer);
    if(mode==="surface")return (b.surface||0)-(a.surface||0);
    if(mode==="date")return String(b.ajoute||"").localeCompare(String(a.ajoute||""));
    if(mode==="avis"&&rank(a)!==rank(b))return rank(a)-rank(b);
    if(mode==="avis"&&!!a.allume!==!!b.allume)return a.allume?-1:1;
    return score(b)-score(a)||(a.loyer||0)-(b.loyer||0)});
  return arr}
function clearQuick(){statFilter="";avisFilter="";$("f-suivi").value=""}
/* Le parcours (compteurs cliquables) et les onglets d'avis. */
function stats(){var c={nouv:0,acont:0,mail:0,rel:0,vis:0,fait:0},par={NOUVEAU:0,TOP:0,OK:0,"A VOIR":0,BOF:0},tot=0;
  ids().forEach(function(id){var b=state.biens[id];tot++;par[avisOf(b)]++;
    if(avisOf(b)==="NOUVEAU")c.nouv++;if(aContacter(b))c.acont++;
    if(b.suivi==="Mail envoyé")c.mail++;if(relance(b)!=null)c.rel++;if(b.suivi==="Visite prévue")c.vis++;if(b.suivi==="Visité")c.fait++});
  var defs=[["nouv","À trier","avis","NOUVEAU","c-lilas"],["acont","À contacter","stat","acontacter","c-bleu"],["mail","Mails envoyés","suivi","Mail envoyé","c-soleil"],["rel","À relancer","stat","relance","c-rose"],["vis","Visites prévues","suivi","Visite prévue","c-canard"],["fait","Visités","suivi","Visité","c-vert"]];
  var box=$("stats");box.textContent="";
  defs.forEach(function(d){var on=(d[2]==="stat"&&statFilter===d[3])||(d[2]==="avis"&&avisFilter===d[3]&&!statFilter)||(d[2]==="suivi"&&$("f-suivi").value===d[3]);
    box.appendChild(h("button",{cls:"pas "+d[4]+(on?" on":"")+(c[d[0]]?"":" vide"),"aria-pressed":on?"true":"false",onclick:function(){
      var was=on;clearQuick();
      if(!was){if(d[2]==="stat")statFilter=d[3];if(d[2]==="avis")avisFilter=d[3];if(d[2]==="suivi")$("f-suivi").value=d[3]}
      render(true)}},[h("b",{text:String(c[d[0]])}),h("span",{text:d[1]})]))});
  bandeauHors();
  var na=ids().filter(function(id){return state.biens[id].allume}).length,ne=$("n-allume");if(ne)ne.textContent=String(na);
  var tabs=$("tabs");tabs.textContent="";
  [["","Toutes",tot,"a-tous"]].concat(ORDRE.map(function(a){return [a,AVIS_UI[a].onglet,par[a],"a-"+AVIS_UI[a].k]})).forEach(function(t){
    if(t[0]==="NOUVEAU"&&!t[2]&&avisFilter!=="NOUVEAU")return;
    var on=avisFilter===t[0]&&!statFilter;
    tabs.appendChild(h("button",{cls:"onglet "+t[3]+(on?" on":""),"aria-pressed":on?"true":"false",onclick:function(){statFilter="";avisFilter=t[0];render(true)}},[h("i"),t[1]+" ",h("em",{text:String(t[2])})]))})}
function resume(b){var p=[];if(b.suivi)p.push(b.suivi);if(b.dateContact)p.push("contact le "+frDate(b.dateContact));if(b.dateVisite)p.push("visite le "+frDate(b.dateVisite));if(b.commentaire)p.push("une note");return p.join(", ")}
function raison(c){return c.ko.map(function(x){return x.o.id==="ext"?"pas d'extérieur accessible":x.o.id==="cuisineOk"?"pas de cuisine":"loyer au-dessus de 1 050 €"}).join(", ")}
function bandeauHors(){var box=$("hors"),L=ids().filter(function(id){return horsCriteres(state.biens[id])});box.textContent="";box.hidden=!L.length;if(!L.length){if(statFilter==="hors")statFilter="";return}
  box.appendChild(h("p",null,[h("b",{text:L.length+(L.length>1?" annonces sont hors critères":" annonce est hors critères")}),". Il leur manque un extérieur accessible au chat, une cuisine, ou le loyer dépasse 1 050 €."]));
  box.appendChild(h("div",{cls:"actions-alerte"},[
    h("button",{cls:"btn",text:statFilter==="hors"?"Tout afficher":"Les voir",onclick:function(){var was=statFilter==="hors";clearQuick();if(!was)statFilter="hors";render(true)}}),
    h("button",{cls:"btn rouge",text:"Les retirer",onclick:function(){var ul=h("ul");L.forEach(function(id){var b=state.biens[id];ul.appendChild(h("li",{text:(b.ville||"")+", "+(b.type||"")+(b.loyer!=null?", "+b.loyer+" €":"")+" ("+avisOf(b)+") : "+raison(cotation(b))}))});
      modal("Supprimer définitivement ces "+L.length+" annonces ?",[h("p",{text:"Elles ne respectent pas les critères obligatoires. Si l'une d'elles a en réalité un extérieur ou une cuisine, ferme cette fenêtre et corrige-la dans son menu Cotation."}),ul],
        [{label:"Non, les garder"},{label:"Oui, supprimer les "+L.length,cls:"danger",fn:function(){L.forEach(function(id){bury(id,false)});statFilter="";changed();toast(L.length+" annonces supprimées")}}])}})]))}
/* ---------- pastilles : un petit logo de couleur par critère ----------
   Vert = oui, jaune = moyen, rouge = non, gris = à définir. Calculées à l'affichage à partir de la cotation : rien n'est enregistré en plus. */
var ICO={
  ext:'<path d="M12 22v-7"/><path d="M12 15a5 5 0 0 0 5-5c0-3-2.5-6-5-8-2.5 2-5 5-5 8a5 5 0 0 0 5 5z"/>',
  cuisine:'<path d="M7 2v20"/><path d="M4 2v6a3 3 0 0 0 6 0V2"/><path d="M17 22V2c-2.5 2-3.5 5-3.5 9H17"/>',
  loyer:'<path d="M18 7a6.5 6.5 0 1 0 0 10"/><path d="M4 10h9"/><path d="M4 14h9"/>',
  sdb:'<path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z"/>',
  bain:'<path d="M3 12h18v3a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z"/><path d="M6 12V6a2 2 0 0 1 4 0"/>',
  maison:'<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  surface:'<path d="M4 4h16v16H4z"/><path d="M4 9h3"/><path d="M4 14h3"/><path d="M10 20v-3"/><path d="M15 20v-3"/>',
  cave:'<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4"/><path d="M12 11v10"/>',
  piece:'<path d="M4 4h16v16H4z"/><path d="M12 8v8"/><path d="M8 12h8"/>',
  stat:'<path d="M4 17v-4l2-6h12l2 6v4z"/><path d="M4 13h16"/><path d="M7 17v2"/><path d="M17 17v2"/>',
  energie:'<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'};
var AMPOULE='<path d="M9 18h6"/><path d="M10 22h4"/><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"/>';
function ampoule(cls,taille){var s=document.createElement("i");s.className=cls;s.setAttribute("aria-hidden","true");s.innerHTML='<svg viewBox="0 0 24 24" width="'+taille+'" height="'+taille+'" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'+AMPOULE+'</svg>';return s}
/* Interrupteur d'une fiche : réglage uniquement manuel, enregistré dans b.allume (et synchronisé comme le reste). */
function interrupteur(id,b){return h("button",{type:"button",cls:"inter",id:"amp-"+id,"aria-pressed":b.allume?"true":"false",title:"Allume l'ampoule pour les logements qui valent le coup : réponse du propriétaire, visite… Éteins-la pour un bien sans suite.",onclick:function(){var c=state.biens[id];if(c)patch(id,{allume:!c.allume})}},[ampoule("amp",17),h("span",{cls:"inter-txt",text:b.allume?"Allumé":"Éteint"}),h("i",{cls:"piste","aria-hidden":"true"})])}
var ETAT_TXT={vert:"oui",jaune:"moyen",rouge:"non",gris:"à définir"};
function ico(k){var s=document.createElement("i");s.setAttribute("aria-hidden","true");s.innerHTML='<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'+ICO[k]+'</svg>';return s}
function pastille(k,coul,label,detail){return h("button",{type:"button",cls:"pst p-"+coul,title:detail+" ("+ETAT_TXT[coul]+"). Cliquer pour ouvrir la cotation.","aria-label":detail+", "+ETAT_TXT[coul],onclick:function(e){var f=e.currentTarget.closest(".fiche"),d=f&&f.querySelector("details.cotation");if(d){d.open=true;d.scrollIntoView({block:"nearest",behavior:"smooth"})}}},[ico(k),label])}
function coulRow(r){return !r.v?"gris":r.pts>=r.max?"vert":r.pts<=0?"rouge":"jaune"}
function court(s){s=String(s||"").split("(")[0].trim();return s.length>30?s.slice(0,29).trim()+"…":s}
function pastilles(b,c){var R={};c.rows.forEach(function(r){R[r.c.id]=r});
  var ext=c.ob[0].etat,cui=c.ob[1].etat,loy=c.ob[2].etat,ex=b.exterieur&&!/^(aucun|non)/i.test(b.exterieur)?b.exterieur:"";
  var det=function(r){return r.c.label+" : "+(r.niv?r.niv[1].toLowerCase():"à coter")};
  var L=[];
  L.push(pastille("ext",ext==="ok"?"vert":ext==="ko"?"rouge":"gris",ext==="ok"?(court(ex)||"Extérieur"):ext==="ko"?"Pas d'extérieur":"Extérieur","Extérieur accessible au chat"+(ex?" : "+ex:"")));
  var cc=cui==="ko"?"rouge":cui==="adefinir"?"gris":R.cuisine.v==="equipee"?"vert":"jaune";
  L.push(pastille("cuisine",cc,cui==="ko"?"Pas de cuisine":R.cuisine.v==="equipee"?"Cuisine équipée":cc==="jaune"?"Cuisine aménagée":"Cuisine","Cuisine"+(b.cuisine?" : "+b.cuisine:"")));
  L.push(pastille("loyer",loy==="ok"?"vert":loy==="ko"?"rouge":"gris",loy==="ko"?"Au-dessus de 1 050 €":"Loyer","Loyer jusqu'à 1 050 € charges comprises"));
  L.push(pastille("sdb",coulRow(R.sdb),R.sdb.v==="grande"?"Grande salle de bains":R.sdb.v==="petite"?"Petite salle de bains":"Salle de bains",det(R.sdb)));
  L.push(pastille("bain",coulRow(R.bain),"Baignoire",det(R.bain)));
  L.push(pastille("maison",coulRow(R.maison),R.maison.v==="non"?"Appartement":"Maison",det(R.maison)));
  L.push(pastille("surface",coulRow(R.surface),R.surface.v==="s2"?"70 m² et plus":R.surface.v==="s1"?"65 à 70 m²":R.surface.v==="s0"?"Moins de 65 m²":"Surface",det(R.surface)));
  L.push(pastille("cave",coulRow(R.cave),"Cave ou cellier",det(R.cave)));
  L.push(pastille("piece",coulRow(R.piece),"Pièce en plus",det(R.piece)));
  L.push(pastille("stat",coulRow(R.stat),"Stationnement",det(R.stat)));
  var en=norm(b.detail).match(/classe energie ([a-g])\b/);
  L.push(pastille("energie",coulRow(R.energie),"Énergie"+(en&&!R.energie.manuel?" "+en[1].toUpperCase():""),det(R.energie)));
  return h("div",{cls:"pastilles"},L)}
function cardLeft(id,b){
  var c=cotation(b),rel=relance(b);
  var mes=h("div",{cls:"mesures"});
  [[b.surface!=null?String(b.surface).replace(".",",")+" m²":null,true],[b.chambres!=null?b.chambres+(b.chambres>1?" chambres":" chambre"):null,true],[b.surface&&b.loyer?(b.loyer/b.surface).toFixed(1).replace(".",",")+" € par m²":null,false]].filter(function(x){return x[0]}).forEach(function(x,i){if(i)mes.appendChild(document.createTextNode(", "));mes.appendChild(x[1]?h("strong",{text:x[0]}):document.createTextNode(x[0]))});
  if(!mes.childNodes.length)mes.textContent="Surface et chambres non indiquées";
  var extras=[b.meuble==="Oui"?h("span",{cls:"atout",text:"Meublé"}):null,rel!=null?h("span",{cls:"atout non"},[h("b",{text:"À relancer"}),", mail il y a "+rel+" jours"]):null].filter(Boolean);
  var atouts=h("div",{cls:"atouts"},[pastilles(b,c)].concat(extras.length?[h("div",{cls:"extras"},extras)]:[]));
  var prix=h("span",{cls:"prix"},b.loyer!=null?[Math.round(b.loyer).toLocaleString("fr-FR")+" € ",h("small",{text:"par mois"})]:["Loyer ?"]);
  return h("div",{cls:"infos"},[
    h("div",{cls:"plaque"+(c.ko.length?" hors":c.score<3?" bas":""),title:"Score sur 10","aria-label":"Score "+fr1(c.score)+" sur 10"},[h("b",{text:fr1(c.score)}),h("small",{text:"sur 10"})]),
    h("div",{cls:"txt"},[
      h("div",{cls:"tete"},[b.allume?(function(){var l=ampoule("lampe",14);l.title="Ampoule allumée";return l})():null,h("h3",{text:b.ville||"Ville ?"}),b.type?h("span",{cls:"type"+(b.type==="Maison"?" maison":""),text:b.type}):null,prix]),
      mes,atouts,b.detail?h("p",{cls:"descr",text:b.detail}):null])])}
/* Le menu Cotation d'une annonce : une échelle par critère, pré-remplie d'après l'annonce, corrigeable à la main. */
function setCot(id,key,val){var b=state.biens[id];if(!b)return;var m={};for(var k in (b.cot||{}))m[k]=b.cot[k];if(val)m[key]=val;else delete m[key];patch(id,{cot:m})}
function echelle(id,key,niveaux,courant,auto,manuel){
  var box=h("div",{cls:"echelle",role:"group"});
  box.appendChild(h("button",{cls:"niv na"+(courant?"":" on"),"aria-pressed":courant?"false":"true",title:manuel?"Revenir à ce que dit l'annonce":"Pas encore coté",text:"NA",onclick:function(){setCot(id,key,"")}}));
  niveaux.forEach(function(n){var on=courant===n[0];
    box.appendChild(h("button",{cls:"niv"+(on?" on":"")+(on&&!manuel?" lu":""),"aria-pressed":on?"true":"false",title:on&&!manuel?"Lu dans l'annonce":"",onclick:function(){setCot(id,key,on&&manuel?"":n[0])}},[n[1],n[2]!=null?h("small",{text:" "+fr1(n[2])}):null]))});
  return box}
function grilleCot(id,b){var c=cotation(b),g=h("div",{cls:"cgrid"});
  g.appendChild(h("h4",{text:"Critères obligatoires, sans points"}));
  c.ob.forEach(function(x){g.appendChild(h("div",{cls:"cligne etat-"+x.etat},[h("div",{cls:"cnom"},[x.o.label,x.o.aide?h("small",{text:x.o.aide}):null]),echelleOblig(id,x),h("div",{cls:"cpts",text:x.etat==="ok"?"Retenu":x.etat==="ko"?"Écarté":"À définir"})]))});
  g.appendChild(h("h4",{text:"Critères cotés"}));
  c.rows.forEach(function(r){g.appendChild(h("div",{cls:"cligne"+(r.v?"":" etat-adefinir")},[h("div",{cls:"cnom"},[r.c.label,r.c.aide?h("small",{text:r.c.aide}):null]),echelle(id,r.c.id,r.c.niv,r.v,r.auto,r.manuel),h("div",{cls:"cpts"},[h("b",{text:r.v?fr1(r.pts):"NA"})," sur "+fr1(r.max)])]))});
  g.appendChild(h("div",{cls:"ctotal"},[h("span",{text:"Total"}),h("b",{text:fr1(c.pts)+" points sur "+c.max}),h("span",{text:"soit "+fr1(c.score)+" sur 10"+(c.na.length?", avec "+c.na.length+(c.na.length>1?" critères":" critère")+" encore en NA":"")})]));
  return g}
function echelleOblig(id,x){var box=h("div",{cls:"echelle",role:"group"});
  ETATS.forEach(function(e){var on=x.etat===e[0];box.appendChild(h("button",{cls:"niv e-"+e[0]+(on?" on":"")+(on&&!x.manuel?" lu":""),"aria-pressed":on?"true":"false",title:on&&!x.manuel?"Lu dans l'annonce":"",text:e[1],onclick:function(){setCot(id,x.o.id,on&&x.manuel?"":e[0])}}))});return box}
function resumeCot(b){var c=cotation(b);return fr1(c.pts)+" points sur "+c.max+(c.ko.length?", hors critères":"")+(c.na.length?", "+c.na.length+" en NA":"")+(c.adef.length?", "+c.adef.length+" à définir":"")}
/* Après une saisie : on met à jour la partie gauche de la fiche, sa couleur, sa grille de cotation et les compteurs, sans reconstruire la liste (les champs en cours de saisie restent en place). */
function refreshCard(id){var b=state.biens[id],el=document.querySelector('.fiche[data-id="'+id+'"]');stats();if(!b||!el)return;
  el.className="fiche a-"+AVIS_UI[avisOf(b)].k+(b.allume?" allume":"");
  var bt=el.querySelector(".inter");if(bt){bt.setAttribute("aria-pressed",b.allume?"true":"false");var tx=bt.querySelector(".inter-txt");if(tx)tx.textContent=b.allume?"Allumé":"Éteint"}
  el.replaceChild(cardLeft(id,b),el.firstChild);
  var em=el.querySelector(".suivi summary em");if(em)em.textContent=resume(b)||"rien pour l'instant";
  var ec=el.querySelector(".cotation summary em");if(ec)ec.textContent=resumeCot(b);
  var g=el.querySelector(".cgrid");if(g){var a=document.activeElement,ix=g.contains(a)?Array.prototype.indexOf.call(g.querySelectorAll("button"),a):-1;var ng=grilleCot(id,b);g.parentNode.replaceChild(ng,g);if(ix>=0){var nb=ng.querySelectorAll("button")[ix];if(nb)nb.focus({preventScroll:true})}}
  var d=el.querySelector("details.suivi");if(d&&!d.open&&openSet[id]===undefined&&(b.suivi||b.dateVisite))d.open=true;
  [["suivi-",b.suivi||""],["dc-",b.dateContact||""],["dv-",b.dateVisite||""]].forEach(function(x){var c=$(x[0]+id);if(c&&c!==document.activeElement&&c.value!==x[1])c.value=x[1]})}
function card(id,b0){
  var b=b0,live=function(){return state.biens[id]||b0};
  var avis=h("select",{id:"avis-"+id,cls:"avis",onchange:function(e){var v=e.target.value;
    b=live();if(v==="NOK"){e.target.value=avisOf(b);
      modal("Supprimer définitivement cette annonce ?",[h("p",{text:(b.ville||"")+", "+(b.type||"")+(b.loyer!=null?", "+b.loyer+" €":"")+". Elle disparaît de la liste avec son suivi et ses notes, et ne reviendra pas lors d'un prochain import."})],
        [{label:"Non, la garder"},{label:"Oui, supprimer",cls:"danger",fn:function(){bury(id,false);changed();toast("Annonce supprimée définitivement")}}]);return}
    patch(id,{avis:v})}});
  AVIS.concat(["NOK"]).forEach(function(a){avis.appendChild(h("option",{value:a,text:a==="NOK"?"NOK (supprimer)":a}))});avis.value=avisOf(b);
  var suivi=h("select",{id:"suivi-"+id,onchange:function(e){var v=e.target.value,p={suivi:v};b=live();if(v==="Mail envoyé"&&!b.dateContact)p.dateContact=today();patch(id,p)}});
  suivi.appendChild(h("option",{value:"",text:"Pas commencé"}));SUIVI.forEach(function(s){suivi.appendChild(h("option",{value:s,text:s}))});suivi.value=b.suivi||"";
  var lien=/^https:\/\//.test(b.url||"")?h("a",{cls:"voir",href:b.url,target:"_blank",rel:"noopener noreferrer",text:specific(b.url)?"Voir l'annonce":"Voir la page de résultats"}):h("span",{cls:"paslien",text:"Pas de lien enregistré"});
  var cote=h("div",{cls:"cote"},[interrupteur(id,b),h("label",{cls:"lab"},["Mon avis",avis]),h("label",{cls:"lab"},["Étape",suivi]),lien]);
  var ouvert=openSet[id]!==undefined?openSet[id]:!!(b.suivi||b.commentaire||b.dateVisite);
  var cot=h("details",{cls:"suite cotation",open:!!openSet["c:"+id],ontoggle:function(e){openSet["c:"+id]=e.target.open}},[
    h("summary",null,["Cotation",h("em",{text:resumeCot(b)})]),
    grilleCot(id,b),
    h("label",{cls:"lab cnote"},["Remarques sur la cotation",h("textarea",{id:"cot-"+id,placeholder:"Ce que tu as vu sur les photos ou en visite : taille de la salle de bains, rangements, accès du chat à l'extérieur…",value:b.cotNote||"",oninput:function(e){var c=live();c.cotNote=e.target.value;c.maj=Date.now();saveLocal();planSync()}})])]);
  var suite=h("details",{cls:"suite suivi",open:ouvert,ontoggle:function(e){openSet[id]=e.target.open}},[
    h("summary",null,["Suivi et notes",h("em",{text:resume(b)||"rien pour l'instant"})]),
    h("div",{cls:"grille"},[
      h("label",{cls:"lab"},["Contact le",h("input",{type:"date",id:"dc-"+id,value:b.dateContact||"",onchange:function(e){patch(id,{dateContact:e.target.value})}})]),
      h("label",{cls:"lab"},["Visite le",h("input",{type:"date",id:"dv-"+id,value:b.dateVisite||"",onchange:function(e){var p={dateVisite:e.target.value};b=live();if(e.target.value&&(!b.suivi||b.suivi==="À contacter"||b.suivi==="Mail envoyé"||b.suivi==="Réponse reçue"))p.suivi="Visite prévue";patch(id,p)}})]),
      h("label",{cls:"lab large"},["Notes",h("textarea",{id:"com-"+id,placeholder:"Contact, réponse du propriétaire, impressions de visite…",value:b.commentaire||"",oninput:function(e){var c=live();c.commentaire=e.target.value;c.maj=Date.now();saveLocal();planSync();var em=e.target.closest(".fiche").querySelector(".suivi summary em");if(em)em.textContent=resume(c)||"rien pour l'instant"}})]),
      h("div",{cls:"bas-fiche"},[h("span",{text:[b.source?"Source : "+b.source:null,b.ajoute?"ajoutée le "+frDate(b.ajoute):null].filter(Boolean).join(", ")})])])]);
  return h("article",{cls:"fiche a-"+AVIS_UI[avisOf(b)].k+(b.allume?" allume":""),"data-id":id},[cardLeft(id,b),cote,cot,suite])}
function render(force){
  var list=$("list"),a=document.activeElement;
  if(!force&&a&&list.contains(a)&&(a.tagName==="TEXTAREA"||(a.tagName==="INPUT"&&a.type!=="checkbox"))){pending=true;stats();return}
  pending=false;var fid=a&&list.contains(a)?a.id:null,y=window.scrollY;
  stats();list.textContent="";
  if(!loaded){list.appendChild(h("div",{cls:"vide-liste",text:"Chargement des annonces…"}));return}
  var arr=visible();
  if(!ids().length)list.appendChild(h("div",{cls:"vide-liste",text:"Aucune annonce pour l'instant. Importe ton classeur Excel ou ajoute une annonce à la main."}));
  else if(!arr.length)list.appendChild(h("div",{cls:"vide-liste"},["Aucune annonce ne correspond à ces filtres. ",h("button",{cls:"btn",text:"Tout afficher",onclick:function(){clearQuick();$("q").value="";["f-allume","f-maison","f-70","f-ext"].forEach(function(i){$(i).checked=false});try{localStorage.removeItem("sl-allume")}catch(e){}render(true)}})]));
  var groupe=$("sort").value==="avis"&&!avisFilter,dernier=null;
  arr.forEach(function(x){var av=avisOf(x[1]);
    if(groupe&&av!==dernier){dernier=av;var n=arr.filter(function(y){return avisOf(y[1])===av}).length;
      list.appendChild(h("h2",{cls:"groupe a-"+AVIS_UI[av].k},[h("i"),AVIS_UI[av].groupe+" ",h("em",{text:n+(n>1?" annonces":" annonce")})]))}
    list.appendChild(card(x[0],x[1]))});
  if(fid&&$(fid))$(fid).focus({preventScroll:true});window.scrollTo(0,y)}
$("list").addEventListener("focusout",function(){setTimeout(function(){if(pending&&!$("list").contains(document.activeElement))render()},0)});
["q","f-suivi","sort","f-allume","f-maison","f-70","f-ext"].forEach(function(id){$(id).addEventListener(id==="q"?"input":"change",function(){if(id==="f-suivi")statFilter="";try{localStorage.setItem("sl-sort",$("sort").value);localStorage.setItem("sl-allume",$("f-allume").checked?"1":"")}catch(e){}render(true)})});
$("f-suivi").appendChild(h("option",{value:"__none",text:"Pas commencé"}));SUIVI.forEach(function(s){$("f-suivi").appendChild(h("option",{value:s,text:s}))});
try{var sv=localStorage.getItem("sl-sort");if(sv)$("sort").value=sv;if(localStorage.getItem("sl-allume")==="1")$("f-allume").checked=true}catch(e){}
/* Menu « Plus » et aide */
(function(){var btn=$("btn-more"),pop=$("more");
  function set(o){pop.hidden=!o;btn.setAttribute("aria-expanded",o?"true":"false")}
  btn.addEventListener("click",function(e){e.stopPropagation();set(pop.hidden)});
  pop.addEventListener("click",function(){set(false)});
  document.addEventListener("click",function(e){if(!pop.hidden&&!pop.contains(e.target))set(false)});
  document.addEventListener("keydown",function(e){if(e.key==="Escape")set(false)})})();
function bareme(){
  var t1=h("table",{cls:"tbar"},[h("thead",null,[h("tr",null,[h("th",{text:"Critère obligatoire"}),h("th",{text:"Règle"})])]),h("tbody",null,[
    h("tr",null,[h("td",{text:"Extérieur avec accès direct pour le chat"}),h("td",{text:"Balcon, loggia, terrasse ou jardin accessible : retenu. Jardin privatif sans accès connu ou doute : à définir. Jardin seulement commun ou aucun extérieur : écarté."})]),
    h("tr",null,[h("td",{text:"Cuisine au moins meublée"}),h("td",{text:"Équipée, semi-équipée ou aménagée : retenue. Rien de précisé : à définir. Pas de cuisine : écarté."})]),
    h("tr",null,[h("td",{text:"Loyer charges comprises"}),h("td",{text:"Jusqu'à 1 050 € : retenu. Non indiqué : à définir. Au-dessus : écarté."})])])]);
  var tb=h("tbody");CRIT.forEach(function(c){tb.appendChild(h("tr",null,[h("td",null,[c.label,c.aide?h("small",{text:c.aide}):null]),h("td",{text:c.niv.slice().reverse().map(function(n){return n[1]+" "+fr1(n[2])}).join(", ")}),h("td",{cls:"num",text:fr1(c.niv[c.niv.length-1][2])})]))});
  var max=CRIT.reduce(function(a,c){return a+c.niv[c.niv.length-1][2]},0);
  tb.appendChild(h("tr",{cls:"tot"},[h("td",{text:"Total"}),h("td",{text:"ramené sur 10 pour la plaque"}),h("td",{cls:"num",text:fr1(max)})]));
  var t2=h("table",{cls:"tbar"},[h("thead",null,[h("tr",null,[h("th",{text:"Critère coté"}),h("th",{text:"Points par niveau"}),h("th",{cls:"num",text:"Max"})])]),tb]);
  modal("Barème de cotation",[
    h("p",{text:"Chaque annonce est lue automatiquement. Ce que l'annonce ne dit pas reste en NA, sur fond gris, jusqu'à ce que tu le cotes dans le menu Cotation de la fiche. Un critère en NA compte pour 0 point."}),t1,t2,
    h("p",{text:"Le meublé et le loyer ne donnent aucun point. Barème revu le 15 décembre 2026, niveau intermédiaire pour l'énergie (classe D) ajouté le 16."})],[{label:"Fermer"}])}
$("btn-bareme").addEventListener("click",bareme);
$("btn-help").addEventListener("click",function(){
  modal("Comment ça marche",[
    h("p",{text:"La plaque bleue de chaque fiche donne son score sur 10. Le détail est dans « Cotation », sur la fiche, et le barème complet dans le menu Plus."}),
    h("p",{text:"Ampoule : l'interrupteur de chaque fiche se règle à la main. Allume-le pour un logement qui vaut le coup (réponse du propriétaire, visite prévue ou faite). Les fiches allumées sont entourées de jaune et passent en tête de leur groupe. Le bouton « Allumés seulement », dans les filtres, masque les biens éteints, restés sans réponse."}),
    h("p",{text:"Pastilles : chaque critère a son petit logo de couleur sur la fiche. Vert : oui. Jaune : moyen. Rouge : non. Gris : à définir. Un clic sur une pastille ouvre la cotation de l'annonce."}),
    h("p",{text:"NA : un critère sur fond gris n'a pas pu être lu dans l'annonce. Ouvre « Cotation » et choisis le niveau d'après les photos ou la visite. Un niveau encadré en pointillés vient de l'annonce ; clique un autre niveau pour le corriger, ou NA pour revenir à l'annonce."}),
    h("p",{text:"Hors critères : sans extérieur accessible au chat, sans cuisine ou au-dessus de 1 050 €, l'annonce est signalée en haut de page. Tu peux la corriger dans « Cotation » ou la retirer."}),
    h("p",{text:"NOK : choisir « NOK (supprimer) » dans Mon avis demande une confirmation, puis retire l'annonce pour de bon. Un prochain import ne la fera pas revenir."}),
    h("p",{text:"Import Excel : les annonces déjà connues sont mises à jour sans toucher à ton avis, ton suivi, ta cotation ni tes notes. Les nouvelles arrivent dans « Nouveaux »."}),
    h("p",{text:"À relancer : s'affiche quand un mail est envoyé depuis 3 jours ou plus sans réponse notée."})],[{label:"Fermer"}])});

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
    b._cot={};var lire=function(titre){var k=col[norm(titre).trim()];if(k==null)return "";var cc=cell(R,k);return cc&&cc.v!=null?String(cc.v).trim():""};
    CRIT.forEach(function(c){var v=lire("Cotation : "+c.label);c.niv.forEach(function(nv){if(nv[1]===v)b._cot[c.id]=nv[0]})});
    OBLIG.forEach(function(o){var v=lire("Obligatoire : "+o.court);if(v==="Oui")b._cot[o.id]="ok";else if(v==="Non")b._cot[o.id]="ko";else if(v==="À définir")b._cot[o.id]="adefinir"});
    b.cotNote=lire("Remarques cotation");b.allume=lire("Allumé").toLowerCase()==="oui";
    out.push(b)}
  return out}
/* Ne garde d'une cotation importée que ce qui diffère de la lecture automatique de l'annonce. */
function cotManuelle(rec,src){var out={},c=cotation(rec);c.rows.forEach(function(r){var v=src[r.c.id];if(v&&v!==r.auto)out[r.c.id]=v});c.ob.forEach(function(x){var v=src[x.o.id];if(v&&v!==x.auto)out[x.o.id]=v});return out}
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
      if(b.allume&&!cur.allume)p.allume=true;
      if(!cur.cot||!Object.keys(cur.cot).length){var mm=cotManuelle(cur,b._cot||{});if(Object.keys(mm).length)p.cot=mm}
      if(b.cotNote&&!cur.cotNote)p.cotNote=b.cotNote;
      if(Object.keys(p).length)plan.upd.push([ex,p]);else plan.same++;return}
    if(state.supprimes[id]||(s&&goneSig[s])){plan.skipDel++;return}
    var rec={ajoute:b.ajoute,ville:b.ville,type:b.type,surface:b.surface,chambres:b.chambres,loyer:b.loyer,baignoire:b.baignoire,exterieur:b.exterieur,cuisine:b.cuisine,meuble:b.meuble,detail:b.detail,url:b.url,source:b.source,avis:b.avis,suivi:b.suivi,dateContact:b.dateContact,dateVisite:b.dateVisite,commentaire:b.commentaire,grandeSdb:b.grandeSdb};rec.cot=cotManuelle(rec,b._cot||{});rec.cotNote=b.cotNote||"";if(b.allume)rec.allume=true;plan.add.push([id,rec])});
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
  var tete=["Ajouté le","Ville","Type","Surface (m²)","Chambres","Loyer (€/mois)","Baignoire","Extérieur","Cuisine","Meublé","Score /10","Mon avis","Mon suivi","Contact le","Visite le","Commentaires","Grande salle de bains","Détail de l'annonce","Source","URL","Points","Hors critères"];
  OBLIG.forEach(function(o){tete.push("Obligatoire : "+o.court)});CRIT.forEach(function(c){tete.push("Cotation : "+c.label)});tete.push("Remarques cotation");tete.push("Allumé");
  var rows=[tete];
  ids().map(function(id){return state.biens[id]}).sort(function(x,y){return score(y)-score(x)}).forEach(function(b){var c=cotation(b),sdb=c.rows[0].v==="grande";
    var l=[b.ajoute||"",b.ville||"",b.type||"",b.surface,b.chambres,b.loyer,b.baignoire||"",b.exterieur||"",b.cuisine||"",b.meuble||"",c.score,b.avis||"NOUVEAU",b.suivi||"",b.dateContact||"",b.dateVisite||"",b.commentaire||"",sdb?"Oui":"",b.detail||"",b.source||"",b.url||"",c.pts,c.ko.length?"Oui":""];
    c.ob.forEach(function(x){l.push(x.etat==="ok"?"Oui":x.etat==="ko"?"Non":"À définir")});c.rows.forEach(function(r){l.push(r.niv?r.niv[1]:"NA")});l.push(b.cotNote||"");l.push(b.allume?"Oui":"");rows.push(l)});
  var ws=XLSX.utils.aoa_to_sheet(rows);ws["!cols"]=[11,18,8,10,9,11,13,26,22,8,8,10,15,11,11,40,10,60,14,40,8,10,14,14,14,16,10,10,16,12,12,22,12,14,40,8].map(function(w){return {wch:w}});
  var wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Annonces");XLSX.writeFile(wb,"Suivi_logement_"+today()+".xlsx")});

/* ---------- démarrage ---------- */
function start(){
  loadCfg();
  var invite=lireInvitation();
  var had=loadLocal();
  var ready=function(){loaded=true;render(true);if(cfg.url)sync(false).then(function(ok){if(invite)toast(ok?"Cet appareil est relié à vos annonces":"Lien reçu, mais la feuille ne répond pas pour l'instant")})};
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
