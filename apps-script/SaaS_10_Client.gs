/**
 * ============================================================================
 * SAAS — ENDPOINTS CLIENT : PROFIL & COMPTE (V1.2 — LOTS S1b / S2 / S3)
 * ============================================================================
 * V1.2 (LOTS S2 / S3) :
 *   • Changement de mot de passe : toutes les AUTRES sessions du compte sont fermées (la session
 *     en cours reste ouverte). Un mot de passe volé n'ouvre plus de session après le changement.
 *   • Régénération du profil IA : 3 par jour et par client (HTTP 429 au-delà). Chaque régénération
 *     consomme plusieurs appels IA ; le compteur repart à zéro chaque jour (Africa/Douala).
 *   • Test sans écriture : saasTesterSessionsEtRegeneration().
 *
 * V1.1 (LOT S1b) : tout texte saisi par le client (profil, prompt métier, site, nom, téléphone,
 * préférences) passe par secNeutraliserFormule / secNeutraliserLigne (SecuriteDonnees.gs, dont
 * ce script dépend) avant d'être écrit : un texte qui commence par = + - @ n'est jamais exécuté
 * comme une formule. Un numéro « +237… » reste un texte.
 *
 * Routes :
 *   GET  /client/profile
 *   POST /client/profile/update
 *   POST /client/profile/prompt
 *   POST /client/profile/regenerate
 *   POST /client/profile/site
 *   POST /client/profile/proposer-description
 *   POST /client/profile/update-ia-criteres
 *   GET  /client/preferences
 *   POST /client/preferences
 *   POST /client/account/update
 *   POST /client/account/password
 *
 * À LANCER UNE FOIS : saasMigrerPhase2()
 * ============================================================================
 */

const SAAS_STATE_ALERTES = "ALERTES_USER_STATE";
const SAAS_SHEET_PROFILS_ENRICHIS = "PROFILS_ENRICHIS";

// ---------------------------------------------------------------------------
// MIGRATION PHASE 2
// ---------------------------------------------------------------------------

/**
 * 📄 SaaS_10_Client.gs — saasMigrerPhase2()
 * Crée la feuille ALERTES_USER_STATE si absente. Idempotent.
 */
function saasMigrerPhase2() {
  Logger.log("=================================================");
  Logger.log("=== MIGRATION PHASE 2 — SAAS ===");
  Logger.log("Fichier : " + SpreadsheetApp.getActiveSpreadsheet().getName());
  Logger.log("=================================================");

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let feuille = ss.getSheetByName(SAAS_STATE_ALERTES);
  const actions = [];

  if (feuille) {
    Logger.log("· " + SAAS_STATE_ALERTES + " : déjà présente");
  } else {
    feuille = ss.insertSheet(SAAS_STATE_ALERTES);
    const entetes = [
      "ID_Match", "ID_Client", "ID_AO",
      "Lu", "Etat", "Note_Client",
      "Date_Lu", "Date_Action"
    ];
    feuille.getRange(1, 1, 1, entetes.length).setValues([entetes])
      .setFontWeight("bold").setBackground("#0f172a").setFontColor("#ffffff");
    feuille.setFrozenRows(1);
    feuille.setColumnWidth(1, 200);
    feuille.setColumnWidth(2, 120);
    feuille.setColumnWidth(3, 140);
    feuille.setColumnWidth(4, 70);
    feuille.setColumnWidth(5, 130);
    feuille.setColumnWidth(6, 260);
    feuille.setColumnWidth(7, 150);
    feuille.setColumnWidth(8, 150);
    Logger.log("✅ " + SAAS_STATE_ALERTES + " : créée");
    actions.push(SAAS_STATE_ALERTES);
  }

  Logger.log("");
  Logger.log("=================================================");
  if (actions.length === 0) {
    Logger.log("✅ Aucune action nécessaire.");
  } else {
    Logger.log("✅ " + actions.length + " feuille(s) créée(s).");
  }
  Logger.log("=================================================");
}

// ---------------------------------------------------------------------------
// LECTEURS / ÉCRIVAINS — CLIENTS
// ---------------------------------------------------------------------------

/**
 * 📄 SaaS_10_Client.gs — saasLireHeader(feuille)
 * Retourne les entêtes en majuscules trimmées.
 */
function saasLireHeader(feuille) {
  if (!feuille) return [];
  const derniere = Math.max(feuille.getLastColumn(), 1);
  return feuille.getRange(1, 1, 1, derniere).getValues()[0]
    .map(function (v) { return String(v || "").trim().toUpperCase(); });
}

/**
 * 📄 SaaS_10_Client.gs — saasLireClientComplet(idClient)
 * Retourne un objet structuré du client ou null.
 */
function saasLireClientComplet(idClient) {
  if (!idClient) return null;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName("CLIENTS");
  if (!feuille) return null;

  const h = saasLireHeader(feuille);
  const idx = {};
  h.forEach(function (col, i) { idx[col] = i; });

  const data = feuille.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if ((data[i][idx.ID_CLIENT] || "").toString().trim() === idClient) {
      return {
        ligne: i + 1,
        idClient: idClient,
        nom:               (data[i][idx.NOM_ENTREPRISE] || "").toString().trim(),
        emailDestinataire: (data[i][idx.EMAIL_DESTINATAIRE] || "").toString().trim(),
        actif:             (data[i][idx.ACTIF] || "").toString().trim().toUpperCase(),
        regions:           saasSplitCSV(data[i][idx.REGIONS_CIBLES]),
        procedures:        saasSplitCSV(data[i][idx.TYPES_PROCEDURES_VISEES]),
        montantMinimum:    (idx.MONTANT_MINIMUM !== undefined && data[i][idx.MONTANT_MINIMUM] !== "") ? Number(data[i][idx.MONTANT_MINIMUM]) || 0 : 0,
        seuilScore:        (idx.SEUIL_SCORE_MIN_CLIENT !== undefined && data[i][idx.SEUIL_SCORE_MIN_CLIENT] !== "") ? Number(data[i][idx.SEUIL_SCORE_MIN_CLIENT]) || 0 : 0,
        promptMetier:      (idx.PROMPT_METIER_IA !== undefined ? (data[i][idx.PROMPT_METIER_IA] || "").toString().trim() : ""),
        siteWeb:           (idx.SITE_WEB !== undefined ? (data[i][idx.SITE_WEB] || "").toString().trim() : ""),
        motsClesInclusion: (idx.MOTS_CLES_INCLUSION !== undefined ? (data[i][idx.MOTS_CLES_INCLUSION] || "").toString().trim() : ""),
        motsClesExclusion: (idx.MOTS_CLES_EXCLUSION !== undefined ? (data[i][idx.MOTS_CLES_EXCLUSION] || "").toString().trim() : ""),
        moPrioritaires:    (idx.MO_PRIORITAIRES !== undefined ? (data[i][idx.MO_PRIORITAIRES] || "").toString().trim() : ""),
        casUsageReference: (idx.CAS_USAGE_REFERENCE !== undefined ? (data[i][idx.CAS_USAGE_REFERENCE] || "").toString().trim() : "")
      };
    }
  }
  return null;
}

/**
 * 📄 SaaS_10_Client.gs — saasLireProfilEnrichi(idClient)
 * Retourne le profil IA enrichi ou null.
 */
function saasLireProfilEnrichi(idClient) {
  if (!idClient) return null;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName(SAAS_SHEET_PROFILS_ENRICHIS);
  if (!feuille) return null;

  const data = feuille.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if ((data[i][0] || "").toString().trim() === idClient) {
      return {
        inclusions:    (data[i][1] || "").toString(),
        exclusions:    (data[i][2] || "").toString(),
        moPrioritaires:(data[i][3] || "").toString(),
        dateGeneration:(data[i][4] || "").toString(),
        commentaire:   (data[i][6] || "").toString(),
        profilCompact: (data[i][7] || "").toString(),
        versionCompact:(data[i][8] || "").toString(),
        categoriesInclusion: (data[i][9] || "").toString()
      };
    }
  }
  return null;
}

function saasSplitCSV(valeur) {
  if (!valeur) return [];
  return valeur.toString().split(/[,;]/).map(function (s) { return s.trim(); }).filter(function (s) { return s; });
}

/**
 * 📄 SaaS_10_Client.gs — saasMajChampClient(idClient, nomColonne, valeur)
 * Met à jour une seule cellule du client. Utilise les entêtes.
 */
function saasMajChampClient(idClient, nomColonne, valeur) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName("CLIENTS");
  if (!feuille) return false;
  const h = saasLireHeader(feuille);
  const col = h.indexOf(nomColonne.toUpperCase());
  if (col === -1) {
    Logger.log("[SAAS] Colonne " + nomColonne + " introuvable dans CLIENTS");
    return false;
  }
  const client = saasLireClientComplet(idClient);
  if (!client) return false;
  feuille.getRange(client.ligne, col + 1).setValue(secNeutraliserFormule(valeur));
  return true;
}

// ---------------------------------------------------------------------------
// LECTEURS / ÉCRIVAINS — PRÉFÉRENCES
// ---------------------------------------------------------------------------

function saasLirePreferences(idClient) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName(SAAS_SHEET_PREFS);
  if (!feuille) return null;
  const data = feuille.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if ((data[i][0] || "").toString().trim() === idClient) {
      return {
        ligne: i + 1,
        idClient: idClient,
        notifEmail:     (data[i][1] || "").toString().toUpperCase(),
        notifWhatsApp:  (data[i][2] || "").toString().toUpperCase(),
        notifInApp:     (data[i][3] || "").toString().toUpperCase(),
        whatsappNumero: (data[i][4] || "").toString(),
        frequence:      (data[i][5] || "QUOTIDIEN").toString().toUpperCase(),
        heurePreferee:  (data[i][6] || "07:00").toString(),
        langue:         (data[i][7] || "fr").toString()
      };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// ROUTEUR CLIENT
// ---------------------------------------------------------------------------

/**
 * 📄 SaaS_10_Client.gs — saasRouterClient(r, methode, payload, user, e)
 * Routeur des endpoints /client/*. Appelé par saasRouter() (SaaS_03_WebApp.gs).
 */
function saasRouterClient(r, methode, payload, user, e) {
  if (!user.idClient) {
    return saasErreur("Aucun client n'est associé à votre compte. Contactez l'administrateur.", 403);
  }

  // Retirer le préfixe /client
  const route = r.replace(/^\/client/, "");

  // --- Profil ---
  if (route === "/profile" && methode === "GET")  return saasClientGetProfile(user, e);
  if (route === "/profile/update" && methode === "POST")    return saasClientUpdateProfile(payload, user, e);
  if (route === "/profile/prompt" && methode === "POST")    return saasClientUpdatePrompt(payload, user, e);
  if (route === "/profile/regenerate" && methode === "POST")return saasClientRegenerateProfile(user, e);
  if (route === "/profile/site" && methode === "POST")      return saasClientUpdateSite(payload, user, e);
  if (route === "/profile/proposer-description" && methode === "POST") return saasClientProposerDescription(payload, user, e);
  if (route === "/profile/update-ia-criteres" && methode === "POST") return saasClientUpdateIACriteres(payload, user, e);

  // --- Préférences ---
  if (route === "/preferences" && methode === "GET")  return saasClientGetPreferences(user, e);
  if (route === "/preferences" && methode === "POST") return saasClientUpdatePreferences(payload, user, e);

  // --- Compte ---
  if (route === "/account/update" && methode === "POST")   return saasClientUpdateAccount(payload, user, e);
  if (route === "/account/password" && methode === "POST") return saasClientChangePassword(payload, user, e);
  if (route === "/account/etat" && methode === "GET") return saasClientEtatCompte(user, e);
  if (route === "/account/mot-de-passe-initial" && methode === "POST") return saasClientDefinirMotDePasse(payload, user, e);

  // --- Fraîcheur des sources (chantier D) ---
  if (route === "/sources" && methode === "GET") return saasClientGetSources(user, e);

  // Déléguer aux autres fichiers (SaaS_11_Alerts.gs, SaaS_12_Stats.gs)
  if (route.indexOf("/alerts") === 0 && typeof saasRouterAlerts === "function") {
    return saasRouterAlerts(route, methode, payload, user, e);
  }
  if (route.indexOf("/stats") === 0 && typeof saasRouterStats === "function") {
    return saasRouterStats(route, methode, payload, user, e);
  }
  // Étape 1.4 : écran « Mes pièces » (SaaS_32_CoffreFort.gs, lecture seule).
  if (route.indexOf("/coffre-fort") === 0 && typeof saasRouterCoffreFort === "function") {
    return saasRouterCoffreFort(route, methode, payload, user, e);
  }
  // Étape 3.2 : bouton « Assembler la liasse » (SaaS_35_Liasse.gs).
  if (route.indexOf("/liasse") === 0 && typeof saasRouterLiasse === "function") {
    return saasRouterLiasse(route, methode, payload, user, e);
  }
  // Brique 4 : matching B2B (SaaS_36_MatchingB2B.gs).
  if (route.indexOf("/matching") === 0 && typeof saasRouterMatchingB2B === "function") {
    return saasRouterMatchingB2B(route, methode, payload, user, e);
  }

  return saasErreur("Route client inconnue : " + route, 404);
}

// ---------------------------------------------------------------------------
// HANDLERS — PROFIL
// ---------------------------------------------------------------------------

/**
 * 📄 SaaS_10_Client.gs — saasClientGetProfile(user, e)
 * GET /client/profile
 */
function saasClientGetProfile(user, e) {
  const client = saasLireClientComplet(user.idClient);
  if (!client) return saasErreur("Profil client introuvable.", 404);

  const enrichi = saasLireProfilEnrichi(user.idClient);
  const prefs = saasLirePreferences(user.idClient);

  return saasReponse(true, {
    idClient: client.idClient,
    nom: client.nom,
    emailDestinataire: client.emailDestinataire,
    actif: client.actif,
    siteWeb: client.siteWeb,
    regions: client.regions,
    procedures: client.procedures,
    montantMinimum: client.montantMinimum,
    seuilScore: client.seuilScore,
    promptMetier: client.promptMetier,
    motsClesInclusion: saasSplitCSV(client.motsClesInclusion),
    motsClesExclusion: saasSplitCSV(client.motsClesExclusion),
    moPrioritaires: saasSplitCSV(client.moPrioritaires),
    casUsageReference: client.casUsageReference,
    profilIA: enrichi ? {
      inclusions: saasSplitCSV(enrichi.inclusions),
      exclusions: saasSplitCSV(enrichi.exclusions),
      moPrioritaires: saasSplitCSV(enrichi.moPrioritaires),
      dateGeneration: enrichi.dateGeneration,
      profilCompact: enrichi.profilCompact,
      commentaire: enrichi.commentaire,
      categoriesInclusion: enrichi.categoriesInclusion || ""
    } : null,
    preferences: prefs,
    compte: {
      idUser: user.idUser,
      email: user.email,
      nom: user.nom,
      telephone: user.telephone,
      role: user.role,
      langue: user.langue
    }
  }, "Profil récupéré.", 200);
}

/**
 * 📄 SaaS_10_Client.gs — saasClientUpdateProfile(payload, user, e)
 * POST /client/profile/update
 * Champs acceptés : nom, emailDestinataire, regions[], procedures[], montantMinimum, seuilScore
 */
function saasClientUpdateProfile(payload, user, e) {
  const client = saasLireClientComplet(user.idClient);
  if (!client) return saasErreur("Profil client introuvable.", 404);

  const maj = [];
  const erreurs = [];

  if (payload.nom !== undefined) {
    const nom = String(payload.nom).trim();
    if (nom.length < 3) erreurs.push("Nom trop court.");
    else if (saasMajChampClient(user.idClient, "NOM_ENTREPRISE", nom)) maj.push("nom");
  }

  if (payload.emailDestinataire !== undefined) {
    const em = String(payload.emailDestinataire).trim().toLowerCase();
    if (!saasEmailValide(em)) erreurs.push("Email destinataire invalide.");
    else if (saasMajChampClient(user.idClient, "EMAIL_DESTINATAIRE", em)) maj.push("emailDestinataire");
  }

  if (payload.regions !== undefined) {
    const val = Array.isArray(payload.regions) ? payload.regions.join(", ") : String(payload.regions);
    if (saasMajChampClient(user.idClient, "REGIONS_CIBLES", val)) maj.push("regions");
  }

  if (payload.procedures !== undefined) {
    const val = Array.isArray(payload.procedures) ? payload.procedures.join(", ") : String(payload.procedures);
    if (saasMajChampClient(user.idClient, "TYPES_PROCEDURES_VISEES", val)) maj.push("procedures");
  }

  if (payload.montantMinimum !== undefined) {
    const n = Number(payload.montantMinimum) || 0;
    if (n < 0) erreurs.push("Montant minimum invalide.");
    else if (saasMajChampClient(user.idClient, "MONTANT_MINIMUM", n)) maj.push("montantMinimum");
  }

  if (payload.seuilScore !== undefined) {
    const n = Number(payload.seuilScore);
    if (isNaN(n) || n < 1 || n > 5) erreurs.push("Seuil de score hors plage (1–5).");
    else if (saasMajChampClient(user.idClient, "SEUIL_SCORE_MIN_CLIENT", n)) maj.push("seuilScore");
  }

  if (erreurs.length > 0) {
    return saasErreur("Validation échouée : " + erreurs.join(" | "), 400);
  }
  if (maj.length === 0) {
    return saasReponse(true, { modifie: [] }, "Aucun champ à mettre à jour.", 200);
  }

  saasLogger(user.idUser, user.email, user.role, "PROFILE_UPDATE",
    "Champs: " + maj.join(","), saasExtraireIp(e), true);

  return saasReponse(true, { modifie: maj }, "Profil mis à jour.", 200);
}

/**
 * 📄 SaaS_10_Client.gs — saasClientUpdatePrompt(payload, user, e)
 * POST /client/profile/prompt
 * Body : { promptMetier: "..." }
 */
function saasClientUpdatePrompt(payload, user, e) {
  if (!payload.promptMetier || String(payload.promptMetier).length < 50) {
    return saasErreur("Le prompt métier doit contenir au moins 50 caractères.", 400);
  }
  const val = String(payload.promptMetier).trim();
  if (!saasMajChampClient(user.idClient, "PROMPT_METIER_IA", val)) {
    return saasErreur("Impossible d'enregistrer le prompt.", 500);
  }
  saasLogger(user.idUser, user.email, user.role, "PROMPT_UPDATE",
    "Longueur: " + val.length, saasExtraireIp(e), true);
  return saasReponse(true, { longueur: val.length },
    "Prompt enregistré. Lancez /client/profile/regenerate pour reconstruire votre profil IA.", 200);
}

/**
 * 📄 SaaS_10_Client.gs — saasClientUpdateSite(payload, user, e)
 * POST /client/profile/site
 * Body : { siteWeb: "https://..." }
 */
function saasClientUpdateSite(payload, user, e) {
  const url = (payload.siteWeb || "").toString().trim();
  if (url && !/^https?:\/\//i.test(url)) {
    return saasErreur("URL invalide (doit commencer par http:// ou https://).", 400);
  }
  if (!saasMajChampClient(user.idClient, "SITE_WEB", url)) {
    return saasErreur("Impossible d'enregistrer l'URL du site.", 500);
  }
  saasLogger(user.idUser, user.email, user.role, "SITE_UPDATE",
    "URL: " + url, saasExtraireIp(e), true);
  return saasReponse(true, { siteWeb: url },
    "URL enregistrée. Relancez /client/profile/regenerate pour intégrer le contenu du site.", 200);
}

/**
 * 📄 SaaS_10_Client.gs — saasClientRegenerateProfile(user, e)
 * POST /client/profile/regenerate
 * Appelle iagGenererProfilClient() (module IA_ProfilGen.gs) en synchrone.
 * Opération longue (30–60 s).
 */
function saasClientRegenerateProfile(user, e) {
  if (typeof iagGenererProfilClient !== "function") {
    return saasErreur("Module de génération de profil absent (IA_ProfilGen.gs).", 501);
  }

  // LOT S3 : limite journalière par client (chaque régénération consomme plusieurs appels IA)
  const reservation = saasRegenReserver(user.idClient);
  if (!reservation.autorise) {
    saasLogger(user.idUser, user.email, user.role, "PROFILE_REGENERATE",
      "Limite journalière atteinte (" + SAAS_REGEN_MAX_PAR_JOUR + "/jour)", saasExtraireIp(e), false);
    return saasErreur("Limite atteinte : " + SAAS_REGEN_MAX_PAR_JOUR +
      " régénérations de profil par jour. Réessayez demain.", 429);
  }

  const avant = saasLireProfilEnrichi(user.idClient);
  const dateAvant = avant ? avant.dateGeneration : "";

  let ok = false;
  try {
    ok = iagGenererProfilClient(user.idClient);
  } catch (err) {
    saasLogger(user.idUser, user.email, user.role, "PROFILE_REGENERATE",
      "Exception: " + err.message, saasExtraireIp(e), false);
    return saasErreur("Échec de la génération : " + err.message, 500);
  }

  if (!ok) {
    saasLogger(user.idUser, user.email, user.role, "PROFILE_REGENERATE",
      "Retour false", saasExtraireIp(e), false);
    return saasErreur("La génération de profil a échoué. Vérifiez le prompt métier.", 500);
  }

  const apres = saasLireProfilEnrichi(user.idClient);
  saasLogger(user.idUser, user.email, user.role, "PROFILE_REGENERATE",
    "Succès", saasExtraireIp(e), true);

  return saasReponse(true, {
    dateAvant: dateAvant,
    dateApres: apres ? apres.dateGeneration : "",
    nbInclusions: apres ? saasSplitCSV(apres.inclusions).length : 0,
    nbExclusions: apres ? saasSplitCSV(apres.exclusions).length : 0,
    nbMO:         apres ? saasSplitCSV(apres.moPrioritaires).length : 0,
    profilCompact: apres ? apres.profilCompact : "",
    // Même forme que /client/profile (GET) : permet au frontend de mettre à jour
    // uniquement profilIA sans perdre le reste du profil affiché.
    profilIA: apres ? {
      inclusions: saasSplitCSV(apres.inclusions),
      exclusions: saasSplitCSV(apres.exclusions),
      moPrioritaires: saasSplitCSV(apres.moPrioritaires),
      dateGeneration: apres.dateGeneration,
      profilCompact: apres.profilCompact,
      commentaire: apres.commentaire,
      categoriesInclusion: apres.categoriesInclusion || ""
    } : null
  }, "Profil IA régénéré avec succès.", 200);
}

/**
 * 📄 SaaS_10_Client.gs — saasClientUpdateIACriteres(payload, user, e)
 * POST /client/profile/update-ia-criteres
 * Permet au client de modifier lui-même ses mots-clés inclus/exclus et ses
 * organismes publics visés en priorité (colonnes de PROFILS_ENRICHIS), la table
 * que lit réellement le moteur de correspondance (MatchingClients.gs). Modifie
 * UNIQUEMENT la fiche du client connecté (user.idClient) : jamais un autre
 * client, même si le payload en suggérait un. Ne touche PAS à Profil_Compact
 * ni aux versions de prompt.
 */
// Reprend les plafonds déjà imposés à l'IA (IA_ProfilGen.gs) : la saisie manuelle du
// client ne doit pas pouvoir produire une liste plus grande que ce que l'IA s'autorise.
function saasPlafondListeCriteres_(nomConstante, valeurParDefaut) {
  return (typeof globalThis[nomConstante] === "number") ? globalThis[nomConstante] : valeurParDefaut;
}

function saasClientUpdateIACriteres(payload, user, e) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName(SAAS_SHEET_PROFILS_ENRICHIS);
  if (!feuille) return saasErreur("Feuille PROFILS_ENRICHIS absente.", 500);

  const data = feuille.getDataRange().getValues();
  let ligneCible = -1;
  for (let i = 1; i < data.length; i++) {
    if ((data[i][0] || "").toString().trim() === user.idClient) {
      ligneCible = i + 1;
      break;
    }
  }

  if (ligneCible === -1) {
    return saasErreur("Aucun profil IA n'existe encore. Cliquez d'abord sur « Actualiser les critères ».", 404);
  }

  const PLAFOND_INCLUSIONS = saasPlafondListeCriteres_("PROFILE_MAX_INCLUSIONS_FINAL", 180);
  const PLAFOND_EXCLUSIONS = saasPlafondListeCriteres_("PROFILE_MAX_EXCLUSIONS_FINAL", 50);
  const PLAFOND_MO = saasPlafondListeCriteres_("PROFILE_MAX_MO_FINAL", 40);

  const erreurs = [];
  if (Array.isArray(payload.motsClesInclusion) && payload.motsClesInclusion.length > PLAFOND_INCLUSIONS) {
    erreurs.push("Mots-clés inclus : maximum " + PLAFOND_INCLUSIONS + " (envoyé : " + payload.motsClesInclusion.length + ").");
  }
  if (Array.isArray(payload.motsClesExclusion) && payload.motsClesExclusion.length > PLAFOND_EXCLUSIONS) {
    erreurs.push("Mots exclus : maximum " + PLAFOND_EXCLUSIONS + " (envoyé : " + payload.motsClesExclusion.length + ").");
  }
  if (Array.isArray(payload.moPrioritaires) && payload.moPrioritaires.length > PLAFOND_MO) {
    erreurs.push("Organismes prioritaires : maximum " + PLAFOND_MO + " (envoyé : " + payload.moPrioritaires.length + ").");
  }
  if (erreurs.length > 0) {
    return saasErreur("Limite dépassée : " + erreurs.join(" | "), 400);
  }

  const modif = [];

  if (payload.motsClesInclusion !== undefined) {
    const val = Array.isArray(payload.motsClesInclusion)
      ? payload.motsClesInclusion.join(", ")
      : String(payload.motsClesInclusion);
    feuille.getRange(ligneCible, 2).setValue(secNeutraliserFormule(val));
    modif.push("inclusions");
  }

  if (payload.motsClesExclusion !== undefined) {
    const val = Array.isArray(payload.motsClesExclusion)
      ? payload.motsClesExclusion.join(", ")
      : String(payload.motsClesExclusion);
    feuille.getRange(ligneCible, 3).setValue(secNeutraliserFormule(val));
    modif.push("exclusions");
  }

  if (payload.moPrioritaires !== undefined) {
    const val = Array.isArray(payload.moPrioritaires)
      ? payload.moPrioritaires.join(", ")
      : String(payload.moPrioritaires);
    feuille.getRange(ligneCible, 4).setValue(secNeutraliserFormule(val));
    modif.push("moPrioritaires");
  }

  if (modif.length === 0) {
    return saasErreur("Aucun champ à mettre à jour.", 400);
  }

  const commentaireActuel = (data[ligneCible - 1][6] || "").toString();
  const marqueur = "[Modifié par le client " + saasDateMaintenant() + "] ";
  const nouveauCommentaire = (marqueur + commentaireActuel).substring(0, 500);
  feuille.getRange(ligneCible, 7).setValue(secNeutraliserFormule(nouveauCommentaire));

  saasLogger(user.idUser, user.email, user.role, "CLIENT_IA_CRITERES_UPDATE",
    "champs=" + modif.join(","), saasExtraireIp(e), true);

  const apres = saasLireProfilEnrichi(user.idClient);
  return saasReponse(true, { modifie: modif, profilIA: apres }, "Critères mis à jour.", 200);
}

const SAAS_PROPOSER_DESC_PDF_MAX_B64 = Math.ceil((20 * 1024 * 1024) / 3) * 4; // 20 Mo encodés en base64

/**
 * 📄 SaaS_10_Client.gs — saasClientProposerDescription(payload, user, e)
 * POST /client/profile/proposer-description
 * Body optionnel : { pdfBase64, pdfNomFichier, pdfMimeType }
 * Combine le site web déjà enregistré et un PDF optionnel pour proposer un texte
 * de "Description Métier" via Gemini (IA_ProfilGen.gs). N'ÉCRIT RIEN dans
 * CLIENTS : c'est au client de valider puis d'enregistrer via /client/profile/prompt.
 */
function saasClientProposerDescription(payload, user, e) {
  if (typeof iapgProposerDescription !== "function") {
    return saasErreur("Module de proposition de description absent (IA_ProfilGen.gs).", 501);
  }

  const client = saasLireClientComplet(user.idClient);
  if (!client) return saasErreur("Profil client introuvable.", 404);

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const params = ss.getSheetByName(SHEET_PARAMS);
  const apiKey = (typeof iagPremiereCleGemini === "function") ? iagPremiereCleGemini(params) : "";
  if (!apiKey) return saasErreur("Clé Gemini absente ou invalide (PARAMETRES).", 500);

  let contenuSite = "";
  if (client.siteWeb) {
    const rc = iagExplorerSite(client.siteWeb);
    if (rc.ok) contenuSite = rc.texte;
  }

  let contenuPdf = "";
  let pdfErreur = "";
  if (payload.pdfBase64) {
    if (String(payload.pdfBase64).length > SAAS_PROPOSER_DESC_PDF_MAX_B64) {
      return saasErreur("Fichier PDF trop volumineux (> 20 Mo).", 400);
    }
    try {
      const octets = Utilities.base64Decode(payload.pdfBase64);
      const blob = Utilities.newBlob(octets, payload.pdfMimeType || "application/pdf",
        payload.pdfNomFichier || "document.pdf");
      const lecture = iapgLireTextePdf(blob);
      if (lecture.ok) contenuPdf = lecture.texte;
      else pdfErreur = lecture.raison;
    } catch (errPdf) {
      pdfErreur = "PDF illisible : " + errPdf.message;
    }
  }

  if (!contenuSite && !contenuPdf) {
    saasLogger(user.idUser, user.email, user.role, "PROPOSER_DESCRIPTION",
      "Aucune source exploitable" + (pdfErreur ? " (PDF: " + pdfErreur + ")" : ""), saasExtraireIp(e), false);
    return saasErreur("Aucune source exploitable : vérifiez le site web renseigné ou le PDF fourni." +
      (pdfErreur ? " (" + pdfErreur + ")" : ""), 422);
  }

  const metriques = { appelsGemini: 0 };
  const resultat = iapgProposerDescription(client.nom, contenuSite, contenuPdf, apiKey, metriques);

  if (!resultat.ok) {
    saasLogger(user.idUser, user.email, user.role, "PROPOSER_DESCRIPTION",
      "Échec: " + resultat.raison, saasExtraireIp(e), false);
    return saasErreur("Proposition impossible : " + resultat.raison, 422);
  }

  saasLogger(user.idUser, user.email, user.role, "PROPOSER_DESCRIPTION",
    "Succès (" + resultat.texte.length + " car., site:" + (!!contenuSite) + ", pdf:" + (!!contenuPdf) + ")",
    saasExtraireIp(e), true);

  return saasReponse(true, {
    description: resultat.texte,
    tronque: resultat.tronque,
    sources: { site: !!contenuSite, pdf: !!contenuPdf },
    avertissementPdf: pdfErreur || null
  }, "Proposition générée. Vérifiez-la avant de l'enregistrer.", 200);
}

// ---------------------------------------------------------------------------
// HANDLERS — PRÉFÉRENCES
// ---------------------------------------------------------------------------

/**
 * 📄 SaaS_10_Client.gs — saasClientGetPreferences(user, e)
 * GET /client/preferences
 */
function saasClientGetPreferences(user, e) {
  let prefs = saasLirePreferences(user.idClient);
  if (!prefs) {
    saasCreerPreferencesParDefaut(user.idClient);
    prefs = saasLirePreferences(user.idClient);
  }
  if (!prefs) return saasErreur("Préférences introuvables.", 404);
  return saasReponse(true, prefs, "Préférences récupérées.", 200);
}

/**
 * 📄 SaaS_10_Client.gs — saasClientUpdatePreferences(payload, user, e)
 * POST /client/preferences
 * Body : { notifEmail, notifWhatsApp, notifInApp, whatsappNumero, frequence, heurePreferee, langue }
 */
function saasClientUpdatePreferences(payload, user, e) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName(SAAS_SHEET_PREFS);
  if (!feuille) return saasErreur("Feuille PREFERENCES_CLIENT absente.", 500);

  let prefs = saasLirePreferences(user.idClient);
  if (!prefs) {
    saasCreerPreferencesParDefaut(user.idClient);
    prefs = saasLirePreferences(user.idClient);
  }
  if (!prefs) return saasErreur("Impossible de créer les préférences.", 500);

  const ouiNon = function (v, def) {
    if (v === undefined) return def;
    const s = String(v).toUpperCase();
    return (s === "OUI" || s === "TRUE" || s === "1" || s === "ON") ? "OUI" : "NON";
  };

  const lignes = [
    prefs.idClient,
    ouiNon(payload.notifEmail, prefs.notifEmail),
    ouiNon(payload.notifWhatsApp, prefs.notifWhatsApp),
    ouiNon(payload.notifInApp, prefs.notifInApp),
    (payload.whatsappNumero !== undefined ? String(payload.whatsappNumero).trim() : prefs.whatsappNumero),
    (payload.frequence !== undefined ? String(payload.frequence).toUpperCase() : prefs.frequence),
    (payload.heurePreferee !== undefined ? String(payload.heurePreferee).trim() : prefs.heurePreferee),
    (payload.langue !== undefined ? String(payload.langue).trim().toLowerCase() : prefs.langue)
  ];

  feuille.getRange(prefs.ligne, 1, 1, lignes.length).setValues([secNeutraliserLigne(lignes)]);

  saasLogger(user.idUser, user.email, user.role, "PREFERENCES_UPDATE", "", saasExtraireIp(e), true);
  return saasReponse(true, saasLirePreferences(user.idClient), "Préférences mises à jour.", 200);
}

// ---------------------------------------------------------------------------
// HANDLERS — COMPTE UTILISATEUR
// ---------------------------------------------------------------------------

/**
 * 📄 SaaS_10_Client.gs — saasClientUpdateAccount(payload, user, e)
 * POST /client/account/update
 * Body : { nom, telephone, langue }
 */
function saasClientUpdateAccount(payload, user, e) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName(SAAS_SHEET_UTILISATEURS);
  if (!feuille) return saasErreur("Feuille UTILISATEURS absente.", 500);

  const erreurs = [];
  const modif = [];

  if (payload.nom !== undefined) {
    const val = String(payload.nom).trim();
    if (val.length < 2) erreurs.push("Nom trop court.");
    else { feuille.getRange(user.ligne, 5).setValue(secNeutraliserFormule(val)); modif.push("nom"); }
  }

  if (payload.telephone !== undefined) {
    const val = String(payload.telephone).trim();
    if (!saasTelephoneValide(val)) erreurs.push("Téléphone invalide.");
    else { feuille.getRange(user.ligne, 6).setValue(secNeutraliserFormule(val)); modif.push("telephone"); }
  }

  if (payload.langue !== undefined) {
    const val = String(payload.langue).trim().toLowerCase().substring(0, 5);
    feuille.getRange(user.ligne, 12).setValue(secNeutraliserFormule(val));
    modif.push("langue");
  }

  if (erreurs.length > 0) return saasErreur("Validation échouée : " + erreurs.join(" | "), 400);

  saasLogger(user.idUser, user.email, user.role, "ACCOUNT_UPDATE",
    modif.join(","), saasExtraireIp(e), true);
  return saasReponse(true, { modifie: modif }, "Compte mis à jour.", 200);
}

/**
 * 📄 SaaS_10_Client.gs — saasClientChangePassword(payload, user, e)
 * POST /client/account/password
 * Body : { ancienMotDePasse, nouveauMotDePasse }
 */
function saasClientChangePassword(payload, user, e) {
  if (!payload.ancienMotDePasse || !payload.nouveauMotDePasse) {
    return saasErreur("Ancien et nouveau mot de passe requis.", 400);
  }
  if (!saasMotDePasseValide(payload.nouveauMotDePasse)) {
    return saasErreur("Le nouveau mot de passe doit contenir au moins 8 caractères.", 400);
  }
  if (!saasVerifierMotDePasse(payload.ancienMotDePasse, user.sel, user.hash)) {
    saasLogger(user.idUser, user.email, user.role, "PASSWORD_CHANGE",
      "Ancien mot de passe incorrect", saasExtraireIp(e), false);
    return saasErreur("Ancien mot de passe incorrect.", 401);
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName(SAAS_SHEET_UTILISATEURS);
  const nouveauSel = saasGenererSel();
  const nouveauHash = saasHacherMotDePasse(payload.nouveauMotDePasse, nouveauSel);

  feuille.getRange(user.ligne, 3).setValue(nouveauHash);
  feuille.getRange(user.ligne, 4).setValue(nouveauSel);

  // LOT S2 : fermer toutes les AUTRES sessions du compte (la session en cours reste ouverte)
  let sessionsFermees = 0;
  let echecFermeture = false;
  try {
    sessionsFermees = saasInvaliderAutresSessions(user.idUser, user.token);
  } catch (errSessions) {
    echecFermeture = true;
    Logger.log("[SAAS] Fermeture des autres sessions impossible : " + errSessions.message);
  }

  saasLogger(user.idUser, user.email, user.role, "PASSWORD_CHANGE",
    "Succès" + (echecFermeture ? " (fermeture des autres sessions impossible)" : " (" + sessionsFermees + " autre(s) session(s) fermée(s))"),
    saasExtraireIp(e), true);
  return saasReponse(true, { sessionsFermees: sessionsFermees }, echecFermeture
    ? "Mot de passe modifié. La fermeture des autres sessions a échoué : déconnectez-vous puis reconnectez-vous."
    : "Mot de passe modifié. Vos autres sessions ont été fermées.", 200);
}

// ---------------------------------------------------------------------------
// FRAÎCHEUR DES SOURCES (chantier D) — lecture seule, colonnes A:E de PARAMETRES
// ---------------------------------------------------------------------------
// N'a rien à voir avec le bloc clé/valeur (colonnes G:H) déjà utilisé par
// l'écran Réglages (SaaS_20_Admin.gs) : ici on lit la table des plateformes
// scrapées (Plateforme, URL_Accueil, Actif, Frequence_Scraping,
// Derniere_Execution), déjà alimentée par le pipeline de collecte.
// ---------------------------------------------------------------------------

// Ajout additif (03/12/2026) : ARMP continue de lire PARAMETRES ci-dessous, sans
// changement. Les avis des Tâches A et B (Spark/Gemini, hors dépôt) n'écrivent
// jamais dans PARAMETRES ; leur fraîcheur est donc calculée en LECTURE SEULE
// depuis TOUS_AO (colonnes Source_Plateforme et Date_Collecte), jamais depuis
// une table qu'il faudrait tenir à jour à la main.
const SAAS_SOURCES_BAILLEURS_ONU = ["ONU", "UE", "AFD", "BAD"];
const SAAS_SOURCES_ONG_INSTITUTIONS = [
  "NRC", "Première Urgence Internationale", "Action Contre la Faim",
  "Plan International", "Solidarités International", "NHPC",
  "BEAC", "OAPI", "BDEAC", "AUF Afrique Centrale"
];

/** Normalise un texte (minuscules, sans accents, espaces compactés). Réutilise
 * saasAvisNormaliser_ (SaaS_23_AvisCollectes.gs) si présente, sinon repli local. */
function saasClientNormaliserTexte_(valeur) {
  if (typeof saasAvisNormaliser_ === "function") return saasAvisNormaliser_(valeur);
  if (valeur === null || valeur === undefined) return "";
  var motifAccents = new RegExp("[" + String.fromCharCode(768) + "-" + String.fromCharCode(879) + "]", "g");
  return String(valeur).normalize("NFD").replace(motifAccents, "")
    .toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * 📄 SaaS_10_Client.gs — saasClientFraicheurBloc_(nomsSources)
 * Lecture seule de TOUS_AO : renvoie l'horodatage (ms) du Date_Collecte le plus
 * récent parmi les lignes dont Source_Plateforme correspond à l'un des noms
 * donnés (comparaison insensible à la casse et aux accents), ou null si aucune.
 */
function saasClientFraicheurBloc_(nomsSources) {
  const nomFeuille = (typeof SHEET_AO !== "undefined" && SHEET_AO) ? SHEET_AO : "TOUS_AO";
  const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nomFeuille);
  if (!feuille) return null;

  const nbLignes = feuille.getLastRow();
  const nbCols = feuille.getLastColumn();
  if (nbLignes < 2 || nbCols < 1) return null;

  const entetes = feuille.getRange(1, 1, 1, nbCols).getValues()[0]
    .map(function (e) { return saasClientNormaliserTexte_(e).replace(/ /g, "_"); });
  const colSource = entetes.indexOf("source_plateforme");
  const colDate = entetes.indexOf("date_collecte");
  if (colSource < 0 || colDate < 0) return null;

  const cible = nomsSources.map(saasClientNormaliserTexte_);
  const valeurs = feuille.getRange(2, 1, nbLignes - 1, nbCols).getValues();

  let plusRecente = null;
  for (let i = 0; i < valeurs.length; i++) {
    if (cible.indexOf(saasClientNormaliserTexte_(valeurs[i][colSource])) < 0) continue;
    const brut = valeurs[i][colDate];
    let ts = null;
    if (Object.prototype.toString.call(brut) === "[object Date]") {
      ts = isNaN(brut.getTime()) ? null : brut.getTime();
    } else if (typeof saasAvisParserDate_ === "function") {
      ts = saasAvisParserDate_(brut);
    }
    if (ts !== null && (plusRecente === null || ts > plusRecente)) plusRecente = ts;
  }
  return plusRecente;
}

/** Construit l'entrée "sources" d'un bloc calculé (Bailleurs et ONU / ONG et institutions). */
function saasClientBlocSource_(nomAffiche, nomsSources, frequence) {
  const ts = saasClientFraicheurBloc_(nomsSources);
  return {
    plateforme: nomAffiche,
    urlAccueil: "",
    actif: ts !== null,
    frequenceScraping: frequence,
    derniereExecution: ts !== null ? Utilities.formatDate(new Date(ts), "Africa/Douala", "dd/MM/yyyy HH:mm") : ""
  };
}

/**
 * 📄 SaaS_10_Client.gs — saasClientGetSources(user, e)
 * GET /client/sources
 * Lecture seule : renvoie l'état de fraîcheur de chaque source configurée.
 * ARMP vient de PARAMETRES (colonnes A:E) ; les deux blocs Spark/Gemini
 * (Bailleurs et ONU, ONG et institutions) sont calculés depuis TOUS_AO.
 */
function saasClientGetSources(user, e) {
  const nomFeuille = (typeof SHEET_PARAMS !== "undefined") ? SHEET_PARAMS : "PARAMETRES";
  const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nomFeuille);
  if (!feuille) return saasErreur("Feuille PARAMETRES absente.", 500);

  const sources = [];
  const derniereLigne = feuille.getLastRow();
  if (derniereLigne >= 2) {
    // Colonnes A:E, à partir de la ligne 2 (ligne 1 = en-têtes)
    const valeurs = feuille.getRange(2, 1, derniereLigne - 1, 5).getValues();
    valeurs.forEach(function (v) {
      const plateforme = (v[0] || "").toString().trim();
      if (!plateforme) return;

      let derniereExecution = v[4];
      if (Object.prototype.toString.call(derniereExecution) === "[object Date]") {
        derniereExecution = Utilities.formatDate(derniereExecution, "Africa/Douala", "dd/MM/yyyy HH:mm");
      } else {
        derniereExecution = (derniereExecution || "").toString().trim();
      }

      sources.push({
        plateforme: plateforme,
        urlAccueil: (v[1] || "").toString().trim(),
        actif: (v[2] || "").toString().trim().toUpperCase() === "OUI",
        frequenceScraping: (v[3] || "").toString().trim(),
        derniereExecution: derniereExecution
      });
    });
  }

  sources.push(saasClientBlocSource_("Bailleurs et ONU", SAAS_SOURCES_BAILLEURS_ONU, "Quotidienne"));
  sources.push(saasClientBlocSource_("ONG et institutions", SAAS_SOURCES_ONG_INSTITUTIONS, "Hebdomadaire"));

  return saasReponse(true, { sources: sources }, "Sources récupérées.", 200);
}

/**
 * TEST — lecture seule, aucune écriture. Vérifie juste que la route répond
 * et que chaque source a bien un champ derniereExecution lisible.
 */
function saasTesterSourcesFraicheur() {
  Logger.log("=================================================");
  Logger.log("=== TEST CHANTIER D : FRAÎCHEUR DES SOURCES ===");
  Logger.log("=================================================");

  const faux = { idUser: "TEST", email: "test-chantier-d@local", role: "CLIENT", idClient: "TEST-CLI" };
  const rep = saasClientGetSources(faux, null);
  Logger.log(rep.getContent());

  const parsed = JSON.parse(rep.getContent());
  if (parsed.succes && Array.isArray(parsed.donnees.sources)) {
    Logger.log("✅ " + parsed.donnees.sources.length + " source(s) renvoyée(s) (PARAMETRES + blocs calculés depuis TOUS_AO).");
    parsed.donnees.sources.forEach(function (s) {
      Logger.log("   · " + s.plateforme + " — actif=" + s.actif + " — dernière: " + (s.derniereExecution || "(jamais)"));
    });
    const noms = parsed.donnees.sources.map(function (s) { return s.plateforme; });
    if (noms.indexOf("Bailleurs et ONU") === -1 || noms.indexOf("ONG et institutions") === -1) {
      Logger.log("❌ Un des deux blocs calculés (Bailleurs et ONU / ONG et institutions) est absent.");
    }
  } else {
    Logger.log("❌ Réponse inattendue.");
  }
  Logger.log("=================================================");
}

/**
 * TEST LOT 3 — aucune écriture dans CLIENTS, aucun e-mail. Appelle la route
 * complète avec l'utilisateur réel CLI_002 (sans PDF), pour vérifier le
 * branchement routeur → handler → IA_ProfilGen.gs de bout en bout.
 */
function saasTesterProposerDescription() {
  Logger.log("=== TEST ROUTE /client/profile/proposer-description (LOT 3) ===");
  const ID_CLIENT_A_TESTER = "CLI_002";

  const client = saasLireClientComplet(ID_CLIENT_A_TESTER);
  if (!client) { Logger.log("Client introuvable."); return; }

  const faux = {
    idUser: "TEST", email: "test-lot3@local", role: "CLIENT",
    idClient: ID_CLIENT_A_TESTER
  };

  const rep = saasClientProposerDescription({}, faux, null);
  const parsed = JSON.parse(rep.getContent());

  Logger.log("---");
  Logger.log("Succès HTTP : " + parsed.succes);
  if (!parsed.succes) {
    Logger.log("Message : " + parsed.message);
    return;
  }
  Logger.log("Sources utilisées : site=" + parsed.donnees.sources.site + ", pdf=" + parsed.donnees.sources.pdf);
  Logger.log("Longueur : " + parsed.donnees.description.length + " car." + (parsed.donnees.tronque ? " (tronqué)" : ""));
  Logger.log("Texte : " + parsed.donnees.description);
}

// ============================================================================
// LOT S2 — FERMETURE DES AUTRES SESSIONS APRÈS CHANGEMENT DE MOT DE PASSE
// ============================================================================

/**
 * Calcul PUR : numéros de lignes (base 1, en-tête = ligne 1) des sessions ACTIVES d'un
 * utilisateur, à l'exception de la session à conserver.
 * @param {Array} data contenu de la feuille SESSIONS (avec en-tête) : [token, idUser, ..., actif en colonne 7]
 */
function saasSessionsAInvalider(data, idUser, tokenGarde) {
  const lignes = [];
  for (let i = 1; i < data.length; i++) {
    const token = String(data[i][0] || "");
    if (!token) continue;
    if (String(data[i][1] || "") !== String(idUser)) continue;
    if (String(data[i][6] || "").toUpperCase() !== "OUI") continue;
    if (tokenGarde && token === String(tokenGarde)) continue;
    lignes.push(i + 1);
  }
  return lignes;
}

/** Ferme (Actif = NON) toutes les sessions actives de l'utilisateur sauf celle à conserver. Aucune ligne supprimée. */
function saasInvaliderAutresSessions(idUser, tokenGarde) {
  const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SAAS_SHEET_SESSIONS);
  if (!feuille) return 0;
  const lignes = saasSessionsAInvalider(feuille.getDataRange().getValues(), idUser, tokenGarde);
  lignes.forEach(function (n) { feuille.getRange(n, 7).setValue("NON"); });
  return lignes.length;
}

// ============================================================================
// LOT S3 — LIMITE JOURNALIÈRE DE RÉGÉNÉRATION DU PROFIL IA
// ============================================================================

const SAAS_REGEN_MAX_PAR_JOUR = 3;
const SAAS_REGEN_PROP = "SAAS_REGEN_PROFIL_JOUR";   // propriété du script : { jour, n: { idClient: nombre } }

/**
 * Calcul PUR : décide si une régénération est autorisée et renvoie le nouvel état à enregistrer.
 * @param {string|null} etatBrut contenu JSON de la propriété (ou null)
 * @param {string} idClient
 * @param {string} jour AAAA-MM-JJ (Africa/Douala)
 * @param {number} maximum régénérations autorisées par jour et par client
 * @return {Object} { autorise, utilises, restant, etat }
 */
function saasRegenEvaluerLimite(etatBrut, idClient, jour, maximum) {
  let etat = null;
  try { etat = JSON.parse(etatBrut || "null"); } catch (e) { etat = null; }
  if (!etat || typeof etat !== "object" || etat.jour !== jour || !etat.n || typeof etat.n !== "object") {
    etat = { jour: jour, n: {} };
  }
  const deja = Number(etat.n[idClient]) || 0;
  if (deja >= maximum) {
    return { autorise: false, utilises: deja, restant: 0, etat: etat };
  }
  etat.n[idClient] = deja + 1;
  return { autorise: true, utilises: deja + 1, restant: maximum - (deja + 1), etat: etat };
}

/** Réserve une régénération pour ce client (écrit le compteur du jour si elle est autorisée). */
function saasRegenReserver(idClient) {
  const jour = Utilities.formatDate(new Date(), SAAS_FUSEAU, "yyyy-MM-dd");
  try {
    const props = PropertiesService.getScriptProperties();
    const res = saasRegenEvaluerLimite(props.getProperty(SAAS_REGEN_PROP), String(idClient), jour, SAAS_REGEN_MAX_PAR_JOUR);
    if (res.autorise) props.setProperty(SAAS_REGEN_PROP, JSON.stringify(res.etat));
    return res;
  } catch (err) {
    // En cas de panne des propriétés, on ne bloque pas un client légitime
    Logger.log("[SAAS] Compteur de régénération indisponible : " + err.message);
    return { autorise: true, utilises: 0, restant: SAAS_REGEN_MAX_PAR_JOUR, etat: null };
  }
}

// ============================================================================
// TEST LOTS S2 / S3 — AUCUNE ÉCRITURE, AUCUN APPEL IA, AUCUN E-MAIL
// ============================================================================

/**
 * Vérifie avec des données simulées la fermeture des autres sessions et la limite de régénération.
 * À exécuter depuis SaaS_10_Client.gs : saasTesterSessionsEtRegeneration
 */
function saasTesterSessionsEtRegeneration() {
  let ok = 0;
  let ko = 0;
  const verifier = function (nom, condition) {
    if (condition) { ok++; Logger.log("✅ " + nom); } else { ko++; Logger.log("❌ " + nom); }
  };

  // 1. Sessions à fermer (données simulées de la feuille SESSIONS)
  const data = [
    ["Token", "ID_User", "Date_Creation", "Date_Expiration", "IP", "User_Agent", "Actif"],
    ["T_COURANTE", "U1", "", "", "", "", "OUI"],
    ["T_AUTRE_1",  "U1", "", "", "", "", "OUI"],
    ["T_AUTRE_2",  "U1", "", "", "", "", "OUI"],
    ["T_DEJA_OFF", "U1", "", "", "", "", "NON"],
    ["T_AUTRE_USER", "U2", "", "", "", "", "OUI"],
    ["", "U1", "", "", "", "", "OUI"]
  ];
  const aFermer = saasSessionsAInvalider(data, "U1", "T_COURANTE");
  verifier("sessions : seules les 2 autres sessions actives de U1 sont visées (lignes 3 et 4)", aFermer.length === 2 && aFermer[0] === 3 && aFermer[1] === 4);
  verifier("sessions : la session courante est conservée", aFermer.indexOf(2) === -1);
  verifier("sessions : une session déjà fermée, celle d'un autre utilisateur et une ligne vide sont ignorées", aFermer.indexOf(5) === -1 && aFermer.indexOf(6) === -1 && aFermer.indexOf(7) === -1);
  verifier("sessions : sans session à conserver, toutes les sessions actives de U1 sont visées",
    saasSessionsAInvalider(data, "U1", "").length === 3);
  verifier("sessions : utilisateur inconnu, aucune ligne", saasSessionsAInvalider(data, "U9", "T_COURANTE").length === 0);

  // 2. Limite de régénération
  const J1 = "2026-10-02";
  let r = saasRegenEvaluerLimite(null, "CLI_001", J1, 3);
  verifier("régénération : 1re autorisée (2 restantes)", r.autorise && r.utilises === 1 && r.restant === 2);
  r = saasRegenEvaluerLimite(JSON.stringify(r.etat), "CLI_001", J1, 3);
  verifier("régénération : 2e autorisée (1 restante)", r.autorise && r.utilises === 2 && r.restant === 1);
  r = saasRegenEvaluerLimite(JSON.stringify(r.etat), "CLI_001", J1, 3);
  verifier("régénération : 3e autorisée (0 restante)", r.autorise && r.utilises === 3 && r.restant === 0);
  const etat3 = JSON.stringify(r.etat);
  r = saasRegenEvaluerLimite(etat3, "CLI_001", J1, 3);
  verifier("régénération : 4e refusée", r.autorise === false && r.utilises === 3);
  const autreClient = saasRegenEvaluerLimite(etat3, "CLI_002", J1, 3);
  verifier("régénération : un autre client n'est pas limité par le premier", autreClient.autorise && autreClient.utilises === 1);
  const lendemain = saasRegenEvaluerLimite(etat3, "CLI_001", "2026-10-03", 3);
  verifier("régénération : le compteur repart à zéro le lendemain", lendemain.autorise && lendemain.utilises === 1);
  verifier("régénération : propriété illisible (texte quelconque) : traitée comme vide",
    saasRegenEvaluerLimite("pas du json", "CLI_001", J1, 3).autorise === true);
  verifier("régénération : propriété au mauvais format : traitée comme vide",
    saasRegenEvaluerLimite(JSON.stringify({ jour: J1, n: "x" }), "CLI_001", J1, 3).autorise === true);
  verifier("régénération : la limite par défaut est bien de 3 par jour", SAAS_REGEN_MAX_PAR_JOUR === 3);

  Logger.log("=== RÉSULTAT : " + ok + " réussi(s), " + ko + " échec(s) ===");
  if (ko > 0) throw new Error(ko + " vérification(s) en échec (voir le journal).");
}