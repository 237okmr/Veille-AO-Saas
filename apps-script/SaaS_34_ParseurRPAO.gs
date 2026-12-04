// >>> FICHIER : SaaS_34_ParseurRPAO.gs <<< (NOUVEAU fichier à créer dans l'éditeur Apps Script)
/**
 * ============================================================================
 * SAAS — PARSEUR RPAO/TDR (BRIQUE 2 / 5, ÉTAPE 2.2)
 * ============================================================================
 * Lecture seule. Récupère le PDF du dossier d'appel d'offres (colonne
 * Lien_DAO de TOUS_AO) et le convertit en texte par OCR, via le service
 * avancé Drive API v2 (ajouté au projet le 04/12/2026, identifiant "Drive").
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
 * Télécharge le PDF pointé par lienDao et le convertit en texte par OCR.
 * Lecture seule : ne touche à aucun onglet. Met à la corbeille le document
 * Google temporaire créé pour l'OCR une fois le texte extrait.
 */
function saasParseurRpaoRecupererTextePdf_(lienDao) {
  if (!lienDao) return { ok: false, erreur: "Lien_DAO vide." };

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

  const blob = reponse.getBlob();
  const typeContenu = (blob.getContentType() || "").toLowerCase();
  if (typeContenu.indexOf("pdf") === -1) {
    return { ok: false, erreur: "Le contenu récupéré n'est pas un PDF (type reçu : " + typeContenu + ")." };
  }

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
