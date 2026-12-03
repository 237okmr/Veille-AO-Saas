// >>> FICHIER : UE_TED.gs <<< (nouveau — test en lecture seule, rien n'est écrit dans le classeur)
/**
 * Essai de l'API publique TED (Tenders Electronic Daily, Union européenne) pour voir si
 * elle remonte des avis pertinents pour le Cameroun (marchés financés par l'UE, acheteur
 * "INTPA - International Partnerships", lieu d'exécution Cameroun).
 *
 * N'écrit RIEN dans le classeur, n'envoie aucun e-mail. Journal (Logger.log) uniquement.
 * Aucune clé API nécessaire : l'API de recherche TED est publique.
 */

const UETED_ENDPOINT = "https://api.ted.europa.eu/v3/notices/search";
const UETED_CHAMPS = ["publication-number", "notice-title", "buyer-name", "place-of-performance", "deadline-date-lot"];
const UETED_TAMPON_NOM = "TED_UE";
const UETED_TAMPON_ENTETES = ["ID_AO", "Numero_Avis", "Date_Collecte", "Date_publication", "Source_Plateforme", "Titre_AO", "Maitre_Ouvrage", "Region", "Type_Procedure", "Type_Budget", "Montant", "Date_Limite", "Lien_Fiche_Detail", "Lien_DAO", "Statut_Traitement", "Type_Publication", "Attributaire_Principal", "Montant_Attribue", "Date_Attribution", "Trace_Doublon"];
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
// REMPLISSAGE DE L'ONGLET TAMPON (écrit UNIQUEMENT dans TED_UE, jamais TOUS_AO)
// ---------------------------------------------------------------------------

/** Extrait un texte lisible d'un champ TED (chaîne, tableau, ou objet multilingue). */
function uetedExtraireTexte(valeur) {
  if (valeur === undefined || valeur === null) return "";
  if (typeof valeur === "string") return valeur;
  if (Array.isArray(valeur)) return valeur.join(", ");
  const preferences = ["fra", "eng"];
  for (let i = 0; i < preferences.length; i++) {
    const v = valeur[preferences[i]];
    if (v && v.length) return v[0];
  }
  const clefs = Object.keys(valeur);
  for (let i = 0; i < clefs.length; i++) {
    const v = valeur[clefs[i]];
    if (v && v.length) return v[0];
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

/** Crée l'onglet TED_UE avec ses en-têtes s'il n'existe pas déjà. */
function uetedObtenirOngletTampon() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let feuille = ss.getSheetByName(UETED_TAMPON_NOM);
  if (!feuille) {
    feuille = ss.insertSheet(UETED_TAMPON_NOM);
    feuille.appendRow(UETED_TAMPON_ENTETES);
    feuille.setFrozenRows(1);
  }
  return feuille;
}

/**
 * Remplit l'onglet TED_UE avec les avis Cameroun (buyer-country = CMR) des
 * UETED_FENETRE_JOURS derniers jours, non déjà présents. N'ÉCRIT RIEN dans
 * TOUS_AO. Statut forcé à NOUVEAU ; aucune ligne existante n'est modifiée.
 */
function uetedRemplirTampon() {
  Logger.log("=================================================");
  Logger.log("[TED] Remplissage de l'onglet " + UETED_TAMPON_NOM + " (fenêtre " + UETED_FENETRE_JOURS + "j)");
  const feuille = uetedObtenirOngletTampon();
  const champs = UETED_CHAMPS.concat(["publication-date"]);
  const corps = {
    query: '(buyer-country = CMR OR place-of-performance IN (CMR)) SORT BY publication-date DESC',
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
  if (reponse.getResponseCode() !== 200) {
    Logger.log("❌ HTTP " + reponse.getResponseCode() + " — abandon, rien écrit.");
    Logger.log("=================================================");
    return;
  }
  const j = JSON.parse(reponse.getContentText());
  const avisBruts = j.notices || [];

  const limite = new Date();
  limite.setDate(limite.getDate() - UETED_FENETRE_JOURS);

  const dataExistante = feuille.getDataRange().getValues();
  const dejaPresents = new Set();
  for (let i = 1; i < dataExistante.length; i++) {
    dejaPresents.add(String(dataExistante[i][1] || "").trim());
  }

  let ajoutes = 0, horsFenetre = 0, dejaLa = 0;
  avisBruts.forEach(function (a) {
    const pd = a["publication-date"];
    const d = pd ? new Date(pd) : null;
    if (!d || isNaN(d.getTime()) || d < limite) { horsFenetre++; return; }

    const numero = a["publication-number"] || "";
    if (!numero || dejaPresents.has(numero)) { dejaLa++; return; }

    const ligne = [
      "TED_" + numero, numero,
      Utilities.formatDate(new Date(), "Africa/Douala", "yyyy-MM-dd HH:mm"),
      uetedFormaterDateFr(pd), "TED (UE)",
      uetedExtraireTexte(a["notice-title"]), uetedExtraireTexte(a["buyer-name"]),
      uetedExtraireTexte(a["place-of-performance"]), "", "", "", "",
      uetedLienNotice(a), "", "NOUVEAU", "Appel_Offres", "", "", "", ""
    ];
    feuille.appendRow(ligne);
    dejaPresents.add(numero);
    ajoutes++;
  });

  Logger.log("Avis reçus : " + avisBruts.length + " | ✅ ajoutés : " + ajoutes +
             " | hors fenêtre " + UETED_FENETRE_JOURS + "j : " + horsFenetre +
             " | déjà présents : " + dejaLa);
  Logger.log("(Rien écrit dans TOUS_AO — uniquement dans l'onglet " + UETED_TAMPON_NOM + ".)");
  Logger.log("=================================================");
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
// FUSION DU TAMPON VERS TOUS_AO (écrit en production — tester en bac à sable
// avant toute exécution sur le classeur de production)
// ---------------------------------------------------------------------------

/**
 * Copie dans TOUS_AO chaque ligne de TED_UE encore au statut NOUVEAU, marque
 * ensuite cette ligne FUSIONNÉ dans le tampon (jamais supprimée, jamais
 * refusionnée), puis relance le dédoublonnage habituel (Deduplication.gs) sur
 * TOUS_AO pour que les nouveaux avis TED soient traités comme n'importe quelle
 * autre collecte, y compris vis-à-vis des écritures de Spark.
 */
function uetedFusionnerVersTousAo() {
  Logger.log("=================================================");
  Logger.log("[TED] Fusion de l'onglet " + UETED_TAMPON_NOM + " vers TOUS_AO");
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tampon = ss.getSheetByName(UETED_TAMPON_NOM);
  const tousAo = ss.getSheetByName("TOUS_AO");
  if (!tampon || !tousAo) {
    Logger.log("❌ Onglet " + (tampon ? "TOUS_AO" : UETED_TAMPON_NOM) + " introuvable — abandon.");
    Logger.log("=================================================");
    return;
  }

  const data = tampon.getDataRange().getValues();
  let fusionnes = 0;
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][14] || "").trim() !== "NOUVEAU") continue;
    tousAo.appendRow(data[i]);
    tampon.getRange(i + 1, 15).setValue("FUSIONNÉ");
    fusionnes++;
  }

  Logger.log("✅ " + fusionnes + " avis fusionnés vers TOUS_AO.");
  if (fusionnes > 0) {
    Logger.log("[TED] Lancement du dédoublonnage habituel sur TOUS_AO...");
    dedupExecuterPostCollecte();
  }
  Logger.log("=================================================");
}

/**
 * Enchaîne le remplissage du tampon TED_UE puis la fusion vers TOUS_AO.
 * Prête à être appelée par un futur déclencheur quotidien (non installé ici).
 */
function uetedCollecteQuotidienne() {
  uetedRemplirTampon();
  uetedFusionnerVersTousAo();
}
