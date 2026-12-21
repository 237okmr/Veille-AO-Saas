// >>> FICHIER : SaaS_37_Paiements.gs <<< (NOUVEAU fichier à créer dans l'éditeur Apps Script)
/**
 * ============================================================================
 * SAAS — SUIVI DES PAIEMENTS CLIENTS (BRIQUE 5 / 5, 21/12/2026)
 * ============================================================================
 * Cadré avec Gilles le 21/12/2026 : suivi MANUEL de l'abonnement mensuel des
 * clients. Pas de prestataire de paiement choisi, pas de collecte en ligne.
 * Gilles enregistre lui-même chaque paiement reçu (virement, Mobile Money,
 * espèces...) via l'espace admin ; la date de la prochaine échéance est
 * saisie à la main à chaque enregistrement (pas de périodicité calculée,
 * pour rester flexible si un client a un accord différent).
 *
 * Un client en retard n'est QUE SIGNALÉ dans l'espace admin : aucune coupure
 * automatique de l'accès ou des alertes.
 *
 * PAIEMENTS (onglet ajouté le 21/12/2026, colonnes) : ID_CLIENT,
 * DATE_PAIEMENT, MONTANT, MODE, PROCHAINE_ECHEANCE, NOTE.
 *
 * Fonctions :
 *   saasPaiementListerStatuts()                        -> lecture seule :
 *                                      pour chaque client actif, dernier
 *                                      paiement connu + statut (JAMAIS_PAYE,
 *                                      A_JOUR, EN_RETARD).
 *   saasPaiementEnregistrer(idClient, montant, mode,
 *                           prochaineEcheance, note)    -> ajoute une ligne
 *                                      dans PAIEMENTS (seule écriture de ce
 *                                      fichier).
 *   saasPaiementTester()                                -> à lancer À LA
 *                                      MAIN en prod (lecture seule, aucune
 *                                      écriture).
 *   saasAdminPaiementsListerStatuts / saasAdminPaiementsEnregistrer ->
 *                                      appelées depuis saasRouterAdmin
 *                                      (SaaS_20_Admin.gs) pour GET
 *                                      /admin/paiements et POST
 *                                      /admin/paiements/enregistrer.
 * ============================================================================
 */

const SAAS_SHEET_PAIEMENTS = "PAIEMENTS";

/**
 * Lecture seule : pour chaque client actif, le dernier paiement connu
 * (le plus récent par DATE_PAIEMENT) et le statut qui en découle.
 */
function saasPaiementListerStatuts() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuilleClients = ss.getSheetByName("CLIENTS");
  if (!feuilleClients) return [];

  const hClients = saasLireHeader(feuilleClients);
  const idxClients = {};
  hClients.forEach(function (c, i) { idxClients[c] = i; });
  const dataClients = feuilleClients.getDataRange().getValues();

  const dernierParClient = {};
  const feuillePaiements = ss.getSheetByName(SAAS_SHEET_PAIEMENTS);
  if (feuillePaiements) {
    const hP = saasLireHeader(feuillePaiements);
    const idxP = {};
    hP.forEach(function (c, i) { idxP[c] = i; });
    const dataP = feuillePaiements.getDataRange().getValues();

    for (let i = 1; i < dataP.length; i++) {
      const idClient = String(dataP[i][idxP.ID_CLIENT] || "").trim();
      if (!idClient) continue;
      const datePaiement = dataP[i][idxP.DATE_PAIEMENT];
      const d = datePaiement ? new Date(datePaiement) : null;
      const existant = dernierParClient[idClient];
      if (!existant || (d && (!existant.dateObj || d.getTime() > existant.dateObj.getTime()))) {
        dernierParClient[idClient] = {
          dateObj: d,
          datePaiement: datePaiement,
          montant: dataP[i][idxP.MONTANT],
          mode: String(dataP[i][idxP.MODE] || "").trim(),
          prochaineEcheance: dataP[i][idxP.PROCHAINE_ECHEANCE],
          note: String(dataP[i][idxP.NOTE] || "").trim()
        };
      }
    }
  }

  const statuts = [];
  for (let i = 1; i < dataClients.length; i++) {
    if ((dataClients[i][idxClients.ACTIF] || "").toString().trim().toUpperCase() !== "OUI") continue;

    const idClient = String(dataClients[i][idxClients.ID_CLIENT] || "").trim();
    const nom = String(dataClients[i][idxClients.NOM_ENTREPRISE] || "").trim();
    const dernier = dernierParClient[idClient];

    let statut;
    if (!dernier) {
      statut = "JAMAIS_PAYE";
    } else if (dernier.prochaineEcheance && saasDateDepassee(dernier.prochaineEcheance)) {
      statut = "EN_RETARD";
    } else {
      statut = "A_JOUR";
    }

    statuts.push({
      idClient: idClient,
      nom: nom,
      dernierPaiement: dernier ? { date: dernier.datePaiement, montant: dernier.montant, mode: dernier.mode } : null,
      prochaineEcheance: dernier ? dernier.prochaineEcheance : null,
      statut: statut
    });
  }
  return statuts;
}

/**
 * Seule écriture de ce fichier : ajoute une ligne dans PAIEMENTS après
 * validation que le client existe et que le montant est un nombre positif.
 */
function saasPaiementEnregistrer(idClient, montant, mode, prochaineEcheance, note) {
  if (!idClient || !montant || !mode || !prochaineEcheance) {
    return { ok: false, erreur: "idClient, montant, mode et prochaineEcheance sont requis." };
  }
  const montantNombre = Number(montant);
  if (isNaN(montantNombre) || montantNombre <= 0) {
    return { ok: false, erreur: "Montant invalide." };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuilleClients = ss.getSheetByName("CLIENTS");
  if (!feuilleClients) return { ok: false, erreur: "Feuille CLIENTS introuvable." };
  const hClients = saasLireHeader(feuilleClients);
  const idxClients = {};
  hClients.forEach(function (c, i) { idxClients[c] = i; });
  const dataClients = feuilleClients.getDataRange().getValues();

  let existe = false;
  for (let i = 1; i < dataClients.length; i++) {
    if (String(dataClients[i][idxClients.ID_CLIENT] || "").trim() === idClient) { existe = true; break; }
  }
  if (!existe) return { ok: false, erreur: "Client introuvable (" + idClient + ")." };

  const feuillePaiements = ss.getSheetByName(SAAS_SHEET_PAIEMENTS);
  if (!feuillePaiements) return { ok: false, erreur: "Feuille PAIEMENTS introuvable." };

  feuillePaiements.appendRow([
    idClient,
    saasDateMaintenant(),
    montantNombre,
    String(mode).trim(),
    String(prochaineEcheance).trim(),
    String(note || "").trim()
  ]);
  return { ok: true };
}

/** À lancer à la main (lecture seule, aucune écriture, donc sans risque en prod) pour vérifier les statuts. */
function saasPaiementTester() {
  Logger.log("=== TEST PAIEMENTS (lecture seule) ===");
  const statuts = saasPaiementListerStatuts();
  Logger.log(JSON.stringify(statuts, null, 2));
  Logger.log("=== FIN DU TEST ===");
  return statuts;
}

// ============================================================================
// ESPACE ADMIN — appelées depuis saasRouterAdmin (SaaS_20_Admin.gs)
// ============================================================================

/** GET /admin/paiements : statuts de paiement de tous les clients actifs. */
function saasAdminPaiementsListerStatuts(payload, user, e) {
  return saasReponse(true, saasPaiementListerStatuts(), "Statuts de paiement récupérés.", 200);
}

/** POST /admin/paiements/enregistrer : enregistre un paiement reçu. */
function saasAdminPaiementsEnregistrer(payload, user, e) {
  const p = payload || {};
  const r = saasPaiementEnregistrer(p.idClient, p.montant, p.mode, p.prochaineEcheance, p.note);
  if (!r.ok) return saasErreur(r.erreur, 409);
  return saasReponse(true, r, "Paiement enregistré.", 200);
}
