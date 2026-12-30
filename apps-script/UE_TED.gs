// >>> FICHIER : UE_TED.gs <<< (à coller dans l'onglet du même nom)
/**
 * Collecte des avis de l'Union européenne liés au Cameroun, via l'API publique TED
 * (Tenders Electronic Daily). Aucune clé API nécessaire.
 *
 * SEULE uetedCollecteQuotidienne() écrit dans le classeur (onglet TOUS_AO).
 * Toutes les autres fonctions sont en lecture seule. Aucun e-mail.
 */

const UETED_ENDPOINT = "https://api.ted.europa.eu/v3/notices/search";
const UETED_CHAMPS = ["publication-number", "notice-title", "buyer-name", "place-of-performance", "deadline-date-lot"];
const UETED_CHAMPS_COLLECTE = [
  "publication-number", "publication-date", "form-type", "procedure-identifier", "procedure-type",
  "notice-title", "buyer-name", "place-of-performance",
  "deadline-receipt-tender-date-lot", "deadline-receipt-tender-time-lot",
  "deadline-receipt-request-date-lot", "deadline-receipt-request-time-lot",
  "deadline-receipt-expressions-date-lot", "deadline-receipt-expressions-time-lot",
  "estimated-value-proc", "estimated-value-cur-proc", "total-value", "total-value-cur", "winner-name"
];
const UETED_PAYS_MAX = 15;                        // au-delà, l'avis concerne trop peu le Cameroun
const UETED_PARITE_EURO_FCFA = 655.957;           // parité fixe officielle
const UETED_ATTRIBUTIONS_DEPUIS = "2026-12-31";   // attributions plus anciennes ignorées
const UETED_DEPART_MAX_MS = 150000;               // routine de nuit : ne démarre plus après 150 s
const UETED_FENETRE_JOURS = 180;

/** Appelle l'API TED avec une requête donnée et renvoie la réponse brute (ou l'erreur). */
function uetedAppeler(requete, limite) {
  const corps = {
    query: requete,
    fields: UETED_CHAMPS,
    page: 1,
    limit: limite || 5,
    scope: "ALL",
    checkQuerySyntax: false,
    paginationMode: "PAGE_NUMBER"
  };
  const options = {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(corps),
    muteHttpExceptions: true
  };
  const reponse = UrlFetchApp.fetch(UETED_ENDPOINT, options);
  return {
    requete: requete,
    statut: reponse.getResponseCode(),
    corps: reponse.getContentText()
  };
}

/**
 * Test 1 : essaie plusieurs requêtes candidates et journalise ce que chacune renvoie
 * (nombre total, et les 1500 premiers caractères bruts pour inspection).
 * Aucune écriture, aucun envoi d'e-mail. Peut être lancé tel quel en production.
 */
function uetedTesterRequetes() {
  const essais = [
    'place-of-performance IN (CMR)',
    'buyer-name = "International Partnerships"',
    'buyer-country = CMR'
  ];

  essais.forEach(function (q) {
    Logger.log("=================================================");
    Logger.log("Requête testée : " + q);
    try {
      const r = uetedAppeler(q, 5);
      Logger.log("HTTP " + r.statut);
      let apercu = r.corps || "";
      let total = null;
      try {
        const j = JSON.parse(apercu);
        total = (j.totalNoticeCount !== undefined) ? j.totalNoticeCount
              : (j.total !== undefined ? j.total : null);
      } catch (e) { /* réponse non JSON, on journalise brut */ }
      if (total !== null) Logger.log("Total d'avis trouvés : " + total);
      if (apercu.length > 1500) apercu = apercu.substring(0, 1500) + "…(tronqué)";
      Logger.log("Réponse brute : " + apercu);
    } catch (e) {
      Logger.log("❌ Échec de l'appel : " + e.message);
    }
  });
  Logger.log("=================================================");
  Logger.log("✅ Test terminé (lecture seule, rien n'a été écrit ni envoyé).");
}

/** Extrait la date limite la plus tardive d'un avis (deadline-date-lot peut être un tableau ou une chaîne). */
function uetedDateLimiteLaPlusTardive(avis) {
  let valeurs = avis["deadline-date-lot"];
  if (valeurs === undefined || valeurs === null) return null;
  if (!Array.isArray(valeurs)) valeurs = [valeurs];
  let plusTardive = null;
  valeurs.forEach(function (v) {
    const d = new Date(v);
    if (!isNaN(d.getTime()) && (plusTardive === null || d > plusTardive)) plusTardive = d;
  });
  return plusTardive;
}

/**
 * Test 2 (lecture seule) : sur la requête la plus précise (buyer-country = CMR),
 * vérifie combien d'avis ont une date limite (deadline-date-lot) encore future,
 * pour confirmer que ce filtre élimine bien les avis anciens (2016/2020) repérés au test 1.
 * Aucune écriture, aucun envoi d'e-mail.
 */
function uetedTesterFiltreDate() {
  const maintenant = new Date();
  Logger.log("=================================================");
  Logger.log("Test du filtre « date limite encore future » sur buyer-country = CMR");
  try {
    const r = uetedAppeler('buyer-country = CMR', 50);
    Logger.log("HTTP " + r.statut);
    const j = JSON.parse(r.corps);
    const avis = j.notices || [];
    let futurs = 0, passes = 0, sansDeadline = 0;
    const exemplesFuturs = [], exemplesPasses = [];
    avis.forEach(function (a) {
      const dl = uetedDateLimiteLaPlusTardive(a);
      if (dl === null) {
        sansDeadline++;
      } else if (dl > maintenant) {
        futurs++;
        if (exemplesFuturs.length < 3) exemplesFuturs.push(a["publication-number"] + " (limite " + dl.toISOString().slice(0, 10) + ")");
      } else {
        passes++;
        if (exemplesPasses.length < 3) exemplesPasses.push(a["publication-number"] + " (limite " + dl.toISOString().slice(0, 10) + ")");
      }
    });
    Logger.log("Total avis reçus : " + avis.length);
    Logger.log("✅ Date limite encore future (à retenir) : " + futurs + " — exemples : " + exemplesFuturs.join(", "));
    Logger.log("⏱️ Date limite déjà passée (à écarter) : " + passes + " — exemples : " + exemplesPasses.join(", "));
    Logger.log("❔ Sans deadline-date-lot exploitable (à décider) : " + sansDeadline);
  } catch (e) {
    Logger.log("❌ Échec du test : " + e.message);
  }
  Logger.log("=================================================");
  Logger.log("✅ Test terminé (lecture seule, rien n'a été écrit ni envoyé).");
}

// ---------------------------------------------------------------------------
// MISE EN FORME DES CHAMPS
// ---------------------------------------------------------------------------

/** Extrait un texte lisible d'un champ TED (chaîne, tableau, ou objet multilingue). */
function uetedExtraireTexte(valeur) {
  if (valeur === undefined || valeur === null) return "";
  if (typeof valeur === "string") return valeur;
  if (Array.isArray(valeur)) return valeur.join(", ");
  const preferences = ["fra", "eng"];
  for (let i = 0; i < preferences.length; i++) {
    const v = valeur[preferences[i]];
    if (v && v.length) return Array.isArray(v) ? v[0] : v;
  }
  const clefs = Object.keys(valeur);
  for (let i = 0; i < clefs.length; i++) {
    const v = valeur[clefs[i]];
    if (v && v.length) return Array.isArray(v) ? v[0] : v;
  }
  return "";
}

/** "2026-09-16+02:00" -> "16-09-2026" (format déjà utilisé dans TOUS_AO). */
function uetedFormaterDateFr(iso) {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  if (!m) return String(iso);
  return m[3] + "-" + m[2] + "-" + m[1];
}

/** Lien vers la fiche PDF de l'avis, en français si disponible, sinon anglais, sinon la première langue trouvée. */
function uetedLienNotice(avis) {
  const pdf = avis.links && avis.links.pdf;
  if (!pdf) return "";
  if (pdf.FRA) return pdf.FRA;
  if (pdf.ENG) return pdf.ENG;
  const clefs = Object.keys(pdf);
  return clefs.length ? pdf[clefs[0]] : "";
}

/**
 * Diagnostic (lecture seule) : pourquoi deadline-date-lot est absent, en inspectant
 * le type d'avis (notice-type) et les clés brutes du premier avis reçu.
 */
function uetedDiagnostiquerTypeAvis() {
  const champsDiag = UETED_CHAMPS.concat(["notice-type", "publication-date"]);
  const corps = {
    query: 'buyer-country = CMR',
    fields: champsDiag,
    page: 1,
    limit: 10,
    scope: "ALL",
    checkQuerySyntax: false,
    paginationMode: "PAGE_NUMBER"
  };
  const options = {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(corps),
    muteHttpExceptions: true
  };
  Logger.log("=================================================");
  try {
    const reponse = UrlFetchApp.fetch(UETED_ENDPOINT, options);
    Logger.log("HTTP " + reponse.getResponseCode());
    const texte = reponse.getContentText();
    const j = JSON.parse(texte);
    const avis = j.notices || [];
    avis.forEach(function (a, i) {
      Logger.log((i + 1) + ". " + a["publication-number"] + " | type=" + JSON.stringify(a["notice-type"]) + " | publi=" + JSON.stringify(a["publication-date"]) + " | deadline=" + JSON.stringify(a["deadline-date-lot"]));
    });
    Logger.log("Clés du premier avis : " + (avis[0] ? Object.keys(avis[0]).join(", ") : "aucun avis"));
  } catch (e) {
    Logger.log("❌ Échec : " + e.message);
  }
  Logger.log("=================================================");
  Logger.log("✅ Diagnostic terminé (lecture seule, rien n'a été écrit ni envoyé).");
}

/**
 * Test 3 (lecture seule) : distribution des dates de publication (publication-date)
 * sur les 3 requêtes candidates, pour choisir une fenêtre de fraîcheur réaliste.
 * Aucune écriture, aucun envoi d'e-mail.
 */
function uetedTesterFenetrePublication() {
  const essais = [
    'place-of-performance IN (CMR)',
    'buyer-name = "International Partnerships"',
    'buyer-country = CMR'
  ];
  const champs = UETED_CHAMPS.concat(["publication-date"]);
  const maintenant = new Date();
  essais.forEach(function (q) {
    Logger.log("=================================================");
    Logger.log("Requête testée : " + q);
    try {
      const corps = {
        query: q,
        fields: champs,
        page: 1,
        limit: 50,
        scope: "ALL",
        checkQuerySyntax: false,
        paginationMode: "PAGE_NUMBER"
      };
      const options = {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify(corps),
        muteHttpExceptions: true
      };
      const reponse = UrlFetchApp.fetch(UETED_ENDPOINT, options);
      Logger.log("HTTP " + reponse.getResponseCode());
      const j = JSON.parse(reponse.getContentText());
      const avis = j.notices || [];
      let j30 = 0, j90 = 0, j365 = 0, plusVieux = 0, sansDate = 0;
      let plusRecente = null;
      avis.forEach(function (a) {
        const pd = a["publication-date"];
        const d = pd ? new Date(pd) : null;
        if (!d || isNaN(d.getTime())) { sansDate++; return; }
        if (plusRecente === null || d > plusRecente) plusRecente = d;
        const joursEcoules = (maintenant - d) / (1000 * 60 * 60 * 24);
        if (joursEcoules <= 30) j30++;
        else if (joursEcoules <= 90) j90++;
        else if (joursEcoules <= 365) j365++;
        else plusVieux++;
      });
      Logger.log("Total reçu (sur " + (j.totalNoticeCount !== undefined ? j.totalNoticeCount : "?") + " au total) : " + avis.length);
      Logger.log("≤30j : " + j30 + " | ≤90j : " + j90 + " | ≤365j : " + j365 + " | plus vieux : " + plusVieux + " | sans date : " + sansDate);
      Logger.log("Publication la plus récente vue : " + (plusRecente ? plusRecente.toISOString().slice(0, 10) : "aucune"));
    } catch (e) {
      Logger.log("❌ Échec : " + e.message);
    }
  });
  Logger.log("=================================================");
  Logger.log("✅ Test terminé (lecture seule, rien n'a été écrit ni envoyé).");
}

/**
 * Test 4 (lecture seule) : essaie un tri explicite "SORT BY publication-date DESC"
 * dans la requête, pour voir si l'API accepte ce tri et si des avis plus récents
 * que ceux vus au hasard apparaissent. Aucune écriture, aucun envoi d'e-mail.
 */
function uetedTesterTriDate() {
  const essais = [
    'buyer-country = CMR SORT BY publication-date DESC',
    'buyer-name = "International Partnerships" SORT BY publication-date DESC'
  ];
  const champs = UETED_CHAMPS.concat(["publication-date"]);
  essais.forEach(function (q) {
    Logger.log("=================================================");
    Logger.log("Requête testée : " + q);
    try {
      const corps = {
        query: q,
        fields: champs,
        page: 1,
        limit: 5,
        scope: "ALL",
        checkQuerySyntax: false,
        paginationMode: "PAGE_NUMBER"
      };
      const options = {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify(corps),
        muteHttpExceptions: true
      };
      const reponse = UrlFetchApp.fetch(UETED_ENDPOINT, options);
      Logger.log("HTTP " + reponse.getResponseCode());
      const texte = reponse.getContentText();
      let apercu = texte.length > 1200 ? texte.substring(0, 1200) + "…(tronqué)" : texte;
      Logger.log("Réponse brute : " + apercu);
    } catch (e) {
      Logger.log("❌ Échec : " + e.message);
    }
  });
  Logger.log("=================================================");
  Logger.log("✅ Test terminé (lecture seule, rien n'a été écrit ni envoyé).");
}

// ---------------------------------------------------------------------------
// COLLECTE VERS TOUS_AO (LOT UE, 30/12/2026)
//
//   uetedTesterCollecteABlanc()  : lecture seule, journalise ce qui serait écrit
//   uetedCollecteQuotidienne()   : ÉCRIT dans TOUS_AO (à faire appeler par la
//                                  routine de nuit, juste après l'ARMP)
//
// Une ligne par marché : ID_AO = "TED_" + identifiant européen de procédure,
// commun à toutes les republications d'un même marché. Une republication ne
// crée donc pas de ligne : elle corrige Date_Limite et Lien_Fiche_Detail.
// Aucune ligne supprimée, aucun statut modifié, aucun e-mail, aucun appel IA.
// La déduplication et la validation habituelles passent ensuite.
// ---------------------------------------------------------------------------

/** Renvoie toujours un tableau (l'API donne tantôt une valeur, tantôt une liste). */
function uetedListe(valeur) {
  if (valeur === undefined || valeur === null || valeur === "") return [];
  return Array.isArray(valeur) ? valeur : [valeur];
}

/** Codes pays distincts d'un avis ("CMR", "FRA"...). Les codes de région ("FR101") sont ignorés. */
function uetedPays(avis) {
  const pays = uetedListe(avis["place-of-performance"]).filter(function (c) { return /^[A-Z]{3}$/.test(c); });
  return Array.from(new Set(pays));
}

/** "2027-03-05+01:00" et "10:00:00+01:00" -> { date, avecHeure }. Sans heure : fin de journée à Douala. */
function uetedEcheance(jour, heure) {
  const j = /^(\d{4}-\d{2}-\d{2})/.exec(String(jour || ""));
  if (!j) return null;
  const h = /^(\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?(Z|[+\-]\d{2}:\d{2})?$/.exec(String(heure || ""));
  const heureComplete = h ? (h[1].length === 5 ? h[1] + ":00" : h[1]) : "23:59:59";
  const decalage = h ? (h[2] || "+01:00") : "+01:00";
  const d = new Date(j[1] + "T" + heureComplete + decalage);
  return isNaN(d.getTime()) ? null : { date: d, avecHeure: !!h };
}

/** Prochaine échéance encore ouverte (la plus proche si le marché a plusieurs lots), ou null. */
function uetedProchaineEcheance(avis, maintenant) {
  const familles = ["tender", "request", "expressions"];
  for (let f = 0; f < familles.length; f++) {
    const jours = uetedListe(avis["deadline-receipt-" + familles[f] + "-date-lot"]);
    if (!jours.length) continue;
    const heures = uetedListe(avis["deadline-receipt-" + familles[f] + "-time-lot"]);
    const alignees = heures.length === jours.length;
    let prochaine = null;
    jours.forEach(function (jour, i) {
      const e = uetedEcheance(jour, alignees ? heures[i] : "");
      if (e && e.date > maintenant && (!prochaine || e.date < prochaine.date)) prochaine = e;
    });
    return prochaine;
  }
  return null;
}

/** Échéance au format de TOUS_AO, à l'heure de Douala : "05-03-2027 10:00" (ou sans heure). */
function uetedFormaterEcheance(echeance) {
  return Utilities.formatDate(echeance.date, "Africa/Douala", echeance.avecHeure ? "dd-MM-yyyy HH:mm" : "dd-MM-yyyy");
}

/**
 * Montant en FCFA : le filtre « montant minimum » des clients lit tous les chiffres
 * comme des FCFA. L'euro est converti à sa parité fixe ; toute autre devise donne
 * « Non précisé » plutôt qu'un montant trompeur.
 */
function uetedMontantFcfa(montant, devise) {
  const n = Number(montant);
  if (!isFinite(n) || n <= 0) return "Non précisé";
  const code = String(uetedListe(devise)[0] || "").toUpperCase();
  let fcfa;
  if (code === "EUR") fcfa = Math.round(n * UETED_PARITE_EURO_FCFA);
  else if (code === "XAF") fcfa = Math.round(n);
  else return "Non précisé";
  return String(fcfa).replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " FCFA";
}

/** Noms des attributaires (sans répétition), ou "" si le marché n'a pas été attribué. */
function uetedAttributaires(avis) {
  const noms = avis["winner-name"];
  if (!noms) return "";
  let liste = noms;
  if (typeof noms === "object" && !Array.isArray(noms)) {
    liste = noms.fra || noms.eng || noms[Object.keys(noms)[0]];
  }
  return Array.from(new Set(uetedListe(liste))).join(", ").substring(0, 250);
}

/** Interroge l'API (une seule requête, lecture seule). Lève une erreur si la réponse est inexploitable. */
function uetedLireAvisCameroun() {
  const reponse = UrlFetchApp.fetch(UETED_ENDPOINT, {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify({
      query: "(buyer-country = CMR OR place-of-performance IN (CMR)) SORT BY publication-date DESC",
      fields: UETED_CHAMPS_COLLECTE,
      page: 1,
      limit: 100,
      scope: "ALL",
      checkQuerySyntax: false,
      paginationMode: "PAGE_NUMBER"
    }),
    muteHttpExceptions: true
  });
  if (reponse.getResponseCode() !== 200) throw new Error("API TED : HTTP " + reponse.getResponseCode());
  const avis = JSON.parse(reponse.getContentText()).notices;
  if (!Array.isArray(avis)) throw new Error("API TED : réponse sans liste d'avis");
  return avis;
}

/**
 * Trie les avis reçus. N'écrit rien.
 * @return {Object} { marches: [{ id, ligne, dateLimite, lien, attribution }], ecartes: { motif: nombre } }
 */
function uetedPreparerMarches(avisBruts, maintenant) {
  const limite = new Date(maintenant.getTime() - UETED_FENETRE_JOURS * 24 * 3600 * 1000);
  const ecartes = {};
  const ecarter = function (motif) { ecartes[motif] = (ecartes[motif] || 0) + 1; };
  const vus = new Set();
  const marches = [];

  // La publication la plus récente d'un marché fait foi.
  const jourPublication = function (a) { return String(a["publication-date"] || "").substring(0, 10); };
  const tries = avisBruts.slice().sort(function (a, b) {
    return jourPublication(b).localeCompare(jourPublication(a)) ||
           String(b["publication-number"] || "").localeCompare(String(a["publication-number"] || ""));
  });

  tries.forEach(function (a) {
    const numero = String(a["publication-number"] || "").trim();
    const publieLe = jourPublication(a);
    const publication = uetedEcheance(publieLe, "");
    if (!numero || !publication || publication.date < limite) { ecarter("hors fenêtre"); return; }

    const type = a["form-type"];
    if (type !== "competition" && type !== "result") { ecarter("ni appel d'offres ni attribution"); return; }
    const attribution = type === "result";

    const id = "TED_" + (a["procedure-identifier"] || numero) + (attribution ? "_ATTR" : "");
    if (vus.has(id)) { ecarter("publication plus ancienne du même marché"); return; }
    vus.add(id);

    if (uetedPays(a).length > UETED_PAYS_MAX) { ecarter("plus de " + UETED_PAYS_MAX + " pays"); return; }

    let dateLimite = "N/A (Marché attribué)";
    let montant, attributaires = "N/A";
    if (attribution) {
      if (publieLe < UETED_ATTRIBUTIONS_DEPUIS) { ecarter("attribution antérieure au démarrage"); return; }
      attributaires = uetedAttributaires(a);
      if (!attributaires) { ecarter("procédure sans attributaire"); return; }
      montant = uetedMontantFcfa(a["total-value"], a["total-value-cur"]);
    } else {
      const echeance = uetedProchaineEcheance(a, maintenant);
      if (!echeance) { ecarter("clos ou sans date limite"); return; }
      dateLimite = uetedFormaterEcheance(echeance);
      montant = uetedMontantFcfa(a["estimated-value-proc"], a["estimated-value-cur-proc"]);
    }

    const lien = uetedLienNotice(a);
    const publieLeFr = uetedFormaterDateFr(publieLe);
    marches.push({
      id: id,
      attribution: attribution,
      dateLimite: dateLimite,
      lien: lien,
      ligne: [
        id, numero,
        Utilities.formatDate(maintenant, "Africa/Douala", "yyyy-MM-dd HH:mm"),
        publieLeFr, "TED (UE)",
        uetedExtraireTexte(a["notice-title"]).substring(0, 250),
        uetedExtraireTexte(a["buyer-name"]),
        "Nationale",
        attribution ? "ATTRIBUTION" : (a["procedure-type"] === "open" ? "AONO" : "AUTRE"),
        "Non précisé", montant,
        attribution ? dateLimite : "'" + dateLimite,
        lien, "", "NOUVEAU",
        attribution ? "Attribution" : "Appel_Offres",
        attributaires,
        attribution ? montant : "N/A",
        attribution ? publieLeFr : "N/A"
      ]
    });
  });
  return { marches: marches, ecartes: ecartes };
}

/** Valeur d'une cellule Date_Limite en texte comparable, que Sheets l'ait gardée en texte ou convertie en date. */
function uetedTexteCelluleDate(valeur, fuseau) {
  if (valeur instanceof Date) {
    return Utilities.formatDate(valeur, fuseau, "dd-MM-yyyy HH:mm").replace(/ 00:00$/, "");
  }
  return String(valeur || "").replace(/^'/, "").trim();
}

/**
 * Compare les marchés reçus aux lignes de TOUS_AO. N'écrit rien.
 * @return {Object} { ajouts: [marché], corrections: [{ row, id, avant, dateLimite, lien }], inchanges }
 */
function uetedPlanifierEcritures(marches, donnees, fuseau) {
  const lignesParId = new Map();
  for (let i = 1; i < donnees.length; i++) {
    const id = String(donnees[i][0] || "").trim();
    if (id.indexOf("TED_") === 0 && !lignesParId.has(id)) lignesParId.set(id, i);
  }
  const plan = { ajouts: [], corrections: [], inchanges: 0 };
  marches.forEach(function (m) {
    if (!lignesParId.has(m.id)) { plan.ajouts.push(m); return; }
    const i = lignesParId.get(m.id);
    const avant = uetedTexteCelluleDate(donnees[i][11], fuseau);
    if (m.attribution || avant === m.dateLimite) { plan.inchanges++; return; }
    plan.corrections.push({
      row: i + 1, id: m.id, avant: avant, dateLimite: m.dateLimite,
      lien: m.lien || String(donnees[i][12] || "")
    });
  });
  return plan;
}

/** Lit l'API et TOUS_AO, puis renvoie ce qu'il faudrait écrire. N'écrit rien. */
function uetedConstruirePlan() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName("TOUS_AO");
  if (!feuille) throw new Error("Onglet TOUS_AO introuvable");
  const avis = uetedLireAvisCameroun();
  const prepares = uetedPreparerMarches(avis, new Date());
  const plan = uetedPlanifierEcritures(prepares.marches, feuille.getDataRange().getValues(), ss.getSpreadsheetTimeZone());
  plan.feuille = feuille;
  plan.recus = avis.length;
  plan.ecartes = prepares.ecartes;
  return plan;
}

/** Journalise un plan d'écriture. */
function uetedJournaliserPlan(plan) {
  Logger.log("[TED] Avis reçus : " + plan.recus + " | à ajouter : " + plan.ajouts.length +
             " | dates à corriger : " + plan.corrections.length + " | déjà à jour : " + plan.inchanges);
  Object.keys(plan.ecartes).forEach(function (motif) {
    Logger.log("[TED]   écartés, " + motif + " : " + plan.ecartes[motif]);
  });
  plan.ajouts.forEach(function (m) {
    Logger.log("[TED]   + " + m.ligne[15] + " | " + m.ligne[1] + " | limite " + m.dateLimite + " | " +
               m.ligne[10] + " | " + m.ligne[6] + " | " + m.ligne[5]);
  });
  plan.corrections.forEach(function (c) {
    Logger.log("[TED]   ~ ligne " + c.row + " | " + c.id + " | " + c.avant + " -> " + c.dateLimite);
  });
}

/** TEST À BLANC : montre ce que la collecte écrirait. Aucune écriture, aucun e-mail, aucun appel IA. */
function uetedTesterCollecteABlanc() {
  uetedJournaliserPlan(uetedConstruirePlan());
  Logger.log("✅ Test à blanc terminé : rien n'a été écrit dans le classeur.");
}

/**
 * Collecte réelle : ÉCRIT dans TOUS_AO (nouveaux marchés, dates limites corrigées).
 * Dans la routine de nuit, ne démarre pas si celle-ci a déjà trop duré : les avis
 * seront repris la nuit suivante. Une erreur remonte à appelerCollecteurSecurise(),
 * qui la signale sans bloquer la suite.
 * @param {Object} [metriques] métriques de session de la routine de nuit
 */
function uetedCollecteQuotidienne(metriques) {
  if (metriques && metriques.debut) {
    const ecoule = Date.now() - new Date(metriques.debut).getTime();
    if (ecoule > UETED_DEPART_MAX_MS) {
      Logger.log("[TED] Collecte reportée à la nuit suivante : " + Math.round(ecoule / 1000) + " s déjà écoulées.");
      return;
    }
  }

  const ecrire = function () {
    const plan = uetedConstruirePlan();
    uetedJournaliserPlan(plan);
    plan.ajouts.forEach(function (m) { plan.feuille.appendRow(secNeutraliserLigne(m.ligne)); });
    plan.corrections.forEach(function (c) {
      // La ligne est relue juste avant l'écriture : si elle a bougé, on n'y touche pas.
      if (String(plan.feuille.getRange(c.row, 1).getValue()).trim() !== c.id) {
        Logger.log("[TED] Ligne " + c.row + " déplacée, correction ignorée : " + c.id);
        return;
      }
      plan.feuille.getRange(c.row, 12, 1, 2).setValues([["'" + c.dateLimite, secNeutraliserFormule(c.lien)]]);
    });
    Logger.log("[TED] ✅ Collecte terminée.");
  };

  if (typeof verrouExecuter === "function") verrouExecuter("Collecte Union européenne", ecrire, { alerter: false });
  else ecrire();
}
