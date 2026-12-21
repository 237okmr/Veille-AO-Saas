// >>> FICHIER : SaaS_35_Liasse.gs <<< (NOUVEAU fichier à créer dans l'éditeur Apps Script)
/**
 * ============================================================================
 * SAAS — ASSEMBLAGE DE LA LIASSE DE SOUMISSION (BRIQUE 3 / 5, ÉTAPE 3.1)
 * ============================================================================
 * Dépend de SaaS_32_CoffreFort.gs (saasCoffreFortListerPieces,
 * SAAS_COFFREFORT_TYPES_REQUIS), non modifié. N'écrit JAMAIS dans
 * PIECES_CLIENT, CLIENTS, TOUS_AO ni aucun onglet : la seule écriture est la
 * création d'un dossier Drive et de copies de fichiers Drive déjà existants.
 *
 * Contrairement au coffre-fort (qui ne fait que LIRE des dossiers Drive déjà
 * créés à la main), cette brique CRÉE un nouveau dossier à chaque assemblage,
 * sous une racine dédiée « Liasses clients » (séparée du dossier
 * « Coffre-fort clients » pour ne pas mélanger pièces sources et liasses
 * assemblées) :
 *   Liasses clients / {ID_CLIENT} / {ID_AO} /
 *
 * RÈGLE : si une pièce requise du coffre-fort n'est pas VALIDE (MANQUANTE,
 * A_RENOUVELER ou EXPIRE) pour ce client, l'assemblage est BLOQUÉ : aucun
 * dossier n'est créé, la fonction renvoie juste la liste des pièces à
 * régulariser. Pas de mode simulation : tant que rien n'est à VALIDE, la
 * fonction ne peut rien créer (testable sans risque en l'état actuel de la
 * production, où PIECES_CLIENT est encore vide).
 *
 * ÉTAPE 3.2 (cadrée et codée le 21/12/2026) : bouton client « Assembler la
 * liasse », visible dans AlertDetailModal quand decision = GO.
 * saasRouterLiasse expose POST /client/liasse/assembler (payload { idAO }),
 * délégué depuis saasRouterClient (SaaS_10_Client.gs), qui appelle
 * saasLiasseAssembler(user.idClient, idAO). Mêmes règles qu'avant : bloque
 * et liste les pièces manquantes si le coffre-fort est incomplet.
 *
 * Fonctions :
 *   saasLiasseAssembler(idClient, idAO) -> { ok, dossierUrl, piecesCopiees }
 *                                          ou { ok:false, erreur,
 *                                          piecesManquantes } si incomplet.
 *   saasLiasseTester(idClient, idAO)    -> à lancer À LA MAIN pour vérifier
 *                                          sur un client réel.
 *   saasRouterLiasse(route, methode, payload, user, e) -> étape 3.2,
 *                                          POST /client/liasse/assembler.
 * ============================================================================
 */

const SAAS_LIASSE_DOSSIER_RACINE_NOM = "Liasses clients";

/** Dossier racine « Liasses clients », créé s'il n'existe pas encore. */
function saasLiasseDossierRacine_() {
  const dossiers = DriveApp.getFoldersByName(SAAS_LIASSE_DOSSIER_RACINE_NOM);
  if (dossiers.hasNext()) return dossiers.next();
  return DriveApp.createFolder(SAAS_LIASSE_DOSSIER_RACINE_NOM);
}

/** Sous-dossier du client (nommé ID_CLIENT), créé s'il n'existe pas encore. */
function saasLiasseDossierClient_(idClient) {
  const racine = saasLiasseDossierRacine_();
  const sous = racine.getFoldersByName(idClient);
  if (sous.hasNext()) return sous.next();
  return racine.createFolder(idClient);
}

/** Sous-dossier de l'AO (nommé ID_AO) dans le dossier du client, créé s'il n'existe pas encore. */
function saasLiasseDossierAO_(idClient, idAO) {
  const dossierClient = saasLiasseDossierClient_(idClient);
  const sous = dossierClient.getFoldersByName(idAO);
  if (sous.hasNext()) return sous.next();
  return dossierClient.createFolder(idAO);
}

/** Extrait un identifiant de fichier Drive plausible depuis une URL. */
function saasLiasseExtraireIdFichier_(url) {
  const m = String(url || "").match(/[-\w]{25,}/);
  return m ? m[0] : null;
}

/** Copie une pièce du coffre-fort (déjà VALIDE) dans le dossier de la liasse. */
function saasLiasseCopierPiece_(piece, dossierDest, idAO) {
  try {
    const idFichier = saasLiasseExtraireIdFichier_(piece.lienDrive);
    if (!idFichier) return { ok: false, typePiece: piece.typePiece, erreur: "Lien Drive illisible." };
    const fichier = DriveApp.getFileById(idFichier);
    const copie = fichier.makeCopy(piece.typePiece + "_" + idAO, dossierDest);
    return { ok: true, typePiece: piece.typePiece, nomCopie: copie.getName(), lienCopie: copie.getUrl() };
  } catch (e) {
    return { ok: false, typePiece: piece.typePiece, erreur: e.message };
  }
}

/**
 * Assemble la liasse de soumission pour (idClient, idAO) : copie dans un
 * nouveau dossier Drive dédié une copie de chaque pièce requise du
 * coffre-fort, à condition que toutes soient VALIDE. Bloque sinon.
 */
function saasLiasseAssembler(idClient, idAO) {
  if (!idClient || !idAO) return { ok: false, erreur: "idClient et idAO requis." };

  const pieces = saasCoffreFortListerPieces(idClient);
  const requises = pieces.filter(function (p) { return SAAS_COFFREFORT_TYPES_REQUIS.indexOf(p.typePiece) !== -1; });
  const manquantes = requises.filter(function (p) { return p.statut !== "VALIDE"; });

  if (manquantes.length > 0) {
    return {
      ok: false,
      erreur: "Liasse incomplète : " + manquantes.length + " pièce(s) non VALIDE pour ce client.",
      piecesManquantes: manquantes.map(function (p) { return { typePiece: p.typePiece, statut: p.statut }; })
    };
  }

  const dossierAO = saasLiasseDossierAO_(idClient, idAO);
  const copies = requises.map(function (p) { return saasLiasseCopierPiece_(p, dossierAO, idAO); });
  const echecs = copies.filter(function (c) { return !c.ok; });

  return {
    ok: echecs.length === 0,
    idClient: idClient,
    idAO: idAO,
    dossierUrl: dossierAO.getUrl(),
    piecesCopiees: copies,
    erreur: echecs.length > 0 ? "Certaines pièces n'ont pas pu être copiées." : undefined
  };
}

/** À lancer à la main pour vérifier sur un client réel (écrit réellement dans Drive si complet). */
function saasLiasseTester(idClient, idAO) {
  Logger.log("=== TEST ASSEMBLAGE LIASSE (écriture Drive réelle si pièces complètes) ===");
  const r = saasLiasseAssembler(idClient, idAO);
  Logger.log(JSON.stringify(r, null, 2));
  Logger.log("=== FIN DU TEST ===");
  return r;
}

// ============================================================================
// ÉTAPE 3.2 — BOUTON CLIENT « ASSEMBLER LA LIASSE »
// ============================================================================
// Délégué depuis saasRouterClient (SaaS_10_Client.gs), même principe que
// saasRouterCoffreFort : les routes /client/liasse/* sont traitées ici.

/**
 * POST /client/liasse/assembler : assemble la liasse pour l'AO demandé.
 * Renvoie toujours succes:true (l'appel a bien été traité) ; c'est
 * donnees.ok qui indique le résultat métier (liasse assemblée ou
 * incomplète), pour que le frontend puisse lire piecesManquantes même
 * en cas d'échec métier.
 */
function saasClientAssemblerLiasse(payload, user, e) {
  const idAO = payload && payload.idAO;
  if (!idAO) return saasErreur("idAO requis.", 400);
  const resultat = saasLiasseAssembler(user.idClient, idAO);
  return saasReponse(true, resultat, resultat.ok ? "Liasse assemblée." : (resultat.erreur || "Assemblage incomplet."), 200);
}

/** Routeur délégué pour les routes /client/liasse/*. */
function saasRouterLiasse(route, methode, payload, user, e) {
  if (route === "/liasse/assembler" && methode === "POST") return saasClientAssemblerLiasse(payload, user, e);
  return saasErreur("Route liasse inconnue : " + route, 404);
}
