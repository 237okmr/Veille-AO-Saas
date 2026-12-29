/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Classe un score de pertinence (0-100) en trois niveaux lisibles en un coup
 * d'œil pour un dirigeant pressé, sans toucher au calcul du score lui-même.
 */
export type NiveauScore = 'fort' | 'moyen' | 'faible';

export function niveauScore(score: number | undefined | null): NiveauScore {
  const s = typeof score === 'number' ? score : 0;
  if (s >= 60) return 'fort';
  if (s >= 30) return 'moyen';
  return 'faible';
}

export const LABEL_NIVEAU_SCORE: Record<NiveauScore, string> = {
  fort: 'Fort',
  moyen: 'Moyen',
  faible: 'Faible'
};
