// >>> FICHIER : SaaS_34_ParseurRPAO.gs <<< (à coller dans l'onglet du même nom)
/**
 * ============================================================================
 * SAAS — PARSEUR RPAO/TDR (BRIQUE 2 / 5, ÉTAPE 2.2 — V2, 04/12/2026)
 * ============================================================================
 * Lecture seule. Récupère le PDF du dossier d'appel d'offres (colonne
 * Lien_DAO de TOUS_AO) et l'envoie DIRECTEMENT à Gemini (format inlineData,
 * PDF en base64) : abandon de l'OCR Drive, bloqué par un quota "User rate
 * limit exceeded for OCR" dès le premier essai (04/12/2026).
 *
 * NE MODIFIE PAS IA_Gemini.gs : ce fichier construit son propre payload
 * (texte + PDF en inlineData) et appelle directement les fonctions bas
 * niveau déjà publiques d'IA_Gemini.gs (iagLireClesGemini, iagTenterGemini,
 * iagIncrementerQuota, iagLireQuotaJour, iagLirePlafondJour,
 * iagPlafondAtteint, iagSignalerPlafondAtteint) — mêmes clés, même
 * compteur de quota journalier, même plafond dur que le reste du pipeline.
 *
 * CONTOURNEMENT ARMP (découvert le 04/12/2026, inchangé) : le portail
 * pridesoft.armp.cm renvoie une erreur serveur ("value too long for type
 * character varying(32)") sur sa page Lien_DAO, mais cette page contient
 * quand même, dans son HTML, un <iframe> pointant vers le vrai fichier PDF
 * (sous /_lib/file/doc/...). Si la première requête ne renvoie pas un PDF,
 * on cherche cet iframe et on récupère le PDF à cette seconde adresse
 * avant d'abandonner.
 *
 * TESTÉ ET VALIDÉ le 04/12/2026 sur un Lien_DAO réel (ARMP_64837) : PDF
 * récupéré (1 429 508 octets) et lu correctement par Gemini (titre +
 * autorité contractante identifiés).
 *
 * N'ÉCRIT RIEN : ni dans CRITERES_EXTRAITS, ni ailleurs. L'écriture (appel
 * Gemini d'extraction + enregistrement du résultat) est l'étape 2.3, pas
 * encore codée. saasParseurRpaoTester ci-dessous fait un appel Gemini RÉEL
 * (test de lecture du PDF), mais ne modifie aucune feuille.
 *
 * ----------------------------------------------------------------------------
 * ÉTAPE 2.3 (cadrée et codée le 04/12/2026) : extraction des critères
 * éliminatoires + écriture dans CRITERES_EXTRAITS.
 * ----------------------------------------------------------------------------
 * N'extrait que pour un (ID_CLIENT, ID_AO) déjà jugé pertinent par le
 * pipeline de matching existant : une ligne doit exister dans
 * ALERTES_A_ENVOYER pour ce couple (pas de nouveau calcul de pertinence).
 * Saute l'extraction (aucun appel Gemini) si une ligne STATUT=EXTRAIT existe
 * déjà pour ce couple dans CRITERES_EXTRAITS. Plafond : 3 extractions par
 * client et par jour (Africa/Douala), tous statuts confondus.
 *
 * MODE SIMULATION (même convention que SaaS_33_AlerteCoffreFort.gs) :
 * saasParseurRpaoExtraireEtEnregistrer(idClient, idAO, { simulation: true })
 * exécute tout (vérifications, téléchargement PDF, appel Gemini réel) mais
 * N'ÉCRIT RIEN dans CRITERES_EXTRAITS. C'est le seul mode à utiliser pour un
 * test en production tant que Gilles n'a pas donné un feu vert séparé pour
 * un vrai test d'écriture.
 *
 * TESTÉ EN SIMULATION le 04/12/2026 sur CLI_001 / ARMP_64847 (couple réel
 * présent dans ALERTES_A_ENVOYER) : PDF récupéré, critères éliminatoires
 * extraits correctement par Gemini, AUCUNE écriture (simulation: true).
 * PREMIER VRAI TEST D'ÉCRITURE (feu vert explicite de Gilles) le 04/12/2026
 * sur le même couple : 1 ligne réelle écrite dans CRITERES_EXTRAITS
 * (STATUT=EXTRAIT), vérifiée dans le classeur.
 *
 * ----------------------------------------------------------------------------
 * ÉTAPE 2.4 (cadrée et codée le 04/12/2026) : croisement des critères
 * extraits avec le coffre-fort du client, LECTURE SEULE.
 * ----------------------------------------------------------------------------
 * saasParseurRpaoCroiserCoffreFort(idClient, idAO) relit le texte déjà extrait
 * (CRITERES_EXTRAITS, STATUT=EXTRAIT) et le confronte, par simple recherche de
 * mots-clés (SAAS_PARSEUR_RPAO_MOTS_CLES_PIECES), à chaque pièce requise du
 * coffre-fort (saasCoffreFortListerPieces, SaaS_32_CoffreFort.gs non modifié).
 * Calcul à la volée : aucune écriture, aucun nouvel onglet, pas de mode
 * simulation nécessaire (rien à protéger). Testé le 04/12/2026 sur
 * CLI_001 / ARMP_64847 : aucun mot-clé trouvé pour ce dossier (résultat
 * cohérent, le texte extrait ne mentionnait aucune des 4 pièces).
 *
 * Fonctions :
 *   saasParseurRpaoTelechargerBlobPdf_(lienDao) -> { ok, blob, erreur }
 *   saasParseurRpaoAppellerGeminiAvecPdf_(blob, prompt) -> { ok, texte, erreur }
 *   saasParseurRpaoTester(lienDao) -> à lancer À LA MAIN pour vérifier sur
 *                                      un Lien_DAO réel (lecture seule,
 *                                      1 appel Gemini réel décompté du
 *                                      quota/plafond journalier habituel).
 *   saasParseurRpaoExtraireEtEnregistrer(idClient, idAO, options) -> étape
 *                                      2.3, écrit dans CRITERES_EXTRAITS
 *                                      sauf si options.simulation est vrai.
 *   saasParseurRpaoTesterExtraction(idClient, idAO) -> à lancer À LA MAIN
 *                                      EN PRODUCTION (mode simulation forcé,
 *                                      aucune écriture).
 *   saasParseurRpaoCroiserCoffreFort(idClient, idAO) -> étape 2.4, lecture
 *                                      seule, retourne les pièces du
 *                                      coffre-fort potentiellement à risque
 *                                      pour cet AO.
 *   saasParseurRpaoTesterCroisement(idClient, idAO) -> à lancer À LA MAIN
 *                                      (lecture seule, sans risque).
 * ============================================================================
 */

const SAAS_PARSEUR_RPAO_PROMPT_TEST =
  "Confirme que tu peux lire ce document PDF : donne en une phrase son " +
  "titre probable et le nom de l'autorité contractante si tu les vois. " +
  "Si le document est illisible ou vide, dis-le clairement.";

/**
 * Télécharge lienDao ; si la réponse n'est pas un PDF, cherche un <iframe>
 * pointant vers le vrai PDF dans le HTML renvoyé (contournement du bug
 * serveur ARMP) et retélécharge à cette adresse. Retourne le blob PDF ou
 * une erreur explicite.
 */
function saasParseurRpaoTelechargerBlobPdf_(lienDao) {
  let reponse;
  try {
    reponse = UrlFetchApp.fetch(lienDao, { muteHttpExceptions: true, followRedirects: true });
  } catch (e) {
    return { ok: false, erreur: "Échec de récupération du lien : " + e.message };
  }

  const code = reponse.getResponseCode();
  if (code !== 200) {
    return { ok: false, erreur: "HTTP " + code + " sur Lien_DAO." };
  }

  let blob = reponse.getBlob();
  let typeContenu = (blob.getContentType() || "").toLowerCase();
  if (typeContenu.indexOf("pdf") !== -1) {
    return { ok: true, blob: blob };
  }

  const html = reponse.getContentText();
  const correspondance = html.match(/<iframe[^>]+src=["']([^"']+\.pdf)["']/i);
  if (!correspondance) {
    return { ok: false, erreur: "Le contenu récupéré n'est pas un PDF (type reçu : " + typeContenu + "), et aucun iframe PDF de secours n'a été trouvé." };
  }

  const urlSecours = encodeURI(correspondance[1].replace(/&amp;/g, "&"));
  let reponseSecours;
  try {
    reponseSecours = UrlFetchApp.fetch(urlSecours, { muteHttpExceptions: true, followRedirects: true });
  } catch (e) {
    return { ok: false, erreur: "Échec de récupération du PDF de secours : " + e.message };
  }

  if (reponseSecours.getResponseCode() !== 200) {
    return { ok: false, erreur: "HTTP " + reponseSecours.getResponseCode() + " sur le PDF de secours (" + urlSecours + ")." };
  }

  blob = reponseSecours.getBlob();
  typeContenu = (blob.getContentType() || "").toLowerCase();
  if (typeContenu.indexOf("pdf") === -1) {
    return { ok: false, erreur: "Le PDF de secours n'est pas non plus un PDF (type reçu : " + typeContenu + ")." };
  }

  return { ok: true, blob: blob };
}

/**
 * Envoie blob (PDF) + prompt directement à Gemini (inlineData, base64).
 * Réutilise les fonctions bas niveau d'IA_Gemini.gs (clés, compteur de
 * quota, plafond journalier) SANS modifier ce fichier. Un seul appel
 * Gemini par invocation (pas de boucle de "scoring par lot" ici).
 */
function saasParseurRpaoAppellerGeminiAvecPdf_(blob, prompt) {
  const appelsDuJour = iagLireQuotaJour().count;
  const plafondJour = iagLirePlafondJour();
  if (iagPlafondAtteint(appelsDuJour, plafondJour)) {
    iagSignalerPlafondAtteint(appelsDuJour, plafondJour, null);
    return { ok: false, erreur: "Plafond journalier d'appels IA atteint (" + appelsDuJour + "/" + plafondJour + ")." };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const params = ss.getSheetByName(SHEET_PARAMS);
  if (!params) return { ok: false, erreur: "Feuille PARAMETRES introuvable." };

  const clesGemini = iagLireClesGemini(params);
  if (clesGemini.length === 0) return { ok: false, erreur: "Aucune clé Gemini disponible." };

  const base64 = Utilities.base64Encode(blob.getBytes());
  const mimeType = blob.getContentType() || "application/pdf";

  const payload = {
    contents: [{
      parts: [
        { text: prompt },
        { inlineData: { mimeType: mimeType, data: base64 } }
      ]
    }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 2048 }
  };

  let derniereErreur = "";
  for (let m = 0; m < IAG_MODELES_TEXTE.length; m++) {
    const modele = IAG_MODELES_TEXTE[m];
    for (let k = 0; k < clesGemini.length; k++) {
      const cle = clesGemini[k];
      const r = iagTenterGemini(cle, modele, payload, IAG_URL_BASE);
      iagIncrementerQuota("gemini", r.succes && !!r.texte);

      if (r.succes && r.texte) {
        return { ok: true, texte: r.texte, modele: modele };
      }
      derniereErreur = "modèle " + modele + " : " + (r.erreur || ("code " + r.code));
      if (r.code === 429 || r.code >= 500 || r.code === 0) {
        Utilities.sleep(500);
        continue;
      }
    }
  }

  return { ok: false, erreur: "Aucun appel Gemini n'a abouti (" + derniereErreur + ")." };
}

/**
 * À lancer à la main (lecture seule côté feuilles, mais 1 appel Gemini
 * réel décompté du quota/plafond journalier habituel) pour vérifier sur
 * un Lien_DAO réel que le PDF récupéré est bien lisible par Gemini.
 */
function saasParseurRpaoTester(lienDao) {
  Logger.log("=== TEST PARSEUR RPAO — PDF direct → Gemini (lecture seule, 1 appel IA réel) ===");
  Logger.log("Lien_DAO : " + lienDao);

  const telechargement = saasParseurRpaoTelechargerBlobPdf_(lienDao);
  if (!telechargement.ok) {
    Logger.log("ÉCHEC téléchargement : " + telechargement.erreur);
    Logger.log("=== FIN DU TEST ===");
    return telechargement;
  }
  Logger.log("PDF récupéré : " + telechargement.blob.getBytes().length + " octets.");

  const resultat = saasParseurRpaoAppellerGeminiAvecPdf_(telechargement.blob, SAAS_PARSEUR_RPAO_PROMPT_TEST);
  if (resultat.ok) {
    Logger.log("OK (" + resultat.modele + ") — réponse Gemini :");
    Logger.log(resultat.texte);
  } else {
    Logger.log("ÉCHEC Gemini : " + resultat.erreur);
  }
  Logger.log("=== FIN DU TEST ===");
  return resultat;
}

// ============================================================================
// ÉTAPE 2.3 — EXTRACTION DES CRITÈRES ÉLIMINATOIRES + ÉCRITURE
// ============================================================================

const SAAS_SHEET_CRITERES_EXTRAITS = "CRITERES_EXTRAITS";
const SAAS_SHEET_ALERTES_A_ENVOYER = "ALERTES_A_ENVOYER";
const SAAS_PARSEUR_RPAO_PLAFOND_CLIENT_JOUR = 3;
const SAAS_PARSEUR_RPAO_FUSEAU = "Africa/Douala";

const SAAS_PARSEUR_RPAO_PROMPT_EXTRACTION =
  "Tu es un expert en analyse de dossiers d'appel d'offres (marchés publics " +
  "camerounais). Analyse ce PDF (dossier d'appel d'offres / termes de " +
  "référence) et extrais UNIQUEMENT les critères ÉLIMINATOIRES de " +
  "recevabilité et de qualification (ceux qui, s'ils ne sont pas respectés, " +
  "entraînent le rejet pur et simple de l'offre) : agréments/qualifications " +
  "techniques requis, chiffre d'affaires minimum exigé, capacité financière " +
  "minimale, références de marchés similaires exigées, pièces " +
  "administratives obligatoires (attestations fiscales, CNPS, registre de " +
  "commerce, etc.), garanties de soumission exigées, et toute autre " +
  "condition de recevabilité stricte. Ignore les critères de notation ou de " +
  "pondération qui ne sont pas éliminatoires.\n\n" +
  "Réponds en français, sous forme de liste à puces claire et concise (une " +
  "ligne par critère, commençant par « - »), sans préambule ni conclusion. " +
  "Si le document ne mentionne aucun critère éliminatoire identifiable, " +
  "réponds EXACTEMENT : \"Aucun critère éliminatoire explicite identifié " +
  "dans ce document.\"";

/** Lecture seule : vrai si une ligne existe dans ALERTES_A_ENVOYER pour (idAO, idClient). */
function saasParseurRpaoEstPertinentPourClient_(idAO, idClient) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName(SAAS_SHEET_ALERTES_A_ENVOYER);
  if (!feuille) return false;

  const h = saasLireHeader(feuille);
  const idx = {};
  h.forEach(function (c, i) { idx[c] = i; });
  if (idx.ID_AO === undefined || idx.ID_CLIENT === undefined) return false;

  const data = feuille.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][idx.ID_AO]).trim() === idAO && String(data[i][idx.ID_CLIENT]).trim() === idClient) {
      return true;
    }
  }
  return false;
}

/** Lecture seule : Lien_DAO de l'AO dans TOUS_AO, ou "" si introuvable. */
function saasParseurRpaoLienDaoDepuisTousAo_(idAO) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName(SHEET_AO);
  if (!feuille) return "";

  const h = saasLireHeader(feuille);
  const idx = {};
  h.forEach(function (c, i) { idx[c] = i; });
  if (idx.ID_AO === undefined || idx.LIEN_DAO === undefined) return "";

  const data = feuille.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][idx.ID_AO]).trim() === idAO) {
      return String(data[i][idx.LIEN_DAO] || "").trim();
    }
  }
  return "";
}

/**
 * Lecture seule : { dejaExtrait, statutExistant, nombreAujourdhui } pour
 * (idClient, idAO) dans CRITERES_EXTRAITS. "Aujourd'hui" = Africa/Douala.
 */
function saasParseurRpaoEtatCriteresExtraits_(feuille, idClient, idAO) {
  const h = saasLireHeader(feuille);
  const idx = {};
  h.forEach(function (c, i) { idx[c] = i; });

  const data = feuille.getDataRange().getValues();
  const aujourdhui = Utilities.formatDate(new Date(), SAAS_PARSEUR_RPAO_FUSEAU, "yyyy-MM-dd");

  let dejaExtrait = false;
  let nombreAujourdhui = 0;

  for (let i = 1; i < data.length; i++) {
    const ligneClient = String(data[i][idx.ID_CLIENT]).trim();
    if (ligneClient !== idClient) continue;

    const ligneAO = String(data[i][idx.REFERENCE_AO]).trim();
    const statut = String(data[i][idx.STATUT] || "").trim().toUpperCase();
    if (ligneAO === idAO && statut === "EXTRAIT") dejaExtrait = true;

    const dateLigne = data[i][idx.DATE_EXTRACTION];
    if (dateLigne) {
      const dateStr = Utilities.formatDate(new Date(dateLigne), SAAS_PARSEUR_RPAO_FUSEAU, "yyyy-MM-dd");
      if (dateStr === aujourdhui) nombreAujourdhui++;
    }
  }

  return { dejaExtrait: dejaExtrait, nombreAujourdhui: nombreAujourdhui, idx: idx };
}

/**
 * Étape 2.3 : extrait les critères éliminatoires du DAO d'un AO déjà jugé
 * pertinent pour idClient (vérifié via ALERTES_A_ENVOYER), et enregistre le
 * résultat dans CRITERES_EXTRAITS — SAUF si options.simulation est vrai,
 * auquel cas tout s'exécute (vérifications, téléchargement PDF, appel
 * Gemini réel) mais RIEN n'est écrit.
 */
function saasParseurRpaoExtraireEtEnregistrer(idClient, idAO, options) {
  options = options || {};
  const simulation = !!options.simulation;

  if (!idClient || !idAO) return { ok: false, erreur: "idClient et idAO requis." };

  if (!saasParseurRpaoEstPertinentPourClient_(idAO, idClient)) {
    return { ok: false, erreur: "Aucune ligne dans ALERTES_A_ENVOYER pour (" + idAO + ", " + idClient + ") : AO non reconnu comme pertinent pour ce client." };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuilleCriteres = ss.getSheetByName(SAAS_SHEET_CRITERES_EXTRAITS);
  if (!feuilleCriteres) return { ok: false, erreur: "Feuille CRITERES_EXTRAITS introuvable." };

  const etat = saasParseurRpaoEtatCriteresExtraits_(feuilleCriteres, idClient, idAO);
  if (etat.dejaExtrait) {
    return { ok: true, saute: true, motif: "Déjà extrait (STATUT=EXTRAIT existant), aucun nouvel appel IA." };
  }
  if (etat.nombreAujourdhui >= SAAS_PARSEUR_RPAO_PLAFOND_CLIENT_JOUR) {
    return { ok: false, erreur: "Plafond quotidien atteint (" + etat.nombreAujourdhui + "/" + SAAS_PARSEUR_RPAO_PLAFOND_CLIENT_JOUR + " analyses) pour ce client aujourd'hui." };
  }

  const lienDao = saasParseurRpaoLienDaoDepuisTousAo_(idAO);
  if (!lienDao) {
    return { ok: false, erreur: "Lien_DAO introuvable dans TOUS_AO pour " + idAO + "." };
  }

  const maintenant = new Date();

  function ecrireLigne_(criteres, statut) {
    if (simulation) return;
    feuilleCriteres.appendRow([idClient, idAO, lienDao, criteres, maintenant, statut]);
  }

  const telechargement = saasParseurRpaoTelechargerBlobPdf_(lienDao);
  if (!telechargement.ok) {
    ecrireLigne_("(Échec de récupération du PDF : " + telechargement.erreur + ")", "ERREUR");
    return { ok: false, erreur: telechargement.erreur, simulation: simulation };
  }

  const resultat = saasParseurRpaoAppellerGeminiAvecPdf_(telechargement.blob, SAAS_PARSEUR_RPAO_PROMPT_EXTRACTION);
  if (!resultat.ok) {
    ecrireLigne_("(Échec de l'extraction IA : " + resultat.erreur + ")", "ERREUR");
    return { ok: false, erreur: resultat.erreur, simulation: simulation };
  }

  ecrireLigne_(resultat.texte, "EXTRAIT");
  return { ok: true, criteres: resultat.texte, modele: resultat.modele, simulation: simulation };
}

/**
 * À LANCER À LA MAIN EN PRODUCTION (mode simulation forcé : aucune écriture,
 * mais PDF réel téléchargé et appel Gemini réel effectué) pour vérifier
 * l'étape 2.3 sur un (idClient, idAO) réel déjà présent dans ALERTES_A_ENVOYER.
 */
function saasParseurRpaoTesterExtraction(idClient, idAO) {
  Logger.log("=== TEST EXTRACTION CRITÈRES (SIMULATION — aucune écriture) ===");
  Logger.log("idClient=" + idClient + " | idAO=" + idAO);
  const resultat = saasParseurRpaoExtraireEtEnregistrer(idClient, idAO, { simulation: true });
  Logger.log(JSON.stringify(resultat, null, 2));
  Logger.log("=== FIN DU TEST ===");
  return resultat;
}

// ============================================================================
// ÉTAPE 2.4 — CROISEMENT AVEC LE COFFRE-FORT (LECTURE SEULE)
// ============================================================================

function saasParseurRpaoLireExtraction_(idClient, idAO) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName(SAAS_SHEET_CRITERES_EXTRAITS);
  if (!feuille) return null;
  const h = saasLireHeader(feuille);
  const idx = {};
  h.forEach(function (c, i) { idx[c] = i; });
  const data = feuille.getDataRange().getValues();
  let trouve = null;
  for (let i = 1; i < data.length; i++) {
    if (data[i][idx.ID_CLIENT] !== idClient) continue;
    if (data[i][idx.REFERENCE_AO] !== idAO) continue;
    if ((data[i][idx.STATUT] || "").toString().trim().toUpperCase() !== "EXTRAIT") continue;
    trouve = { texte: data[i][idx.CRITERES_ELIMINATOIRES] || "", dateExtraction: data[i][idx.DATE_EXTRACTION] || null };
  }
  return trouve;
}

function saasParseurRpaoNormaliser_(texte) {
  return (texte || "").toString().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

const SAAS_PARSEUR_RPAO_MOTS_CLES_PIECES = {
  ANR: ["anr", "non-redevance", "non redevance"],
  CNPS: ["cnps"],
  REGISTRE_COMMERCE: ["registre de commerce", "registre du commerce", "rccm"],
  DOMICILIATION_BANCAIRE: ["domiciliation bancaire"]
};

/**
 * Croise les critères éliminatoires déjà extraits (CRITERES_EXTRAITS) avec les
 * pièces du coffre-fort du client (SaaS_32_CoffreFort.gs) : recherche de mots-clés
 * par type de pièce dans le texte des critères, croisée avec le statut de chaque
 * pièce. Calcul à la volée, lecture seule, aucune écriture, aucun nouvel onglet.
 */
function saasParseurRpaoCroiserCoffreFort(idClient, idAO) {
  if (!idClient || !idAO) return { ok: false, erreur: "idClient et idAO requis." };
  const extraction = saasParseurRpaoLireExtraction_(idClient, idAO);
  if (!extraction) return { ok: false, erreur: "Aucune extraction EXTRAIT trouvée pour (" + idClient + ", " + idAO + "). Lancer d'abord saasParseurRpaoExtraireEtEnregistrer." };

  const texteNorm = saasParseurRpaoNormaliser_(extraction.texte);
  const pieces = saasCoffreFortListerPieces(idClient);

  const resultat = pieces.map(function (p) {
    const motsCles = SAAS_PARSEUR_RPAO_MOTS_CLES_PIECES[p.typePiece] || [];
    const motsTrouves = motsCles.filter(function (mc) { return texteNorm.indexOf(mc) !== -1; });
    return {
      typePiece: p.typePiece,
      statutPiece: p.statut,
      mentionneeDansCriteres: motsTrouves.length > 0,
      motsClesTrouves: motsTrouves,
      aRisque: motsTrouves.length > 0 && p.statut !== "VALIDE"
    };
  });

  return {
    ok: true,
    idClient: idClient,
    idAO: idAO,
    dateExtraction: extraction.dateExtraction,
    pieces: resultat,
    piecesARisque: resultat.filter(function (r) { return r.aRisque; })
  };
}

/** À lancer à la main (aucune écriture, donc sans risque en prod) pour vérifier le croisement. */
function saasParseurRpaoTesterCroisement(idClient, idAO) {
  Logger.log("=== TEST CROISEMENT COFFRE-FORT (lecture seule) ===");
  const r = saasParseurRpaoCroiserCoffreFort(idClient, idAO);
  Logger.log(JSON.stringify(r, null, 2));
  Logger.log("=== FIN DU TEST ===");
  return r;
}
