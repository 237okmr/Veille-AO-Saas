// >>> FICHIER : SaaS_32_CoffreFort.gs <<< (NOUVEAU fichier à créer dans l'éditeur Apps Script)
/**
 * ============================================================================
 * SAAS — COFFRE-FORT ADMINISTRATIF CLIENT (BRIQUE 1 / 5, ÉTAPE 1.2)
 * ============================================================================
 * Lecture seule. Ne crée, ne modifie, ne supprime RIEN : ni ligne dans
 * PIECES_CLIENT, ni dossier/fichier dans Drive. L'onglet PIECES_CLIENT et le
 * dossier Drive « Coffre-fort clients » existent déjà (créés le 04/12/2026,
 * tous deux vides) ; ce fichier sait seulement les LIRE.
 *
 * PIECES_CLIENT (colonnes) : ID_CLIENT, TYPE_PIECE, DATE_EXPIRATION,
 * LIEN_DRIVE, STATUT (formule dans la feuille, ne jamais l'écraser),
 * DATE_MAJ.
 *
 * ÉTAPE 1.4 (cadrée et codée le 04/12/2026) : écran client « Mes pièces »,
 * LECTURE SEULE. saasRouterCoffreFort expose GET /client/coffre-fort (délégué
 * depuis saasRouterClient, SaaS_10_Client.gs) qui renvoie saasCoffreFortResumeClient
 * du client connecté. Pas d'upload côté client à cette étape (déposé par l'admin).
 *
 * Fonctions :
 *   saasCoffreFortListerPieces(idClient)  -> lecture seule : les pièces
 *                                            déposées + les pièces requises
 *                                            absentes (MANQUANTE, calculé ici,
 *                                            jamais écrit dans la feuille).
 *   saasCoffreFortResumeClient(idClient)  -> lecture seule : résumé (dossier
 *                                            Drive s'il existe déjà, compteurs
 *                                            par statut).
 *   saasCoffreFortTester(idClient)        -> à lancer À LA MAIN (bac à sable
 *                                            ou prod : aucune écriture) pour
 *                                            vérifier sur un client réel.
 *   saasRouterCoffreFort(route, methode, payload, user, e) -> étape 1.4,
 *                                            GET /client/coffre-fort.
 * ============================================================================
 */

const SAAS_SHEET_PIECES_CLIENT = "PIECES_CLIENT";
const SAAS_COFFREFORT_DOSSIER_NOM = "Coffre-fort clients";
const SAAS_COFFREFORT_TYPES_REQUIS = ["ANR", "CNPS", "REGISTRE_COMMERCE", "DOMICILIATION_BANCAIRE"];

/**
 * Dossier racine « Coffre-fort clients » s'il existe déjà. Ne le crée jamais.
 * Retourne null si absent (ne doit pas arriver : créé le 04/12/2026).
 */
function saasCoffreFortDossierRacine_() {
  const dossiers = DriveApp.getFoldersByName(SAAS_COFFREFORT_DOSSIER_NOM);
  return dossiers.hasNext() ? dossiers.next() : null;
}

/**
 * Sous-dossier Drive du client (nommé ID_CLIENT) s'il existe déjà. Ne le
 * crée jamais : tant que la brique 1.3 (dépôt réel des pièces) n'est pas
 * cadrée et validée, ce sous-dossier n'existe pour aucun client.
 */
function saasCoffreFortDossierClient_(idClient) {
  const racine = saasCoffreFortDossierRacine_();
  if (!racine || !idClient) return null;
  const sousDossiers = racine.getFoldersByName(idClient);
  return sousDossiers.hasNext() ? sousDossiers.next() : null;
}

/**
 * Lecture seule : pièces déposées pour idClient + pièces requises absentes
 * (statut "MANQUANTE" calculé ici, jamais écrit dans PIECES_CLIENT).
 * Retourne un tableau de { typePiece, dateExpiration, lienDrive, statut,
 * dateMaj, enregistre }.
 */
function saasCoffreFortListerPieces(idClient) {
  if (!idClient) return [];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName(SAAS_SHEET_PIECES_CLIENT);
  if (!feuille) return [];

  const h = saasLireHeader(feuille);
  const idx = {};
  h.forEach(function (col, i) { idx[col] = i; });

  const data = feuille.getDataRange().getValues();
  const parType = {};

  for (let i = 1; i < data.length; i++) {
    if ((data[i][idx.ID_CLIENT] || "").toString().trim() !== idClient) continue;
    const typePiece = (data[i][idx.TYPE_PIECE] || "").toString().trim().toUpperCase();
    if (!typePiece) continue;
    parType[typePiece] = {
      typePiece: typePiece,
      dateExpiration: data[i][idx.DATE_EXPIRATION] || null,
      lienDrive: (data[i][idx.LIEN_DRIVE] || "").toString().trim(),
      statut: (data[i][idx.STATUT] || "").toString().trim().toUpperCase(),
      dateMaj: data[i][idx.DATE_MAJ] || null,
      enregistre: true
    };
  }

  SAAS_COFFREFORT_TYPES_REQUIS.forEach(function (typeRequis) {
    if (!parType[typeRequis]) {
      parType[typeRequis] = {
        typePiece: typeRequis,
        dateExpiration: null,
        lienDrive: "",
        statut: "MANQUANTE",
        dateMaj: null,
        enregistre: false
      };
    }
  });

  return SAAS_COFFREFORT_TYPES_REQUIS.map(function (t) { return parType[t]; })
    .concat(Object.keys(parType).filter(function (t) { return SAAS_COFFREFORT_TYPES_REQUIS.indexOf(t) === -1; })
      .map(function (t) { return parType[t]; }));
}

/**
 * Lecture seule : résumé du coffre-fort d'un client (dossier Drive s'il
 * existe déjà, pièces, compteurs par statut).
 */
function saasCoffreFortResumeClient(idClient) {
  const pieces = saasCoffreFortListerPieces(idClient);
  const dossier = saasCoffreFortDossierClient_(idClient);

  const compteurs = { VALIDE: 0, A_RENOUVELER: 0, EXPIRE: 0, MANQUANTE: 0 };
  pieces.forEach(function (p) {
    if (compteurs.hasOwnProperty(p.statut)) compteurs[p.statut]++;
  });

  return {
    idClient: idClient,
    dossierDriveUrl: dossier ? dossier.getUrl() : null,
    pieces: pieces,
    compteurs: compteurs
  };
}

/** À lancer à la main (aucune écriture, donc sans risque en prod) pour vérifier sur un client réel. */
function saasCoffreFortTester(idClient) {
  Logger.log("=== TEST COFFRE-FORT (lecture seule) — idClient=" + idClient + " ===");
  const resume = saasCoffreFortResumeClient(idClient);
  Logger.log(JSON.stringify(resume, null, 2));
  Logger.log("=== FIN DU TEST ===");
  return resume;
}

// ============================================================================
// ÉTAPE 1.4 — ÉCRAN CLIENT « MES PIÈCES » (LECTURE SEULE)
// ============================================================================
// Délégué depuis saasRouterClient (SaaS_10_Client.gs), même principe que
// saasRouterAlerts / saasRouterStats : les routes /client/coffre-fort/* sont
// traitées ici, pour garder tout le code du coffre-fort dans ce fichier.

/** GET /client/coffre-fort : résumé en lecture seule du coffre-fort du client connecté. */
function saasClientCoffreFort(user, e) {
  const resume = saasCoffreFortResumeClient(user.idClient);
  return saasReponse(true, resume, "Coffre-fort récupéré.", 200);
}

/** Routeur délégué pour les routes /client/coffre-fort/*. */
function saasRouterCoffreFort(route, methode, payload, user, e) {
  if (route === "/coffre-fort" && methode === "GET") return saasClientCoffreFort(user, e);
  return saasErreur("Route coffre-fort inconnue : " + route, 404);
}
