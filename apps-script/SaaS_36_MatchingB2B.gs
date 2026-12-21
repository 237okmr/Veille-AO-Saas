// >>> FICHIER : SaaS_36_MatchingB2B.gs <<< (NOUVEAU fichier à créer dans l'éditeur Apps Script)
/**
 * ============================================================================
 * SAAS — MATCHING B2B : RECHERCHE DE PARTENAIRE POUR UN AO (BRIQUE 4 / 5, 21/12/2026)
 * ============================================================================
 * Cadré avec Gilles le 21/12/2026 : pour un AO donné, suggère au client
 * d'autres clients de la plateforme dont le profil (mots-clés, description
 * métier) complète le sien, pour un groupement ou une sous-traitance.
 * DÉCLENCHÉ UNIQUEMENT À LA DEMANDE DU CLIENT (bouton), jamais dans
 * routineNuit. Analyse par IA (Gemini), texte seul (pas de PDF).
 *
 * OPT-IN STRICT : seuls les clients avec CLIENTS.OPT_IN_MATCHING_B2B = "OUI"
 * (colonne ajoutée le 21/12/2026, défaut NON) peuvent être suggérés comme
 * partenaires. Le client qui utilise le bouton n'a PAS besoin d'être
 * lui-même opt-in (il ne fait que chercher).
 *
 * CONFIDENTIALITÉ : ne renvoie que le nom de l'entreprise et son domaine de
 * compétence (déduit par Gemini), JAMAIS d'e-mail ni de téléphone. Gilles
 * reste l'intermédiaire pour toute mise en relation.
 *
 * QUOTA : plafond dur de 3 appels Gemini par client demandeur et par jour
 * (Africa/Douala), journalisé dans l'onglet MATCHING_B2B_APPELS (ajouté le
 * 21/12/2026 : ID_CLIENT, ID_AO, DATE_APPEL, RESULTAT). Même compteur/
 * plafond global iag* que le reste du pipeline (IA_Gemini.gs, non modifié).
 *
 * MODE SIMULATION (même convention que les briques 1 et 2) :
 * saasMatchingB2BChercherPartenaire(idClient, idAO, { simulation: true })
 * exécute tout (lecture, appel Gemini réel) mais N'ÉCRIT RIEN dans
 * MATCHING_B2B_APPELS. C'est le seul mode à utiliser pour un test en
 * production tant que Gilles n'a pas donné un feu vert séparé.
 *
 * Fonctions :
 *   saasMatchingB2BChercherPartenaire(idClient, idAO, options) -> résultat
 *                                      (voir saasReponse ci-dessous).
 *   saasMatchingB2BTester(idClient, idAO) -> à lancer À LA MAIN EN PROD
 *                                      (mode simulation forcé, 1 appel
 *                                      Gemini réel décompté du quota/
 *                                      plafond journalier GLOBAL habituel,
 *                                      mais AUCUNE écriture).
 *   saasRouterMatchingB2B(route, methode, payload, user, e) -> routeur
 *                                      délégué pour /client/matching/*.
 * ============================================================================
 */

const SAAS_SHEET_MATCHING_B2B_APPELS = "MATCHING_B2B_APPELS";
const SAAS_MATCHING_B2B_PLAFOND_CLIENT_JOUR = 3;
const SAAS_MATCHING_B2B_FUSEAU = "Africa/Douala";

/** Lecture seule : nombre d'appels déjà journalisés pour idClient aujourd'hui (Africa/Douala). */
function saasMatchingB2BNombreAppelsAujourdhui_(idClient) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName(SAAS_SHEET_MATCHING_B2B_APPELS);
  if (!feuille) return 0;

  const h = saasLireHeader(feuille);
  const idx = {};
  h.forEach(function (c, i) { idx[c] = i; });
  const data = feuille.getDataRange().getValues();
  const aujourdhui = Utilities.formatDate(new Date(), SAAS_MATCHING_B2B_FUSEAU, "yyyy-MM-dd");

  let nombre = 0;
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][idx.ID_CLIENT]).trim() !== idClient) continue;
    const dateLigne = data[i][idx.DATE_APPEL];
    if (!dateLigne) continue;
    const dateStr = Utilities.formatDate(new Date(dateLigne), SAAS_MATCHING_B2B_FUSEAU, "yyyy-MM-dd");
    if (dateStr === aujourdhui) nombre++;
  }
  return nombre;
}

/** Lecture seule : { idClient, nom, motsCles, prompt } pour chaque client OPT_IN_MATCHING_B2B=OUI, Actif=OUI, hors idClientExclu. */
function saasMatchingB2BListerCandidats_(idClientExclu) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName("CLIENTS");
  if (!feuille) return [];

  const h = saasLireHeader(feuille);
  const idx = {};
  h.forEach(function (c, i) { idx[c] = i; });
  if (idx.OPT_IN_MATCHING_B2B === undefined) return [];

  const data = feuille.getDataRange().getValues();
  const candidats = [];
  for (let i = 1; i < data.length; i++) {
    const idLigne = String(data[i][idx.ID_CLIENT] || "").trim();
    if (idLigne === idClientExclu) continue;
    if ((data[i][idx.ACTIF] || "").toString().trim().toUpperCase() !== "OUI") continue;
    if ((data[i][idx.OPT_IN_MATCHING_B2B] || "").toString().trim().toUpperCase() !== "OUI") continue;

    candidats.push({
      idClient: idLigne,
      nom: String(data[i][idx.NOM_ENTREPRISE] || "").trim(),
      motsCles: String(data[i][idx.MOTS_CLES_INCLUSION] || "").trim(),
      prompt: String(data[i][idx.PROMPT_METIER_IA] || "").trim()
    });
  }
  return candidats;
}

/** Texte seul (pas de PDF) envoyé à Gemini. Réutilise les fonctions bas niveau d'IA_Gemini.gs (clés, quota, plafond global), comme SaaS_34_ParseurRPAO.gs. */
function saasMatchingB2BAppellerGemini_(prompt) {
  const appelsDuJour = iagLireQuotaJour().count;
  const plafondJour = iagLirePlafondJour();
  if (iagPlafondAtteint(appelsDuJour, plafondJour)) {
    iagSignalerPlafondAtteint(appelsDuJour, plafondJour, null);
    return { ok: false, erreur: "Plafond journalier global d'appels IA atteint (" + appelsDuJour + "/" + plafondJour + ")." };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const params = ss.getSheetByName(SHEET_PARAMS);
  if (!params) return { ok: false, erreur: "Feuille PARAMETRES introuvable." };

  const clesGemini = iagLireClesGemini(params);
  if (clesGemini.length === 0) return { ok: false, erreur: "Aucune clé Gemini disponible." };

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 1024 }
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

/** Construit le prompt Gemini à partir de l'AO et des candidats opt-in. */
function saasMatchingB2BConstruirePrompt_(ao, clientDemandeur, candidats) {
  let texte =
    "Tu aides à former des groupements d'entreprises pour répondre à un " +
    "appel d'offres camerounais. Voici l'appel d'offres :\n" +
    "- Titre : " + (ao.titre || "(non précisé)") + "\n" +
    "- Autorité contractante : " + (ao.maitreOuvrage || "(non précisée)") + "\n" +
    "- Type de procédure : " + (ao.typeProcedure || "(non précisé)") + "\n\n" +
    "L'entreprise qui répond à cet AO est : " + clientDemandeur.nom + ", dont " +
    "le domaine de compétence est : " + (clientDemandeur.motsCles || "(non précisé)") + ".\n\n" +
    "Voici une liste d'autres entreprises candidates à un partenariat " +
    "(groupement ou sous-traitance), avec leur domaine de compétence :\n";

  candidats.forEach(function (c, i) {
    texte += (i + 1) + ". " + c.nom + " — " + (c.motsCles || "(non précisé)") + "\n";
  });

  texte +=
    "\nParmi ces entreprises candidates UNIQUEMENT, indique celles dont le " +
    "domaine de compétence est RÉELLEMENT COMPLÉMENTAIRE à celui de " +
    clientDemandeur.nom + " pour cet AO précis (pas celles qui font la même " +
    "chose). Réponds en français, UNE LIGNE PAR ENTREPRISE RETENUE, format " +
    "exact : NOM_ENTREPRISE | DOMAINE_COURT (quelques mots). Si aucune " +
    "entreprise de la liste n'est pertinente, réponds EXACTEMENT : \"AUCUNE\". " +
    "Ne retiens jamais " + clientDemandeur.nom + " elle-même.";

  return texte;
}

/** Lecture seule : parse la réponse Gemini (format "NOM | DOMAINE" par ligne) en liste d'objets. */
function saasMatchingB2BParserReponse_(texte, candidats) {
  const lignes = (texte || "").split("\n").map(function (l) { return l.trim(); }).filter(function (l) { return l.length > 0; });
  if (lignes.length === 0 || lignes[0].toUpperCase().indexOf("AUCUNE") !== -1) return [];

  const nomsConnus = {};
  candidats.forEach(function (c) { nomsConnus[c.nom.toUpperCase()] = c.nom; });

  const resultats = [];
  lignes.forEach(function (ligne) {
    const parties = ligne.split("|");
    if (parties.length < 2) return;
    const nomBrut = parties[0].replace(/^\d+[.)]\s*/, "").trim();
    const domaine = parties.slice(1).join("|").trim();
    const nomConnu = nomsConnus[nomBrut.toUpperCase()];
    if (nomConnu) resultats.push({ nom: nomConnu, domaine: domaine });
  });
  return resultats;
}

/**
 * Cherche des partenaires potentiels pour (idClient, idAO). N'écrit dans
 * MATCHING_B2B_APPELS que si options.simulation n'est pas vrai.
 */
function saasMatchingB2BChercherPartenaire(idClient, idAO, options) {
  options = options || {};
  const simulation = !!options.simulation;

  if (!idClient || !idAO) return { ok: false, erreur: "idClient et idAO requis." };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuilleAo = ss.getSheetByName(SHEET_AO);
  if (!feuilleAo) return { ok: false, erreur: "Feuille TOUS_AO introuvable." };

  const hAo = saasLireHeader(feuilleAo);
  const idxAo = {};
  hAo.forEach(function (c, i) { idxAo[c] = i; });
  const dataAo = feuilleAo.getDataRange().getValues();

  let ao = null;
  for (let i = 1; i < dataAo.length; i++) {
    if (String(dataAo[i][idxAo.ID_AO]).trim() === idAO) {
      ao = {
        titre: String(dataAo[i][idxAo.TITRE_AO] || "").trim(),
        maitreOuvrage: String(dataAo[i][idxAo.MAITRE_OUVRAGE] || "").trim(),
        typeProcedure: String(dataAo[i][idxAo.TYPE_PROCEDURE] || "").trim()
      };
      break;
    }
  }
  if (!ao) return { ok: false, erreur: "AO introuvable (" + idAO + ")." };

  const feuilleClients = ss.getSheetByName("CLIENTS");
  if (!feuilleClients) return { ok: false, erreur: "Feuille CLIENTS introuvable." };
  const hClients = saasLireHeader(feuilleClients);
  const idxClients = {};
  hClients.forEach(function (c, i) { idxClients[c] = i; });
  const dataClients = feuilleClients.getDataRange().getValues();

  let clientDemandeur = null;
  for (let i = 1; i < dataClients.length; i++) {
    if (String(dataClients[i][idxClients.ID_CLIENT] || "").trim() === idClient) {
      clientDemandeur = {
        nom: String(dataClients[i][idxClients.NOM_ENTREPRISE] || "").trim(),
        motsCles: String(dataClients[i][idxClients.MOTS_CLES_INCLUSION] || "").trim()
      };
      break;
    }
  }
  if (!clientDemandeur) return { ok: false, erreur: "Client introuvable (" + idClient + ")." };

  const candidats = saasMatchingB2BListerCandidats_(idClient);
  if (candidats.length === 0) {
    return { ok: true, simulation: simulation, partenaires: [], motif: "Aucun client partenaire opt-in disponible pour l'instant." };
  }

  const nombreAujourdhui = saasMatchingB2BNombreAppelsAujourdhui_(idClient);
  if (nombreAujourdhui >= SAAS_MATCHING_B2B_PLAFOND_CLIENT_JOUR) {
    return { ok: false, erreur: "Plafond quotidien atteint (" + nombreAujourdhui + "/" + SAAS_MATCHING_B2B_PLAFOND_CLIENT_JOUR + " recherches) pour ce client aujourd'hui." };
  }

  const prompt = saasMatchingB2BConstruirePrompt_(ao, clientDemandeur, candidats);
  const reponseGemini = saasMatchingB2BAppellerGemini_(prompt);
  if (!reponseGemini.ok) return { ok: false, erreur: reponseGemini.erreur };

  const partenaires = saasMatchingB2BParserReponse_(reponseGemini.texte, candidats);

  if (!simulation) {
    const feuilleAppels = ss.getSheetByName(SAAS_SHEET_MATCHING_B2B_APPELS);
    if (feuilleAppels) {
      feuilleAppels.appendRow([idClient, idAO, new Date(), partenaires.length + " partenaire(s) suggéré(s)"]);
    }
  }

  return { ok: true, simulation: simulation, partenaires: partenaires };
}

/** À LANCER À LA MAIN EN PRODUCTION pour vérifier : mode simulation forcé, aucune écriture dans MATCHING_B2B_APPELS. */
function saasMatchingB2BTester(idClient, idAO) {
  Logger.log("=== TEST MATCHING B2B (SIMULATION — aucune écriture) ===");
  const r = saasMatchingB2BChercherPartenaire(idClient, idAO, { simulation: true });
  Logger.log(JSON.stringify(r, null, 2));
  Logger.log("=== FIN DU TEST ===");
  return r;
}

/** Routeur délégué pour les routes /client/matching/*. */
function saasRouterMatchingB2B(route, methode, payload, user, e) {
  if (route === "/matching/chercher-partenaire" && methode === "POST") {
    const idAO = payload && payload.idAO;
    if (!idAO) return saasErreur("idAO requis.", 400);
    const resultat = saasMatchingB2BChercherPartenaire(user.idClient, idAO, {});
    if (!resultat.ok) return saasErreur(resultat.erreur, 409);
    return saasReponse(true, resultat, resultat.partenaires.length > 0 ? "Partenaire(s) potentiel(s) trouvé(s)." : (resultat.motif || "Aucun partenaire pertinent trouvé."), 200);
  }
  return saasErreur("Route matching inconnue : " + route, 404);
}
