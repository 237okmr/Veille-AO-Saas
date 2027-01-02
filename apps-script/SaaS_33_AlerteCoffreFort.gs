// >>> FICHIER : SaaS_33_AlerteCoffreFort.gs <<< (NOUVEAU fichier à créer dans l'éditeur Apps Script)
/**
 * ============================================================================
 * SAAS — ALERTE D'EXPIRATION DES PIÈCES DU COFFRE-FORT (BRIQUE 1 / 5, ÉTAPE 1.3)
 * ============================================================================
 * Dépend de SaaS_32_CoffreFort.gs (lecture des pièces) et de l'onglet
 * ALERTES_COFFRE_FORT (file d'attente dédiée, créée le 04/12/2026, vide).
 * N'écrit JAMAIS dans PIECES_CLIENT, CLIENTS ou ALERTES_A_ENVOYER.
 *
 * Mode simulation : chaque fonction accepte { simulation: true } et, dans ce
 * cas, ne fait NI écriture NI envoi d'e-mail (uniquement de la lecture et du
 * calcul) — c'est le seul mode à utiliser pour un test en production, comme
 * eeTesterEnvoiSecurise() / executerEnvoiAlertes(..., { simulation: true })
 * dans EnvoiEmails.gs.
 *
 * Fonctions :
 *   saasAlerteCoffreFortTesterSimulation()   -> à lancer À LA MAIN EN PROD
 *                                               (aucune écriture, aucun envoi).
 *   saasAlerteCoffreFortExecuter(options)    -> fonction appelée par le
 *                                               déclencheur quotidien (détecte
 *                                               + envoie réellement).
 *   installerDeclencheurAlerteCoffreFort()   -> à lancer UNE SEULE FOIS, après
 *                                               feu vert explicite séparé.
 *   desinstallerDeclencheurAlerteCoffreFort() -> retire ce déclencheur.
 * ============================================================================
 */

const SAAS_SHEET_ALERTES_COFFRE_FORT = "ALERTES_COFFRE_FORT";
const SAAS_ALERTE_COFFRE_FORT_STATUTS_DECLENCHEURS = ["A_RENOUVELER", "EXPIRE"];
const SAAS_ALERTE_COFFRE_FORT_FUSEAU = "Africa/Douala";

/**
 * Détecte les pièces en A_RENOUVELER/EXPIRE pour les clients actifs et
 * ajoute une ligne dans ALERTES_COFFRE_FORT pour chaque (client, pièce,
 * statut) encore jamais enregistré — une seule alerte par changement de
 * statut. N'écrit rien si options.simulation est vrai.
 */
function saasAlerteCoffreFortDetecter_(options) {
  options = options || {};
  const simulation = !!options.simulation;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuilleClients = ss.getSheetByName("CLIENTS");
  const feuilleAlertes = ss.getSheetByName(SAAS_SHEET_ALERTES_COFFRE_FORT);
  if (!feuilleClients || !feuilleAlertes) return { ok: false, erreur: "Feuille CLIENTS ou ALERTES_COFFRE_FORT introuvable." };

  const hClients = saasLireHeader(feuilleClients);
  const idxClients = {};
  hClients.forEach(function (c, i) { idxClients[c] = i; });
  const dataClients = feuilleClients.getDataRange().getValues();

  const hAlertes = saasLireHeader(feuilleAlertes);
  const idxAlertes = {};
  hAlertes.forEach(function (c, i) { idxAlertes[c] = i; });
  const dataAlertes = feuilleAlertes.getDataRange().getValues();

  const dejaAlerte = {};
  for (let i = 1; i < dataAlertes.length; i++) {
    const cle = [dataAlertes[i][idxAlertes.ID_CLIENT], dataAlertes[i][idxAlertes.TYPE_PIECE], dataAlertes[i][idxAlertes.STATUT_PIECE]].join("|");
    dejaAlerte[cle] = true;
  }

  const candidats = [];
  for (let i = 1; i < dataClients.length; i++) {
    if ((dataClients[i][idxClients.ACTIF] || "").toString().trim().toUpperCase() !== "OUI") continue;
    const idClient = (dataClients[i][idxClients.ID_CLIENT] || "").toString().trim();
    if (!idClient) continue;
    const email = (dataClients[i][idxClients.EMAIL_DESTINATAIRE] || "").toString().trim();
    if (!email) continue;
    const nom = (dataClients[i][idxClients.NOM_ENTREPRISE] || "").toString().trim();

    saasCoffreFortListerPieces(idClient).forEach(function (p) {
      if (SAAS_ALERTE_COFFRE_FORT_STATUTS_DECLENCHEURS.indexOf(p.statut) === -1) return;
      const cle = [idClient, p.typePiece, p.statut].join("|");
      if (dejaAlerte[cle]) return;
      candidats.push({ idClient: idClient, nom: nom, email: email, typePiece: p.typePiece, statut: p.statut });
    });
  }

  if (!simulation) {
    candidats.forEach(function (c) {
      feuilleAlertes.appendRow([c.idClient, c.nom, c.email, c.typePiece, c.statut, new Date(), "EN_ATTENTE", ""]);
    });
  }

  return { ok: true, simulation: simulation, detectes: candidats.length, candidats: candidats };
}

/** E-mail « pièce à renouveler » (cadre commun de EnvoiEmails.gs). Fonction pure : aucun envoi, aucune écriture. */
function saasAlerteCoffreFortEmail_(nom, typePiece, statut) {
  const libelles = {
    ANR: "attestation de non-redevance (ANR)",
    CNPS: "attestation CNPS",
    REGISTRE_COMMERCE: "registre de commerce",
    DOMICILIATION_BANCAIRE: "attestation de domiciliation bancaire"
  };
  const piece = libelles[typePiece] || "pièce administrative (" + typePiece + ")";
  const majuscule = piece.charAt(0).toUpperCase() + piece.slice(1);
  const expire = statut === "EXPIRE";
  return eeComposerEmail({
    sujet: majuscule + (expire ? " : date de validité dépassée" : " : à renouveler sous 30 jours"),
    apercu: "Une pièce expirée peut retarder votre prochain dossier.",
    titre: "Votre " + piece + (expire ? " a expiré" : " expire bientôt"),
    blocs: [
      "Bonjour,",
      "Pour " + nom + ", la pièce « " + majuscule + " » " + (expire ? "a expiré." : "arrive à expiration dans moins de 30 jours."),
      "Renouvelez-la dès maintenant, puis envoyez-nous la nouvelle version en réponse à cet e-mail, pour ne pas retarder vos prochains dossiers d'appel d'offres.",
      { bouton: "Ouvrir mon espace", url: saasLienUrlBase() + "/client" },
      { petit: "Vos pièces et leurs dates sont dans la rubrique « Mes pièces »." }
    ],
    raison: "Vous recevez cet e-mail parce que nous suivons la validité de vos pièces administratives."
  });
}

/**
 * Envoie les alertes EN_ATTENTE de ALERTES_COFFRE_FORT et les marque ENVOYE.
 * N'envoie rien et n'écrit rien si options.simulation est vrai.
 */
function saasAlerteCoffreFortEnvoyer_(options) {
  options = options || {};
  const simulation = !!options.simulation;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName(SAAS_SHEET_ALERTES_COFFRE_FORT);
  if (!feuille) return { ok: false, erreur: "Feuille ALERTES_COFFRE_FORT introuvable." };

  const h = saasLireHeader(feuille);
  const idx = {};
  h.forEach(function (c, i) { idx[c] = i; });
  const data = feuille.getDataRange().getValues();

  let envoyes = 0;
  const simules = [];

  for (let i = 1; i < data.length; i++) {
    if ((data[i][idx.STATUT_ENVOI] || "").toString().trim().toUpperCase() !== "EN_ATTENTE") continue;

    const nom = data[i][idx.NOM_ENTREPRISE];
    const email = data[i][idx.EMAIL_DESTINATAIRE];
    const typePiece = data[i][idx.TYPE_PIECE];
    const statut = data[i][idx.STATUT_PIECE];
    const mail = saasAlerteCoffreFortEmail_(nom, typePiece, statut);

    if (simulation) {
      simules.push({ email: email, sujet: mail.sujet });
      continue;
    }

    MailApp.sendEmail(email, mail.sujet, mail.texte, saasPiloteOptionsMail_(mail));
    feuille.getRange(i + 1, idx.STATUT_ENVOI + 1).setValue("ENVOYE");
    feuille.getRange(i + 1, idx.DATE_ENVOI + 1).setValue(new Date());
    envoyes++;
  }

  return { ok: true, simulation: simulation, envoyes: envoyes, simules: simules };
}

/** Fonction appelée par le déclencheur quotidien : détecte puis envoie réellement. */
function saasAlerteCoffreFortExecuter(options) {
  const detection = saasAlerteCoffreFortDetecter_(options);
  const envoi = saasAlerteCoffreFortEnvoyer_(options);
  Logger.log("[ALERTE COFFRE-FORT] détectées=" + detection.detectes + " | envoyées=" + envoi.envoyes);
  return { detection: detection, envoi: envoi };
}

/** À LANCER À LA MAIN EN PRODUCTION pour vérifier : aucune écriture, aucun envoi réel. */
function saasAlerteCoffreFortTesterSimulation() {
  Logger.log("=== TEST ALERTE COFFRE-FORT (SIMULATION — aucune écriture, aucun envoi) ===");
  const r = saasAlerteCoffreFortExecuter({ simulation: true });
  Logger.log(JSON.stringify(r, null, 2));
  Logger.log("=== FIN DU TEST ===");
  return r;
}

/** Installe le déclencheur quotidien (5h00, Africa/Douala). À lancer une seule fois, après feu vert. */
function installerDeclencheurAlerteCoffreFort() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "saasAlerteCoffreFortExecuter") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("saasAlerteCoffreFortExecuter")
    .timeBased().everyDays(1).atHour(5).inTimezone(SAAS_ALERTE_COFFRE_FORT_FUSEAU).create();
  Logger.log("[ALERTE COFFRE-FORT] Déclencheur installé : tous les jours à 5h00 (Africa/Douala).");
}

/** Retire le déclencheur d'alerte coffre-fort (retour en arrière). */
function desinstallerDeclencheurAlerteCoffreFort() {
  let supprimes = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "saasAlerteCoffreFortExecuter") { ScriptApp.deleteTrigger(t); supprimes++; }
  });
  Logger.log("[ALERTE COFFRE-FORT] Déclencheurs supprimés : " + supprimes);
}
