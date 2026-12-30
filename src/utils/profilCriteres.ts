/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CAMEROON_REGIONS } from '../types';

/**
 * Critères de l'écran « Profil Entreprise », alignés sur ce que MatchingClients.gs sait lire.
 * À l'écran, une sélection vide veut dire « tout » ; en base, cela s'écrit TOUTES.
 */

const TOUT = ['TOUS', 'TOUTES'];

// Anciens choix de l'écran que le matching ne reconnaît pas. GG n'existe dans aucune source.
const ANCIENS_CODES: Record<string, string | null> = {
  AO: 'AONO',
  AON: 'AONO',
  AOO: 'AONO',
  AOI: 'AONO',
  ASMI: 'AMI',
  GG: null
};

function decouper(valeur: unknown): string[] {
  const liste = Array.isArray(valeur) ? valeur : String(valeur ?? '').split(/[,;]/);
  return liste.map((v) => String(v).trim()).filter(Boolean);
}

function lire(valeur: unknown, convertir: (v: string) => string | null): string[] {
  const liste = decouper(valeur);
  if (liste.some((v) => TOUT.includes(v.toUpperCase()))) return [];
  return [...new Set(liste.map(convertir).filter((v): v is string => Boolean(v)))];
}

export function lireProcedures(valeur: unknown): string[] {
  return lire(valeur, (v) => {
    const code = v.toUpperCase();
    return code in ANCIENS_CODES ? ANCIENS_CODES[code] : code;
  });
}

export function lireRegions(valeur: unknown): string[] {
  return lire(valeur, (v) => CAMEROON_REGIONS.find((r) => r.toUpperCase() === v.toUpperCase()) ?? v);
}

/** Valeur à enregistrer, ou undefined si ce qui est en base dit déjà la même chose. */
export function selectionAEnregistrer(enBase: unknown, selection: string[]): string[] | undefined {
  const avant = decouper(enBase).map((v) => v.toUpperCase());
  const toutAvant = avant.length === 0 || avant.some((v) => TOUT.includes(v));
  if (selection.length === 0) return toutAvant ? undefined : ['TOUTES'];
  const identique =
    !toutAvant && new Set(avant).size === selection.length && selection.every((v) => avant.includes(v.toUpperCase()));
  return identique ? undefined : selection;
}

/** Adresses de réception : la base en accepte plusieurs, séparées par une virgule ou un point-virgule. */
export function lireAdresses(valeur: unknown): string[] {
  return decouper(valeur);
}

