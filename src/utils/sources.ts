/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/** Origine et nom affiché de la source d'un avis (colonne Source_Plateforme de TOUS_AO). */

export type OrigineAvis = 'NATIONAL' | 'INTERNATIONAL';

/** Sources camerounaises. Toute autre source renseignée est un bailleur ou une institution internationale. */
const SOURCES_NATIONALES = /(^|[^a-z])(armp|coleps|dgtcfm|feicom|minmap)([^a-z]|$)/i;

/** Origine de la source, ou null si elle n'est pas renseignée. */
export function origineSource(source?: string | null): OrigineAvis | null {
  const nom = (source || '').trim();
  if (!nom) return null;
  return SOURCES_NATIONALES.test(nom) ? 'NATIONAL' : 'INTERNATIONAL';
}

/** Nom court affiché au client. Une source inconnue garde son nom d'origine. */
export function libelleSource(source?: string | null): string {
  const nom = (source || '').trim();
  if (/^armp\b/i.test(nom)) return 'ARMP';
  if (/^(ted\b|ue$)/i.test(nom)) return 'Union européenne';
  if (/^banque africaine de d[ée]veloppement$/i.test(nom)) return 'BAD';
  return nom;
}

/** Lit le filtre « origine » d'une requête ; toute autre valeur signifie « toutes les sources ». */
export function lireOrigine(valeur: unknown): OrigineAvis | null {
  const v = String(valeur || '').toUpperCase();
  return v === 'NATIONAL' || v === 'INTERNATIONAL' ? v : null;
}

/**
 * Garde les alertes de l'origine voulue et compte chaque origine avant ce filtre.
 * Une alerte sans source connue n'apparaît que dans « toutes les sources ».
 */
export function filtrerParOrigine<T extends { source?: string | null }>(alertes: T[], origine: OrigineAvis | null) {
  const origines = { toutes: alertes.length, national: 0, international: 0 };
  alertes.forEach((a) => {
    const o = origineSource(a.source);
    if (o === 'NATIONAL') origines.national++;
    else if (o === 'INTERNATIONAL') origines.international++;
  });
  return { origines, alertes: origine ? alertes.filter((a) => origineSource(a.source) === origine) : alertes };
}
