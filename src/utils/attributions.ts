/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { filtrerParOrigine, OrigineAvis } from './sources';

/**
 * Sépare les marchés encore ouverts des marchés déjà attribués.
 * Rien n'est écarté : une attribution reste utile au client pour proposer une sous-traitance.
 */

export type TypeAlerte = 'OUVERT' | 'ATTRIBUTION';

interface AlerteTypee {
  typePublication?: string | null;
  procedure?: string | null;
  dateLimite?: string | null;
  source?: string | null;
}

/**
 * Vrai si l'avis annonce un résultat. Type_Publication ne suffit pas : quelques attributions
 * de TOUS_AO y sont notées « Appel_Offres ». La procédure ou la date « N/A (Marché attribué) » les révèle.
 */
export function estAttribution(avis: AlerteTypee): boolean {
  const type = (avis.typePublication || '').trim().toUpperCase();
  const procedure = (avis.procedure || '').trim().toUpperCase();
  return (
    type === 'ATTRIBUTION' ||
    ['ATTRIBUTION', 'DEC-ATTR', 'COMM'].includes(procedure) ||
    /march[ée] attribu/i.test(avis.dateLimite || '')
  );
}

/** Lit le filtre « type » d'une requête ; toute autre valeur signifie « tout mélangé », comme avant. */
export function lireType(valeur: unknown): TypeAlerte | null {
  const v = String(valeur || '').toUpperCase();
  return v === 'OUVERT' || v === 'ATTRIBUTION' ? v : null;
}

const garderType = <T extends AlerteTypee>(alertes: T[], type: TypeAlerte | null) =>
  type ? alertes.filter((a) => estAttribution(a) === (type === 'ATTRIBUTION')) : alertes;

/** Applique les filtres type et origine. Chaque compteur tient compte de l'autre filtre, pas du sien. */
export function separerAlertes<T extends AlerteTypee>(alertes: T[], type: TypeAlerte | null, origine: OrigineAvis | null) {
  const deLOrigine = filtrerParOrigine(alertes, origine).alertes;
  const attributions = deLOrigine.filter(estAttribution).length;
  const { origines, alertes: gardees } = filtrerParOrigine(garderType(alertes, type), origine);
  return { types: { ouverts: deLOrigine.length - attributions, attributions }, origines, alertes: gardees };
}
