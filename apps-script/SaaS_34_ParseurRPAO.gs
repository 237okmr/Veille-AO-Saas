// >>> FICHIER : SaaS_34_ParseurRPAO.gs <<< (NOUVEAU fichier à créer dans l'éditeur Apps Script)
/**
 * ============================================================================
 * SAAS — PARSEUR RPAO/TDR (BRIQUE 2 / 5, ÉTAPE 2.2)
 * ============================================================================
 * Lecture seule. Récupère le PDF du dossier d'appel d'offres (colonne
 * Lien_DAO de TOUS_AO) et le convertit en texte par OCR, via le service
 * avancé Drive API v2 (ajouté au projet le 04/12/2026, identifiant "Drive").
 *
 * CONTOURNEMENT (découvert le 04/12/2026) : le portail pridesoft.armp.cm
 * renvoie une erreur serveur ("value too long for type character varying(32)")
 * sur sa page Lien_DAO, mais cette page contient quand même, dans son HTML,
 * un <iframe> pointant vers le vrai fichier PDF (sous /_lib/file/doc/...).
 * Si la première requête ne renvoie pas un PDF, on cherche cet iframe et on
 * récupère le PDF à cette seconde adresse avant d'abandonner.
 *
 * N'ÉCRIT RIEN : ni dans CRITERES_EXTRAITS, ni ailleurs. L'écriture (appel
 * Gemini + enregistrement du résultat) est l'étape 2.3, pas encore codée.
 *
 * Le document Google temporaire créé par la conversion OCR est mis à la
 * corbeille juste après la lecture du texte : aucune trace laissée dans
 * Drive au-delà de ce qui est réversible.
 *
 * Fonctions :
 *   saasParseurRpaoRecupererTextePdf_(lienDao) -> { ok, texte, erreur }
 *   saasParseurRpaoTester(lienDao)             -> à lancer À LA MAIN pour
 *                                                  vérifier sur un Lien_DAO
 *                                                  réel (aucune écriture).
 * ============================================================================
 */

const SAAS_PARSEUR_RPAO_LANGUE_OCR = "fr";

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
 * Télécharge le PDF pointé par lienDao (avec contournement ARMP si besoin)
 * et le convertit en texte par OCR. Lecture seule : ne touche à aucun
 * onglet. Met à la corbeille le document Google temporaire créé pour
 * l'OCR une fois le texte extrait.
 */
function saasParseurRpaoRecupererTextePdf_(lienDao) {
  if (!lienDao) return { ok: false, erreur: "Lien_DAO vide." };

  const telechargement = saasParseurRpaoTelechargerBlobPdf_(lienDao);
  if (!telechargement.ok) return telechargement;
  const blob = telechargement.blob;

  let idFichierTemp = null;
  try {
    const ressource = { title: "OCR_TEMP_" + new Date().getTime(), mimeType: blob.getContentType() };
    const fichier = Drive.Files.insert(ressource, blob, { ocr: true, ocrLanguage: SAAS_PARSEUR_RPAO_LANGUE_OCR });
    idFichierTemp = fichier.id;

    const doc = DocumentApp.openById(idFichierTemp);
    const texte = doc.getBody().getText();
    return { ok: true, texte: texte };
  } catch (e) {
    return { ok: false, erreur: "Échec de l'OCR : " + e.message };
  } finally {
    if (idFichierTemp) {
      try {
        Drive.Files.trash(idFichierTemp);
      } catch (e2) {
        Logger.log("⚠️ Impossible de mettre à la corbeille le fichier OCR temporaire " + idFichierTemp + " : " + e2.message);
      }
    }
  }
}

/** À lancer à la main (lecture seule, aucune écriture) pour vérifier sur un Lien_DAO réel. */
function saasParseurRpaoTester(lienDao) {
  Logger.log("=== TEST PARSEUR RPAO — OCR (lecture seule) ===");
  Logger.log("Lien_DAO : " + lienDao);
  const resultat = saasParseurRpaoRecupererTextePdf_(lienDao);
  if (resultat.ok) {
    const apercu = resultat.texte.length > 1500 ? resultat.texte.substring(0, 1500) + "…(tronqué)" : resultat.texte;
    Logger.log("OK — longueur texte : " + resultat.texte.length + " caractères.");
    Logger.log("Aperçu :\n" + apercu);
  } else {
    Logger.log("ÉCHEC : " + resultat.erreur);
  }
  Logger.log("=== FIN DU TEST ===");
  return resultat;
}
