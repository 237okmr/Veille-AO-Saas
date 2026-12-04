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
 * Fonctions :
 *   saasParseurRpaoTelechargerBlobPdf_(lienDao) -> { ok, blob, erreur }
 *   saasParseurRpaoAppellerGeminiAvecPdf_(blob, prompt) -> { ok, texte, erreur }
 *   saasParseurRpaoTester(lienDao) -> à lancer À LA MAIN pour vérifier sur
 *                                      un Lien_DAO réel (lecture seule,
 *                                      1 appel Gemini réel décompté du
 *                                      quota/plafond journalier habituel).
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
