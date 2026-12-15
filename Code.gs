/**
 * Suivi logement — stockage des données dans une feuille Google et synchronisation entre appareils.
 *
 * À coller dans une feuille Google : Extensions > Apps Script.
 * Puis Déployer > Nouveau déploiement > Application web
 *   - Exécuter en tant que : Moi
 *   - Qui a accès : Tout le monde
 * Le mot de passe se règle dans les paramètres du projet, pas dans ce code :
 *   Paramètres du projet (roue dentée) > Propriétés du script > Ajouter une propriété
 *   - Propriété : MOT_DE_PASSE
 *   - Valeur : le mot de passe de ton choix
 * L'adresse obtenue (elle finit par /exec) et ce mot de passe se saisissent
 * dans l'appli, bouton « Synchronisation », une fois sur chaque appareil.
 *
 * La feuille reçoit deux onglets, « biens » et « supprimes » : une ligne par annonce
 * (identifiant, date de dernière modification, contenu). Ne les modifie pas à la main.
 */

/** Lit le mot de passe dans les propriétés du script (jamais écrit dans le code). */
function motDePasse_() {
  return PropertiesService.getScriptProperties().getProperty('MOT_DE_PASSE') || '';
}

/** Contrôle le mot de passe reçu. Renvoie '' si tout va bien, sinon le code d'erreur. */
function refus_(recu) {
  var attendu = motDePasse_();
  if (!attendu) return 'config';
  return recu === attendu ? '' : 'cle';
}

function doGet(e) {
  var refus = refus_(e && e.parameter ? e.parameter.key : '');
  if (refus) return sortie_({ error: refus });
  return sortie_({ state: lire_() });
}

function doPost(e) {
  var corps;
  try { corps = JSON.parse(e.postData.contents); } catch (err) { return sortie_({ error: 'format' }); }
  var refus = refus_(corps ? corps.key : '');
  if (refus) return sortie_({ error: refus });
  var verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    var fusion = fusionner_(lire_(), corps.state || {});
    ecrire_(fusion);
    return sortie_({ state: fusion });
  } finally {
    verrou.releaseLock();
  }
}

/** Fusion par annonce : la version modifiée le plus récemment gagne ; une suppression
 *  plus récente que la dernière modification retire l'annonce pour tous les appareils. */
function fusionner_(a, b) {
  var out = { biens: {}, supprimes: {} };
  [a, b].forEach(function (s) {
    ['biens', 'supprimes'].forEach(function (col) {
      var src = (s && s[col]) || {};
      for (var id in src) {
        var cur = out[col][id];
        if (!cur || (src[id].maj || 0) > (cur.maj || 0)) out[col][id] = src[id];
      }
    });
  });
  for (var id in out.supprimes) {
    var x = out.biens[id];
    if (x) {
      if ((x.maj || 0) <= (out.supprimes[id].maj || 0)) delete out.biens[id];
      else delete out.supprimes[id];
    }
  }
  return out;
}

function onglet_(nom) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(nom);
  if (!sh) { sh = ss.insertSheet(nom); sh.getRange(1, 1, 1, 3).setValues([['id', 'maj', 'json']]); }
  return sh;
}

function lire_() {
  var etat = { biens: {}, supprimes: {} };
  ['biens', 'supprimes'].forEach(function (nom) {
    var sh = onglet_(nom), n = sh.getLastRow();
    if (n < 2) return;
    sh.getRange(2, 1, n - 1, 3).getValues().forEach(function (l) {
      if (!l[0]) return;
      try { etat[nom][String(l[0])] = JSON.parse(l[2]); } catch (err) {}
    });
  });
  return etat;
}

function ecrire_(etat) {
  ['biens', 'supprimes'].forEach(function (nom) {
    var sh = onglet_(nom), n = sh.getLastRow();
    if (n > 1) sh.getRange(2, 1, n - 1, 3).clearContent();
    var lignes = Object.keys(etat[nom]).sort().map(function (id) {
      return [id, etat[nom][id].maj || 0, JSON.stringify(etat[nom][id])];
    });
    if (lignes.length) sh.getRange(2, 1, lignes.length, 3).setValues(lignes);
  });
}

function sortie_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
