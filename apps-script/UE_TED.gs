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
