/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Classe un score de pertinence (0 à 5, calculé par MatchingClients.gs) en trois
 * niveaux lisibles en un coup d'œil, sans toucher au calcul du score lui-même.
 * Mêmes seuils que l'espace admin (ClientAlertsTab) : 4 et 3.
 */
export const SCORE_MAX = 5;

export type NiveauScore = 'fort' | 'moyen' | 'faible';

export function niveauScore(score: number | undefined | null): NiveauScore {
  const s = typeof score === 'number' ? score : 0;
  if (s >= 4) return 'fort';
  if (s >= 3) return 'moyen';
  return 'faible';
}

export const LABEL_NIVEAU_SCORE: Record<NiveauScore, string> = {
  fort: 'Fort',
  moyen: 'Moyen',
  faible: 'Faible'
};

/** Note seule, à la française : 4.2 -> « 4,2 ». */
export function formaterNote(score: number | undefined | null): string {
  const s = typeof score === 'number' && Number.isFinite(score) ? score : 0;
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(s);
}

/** Note sur 5 : 4.2 -> « 4,2 / 5 ». */
export function formaterScore(score: number | undefined | null): string {
  return `${formaterNote(score)} / ${SCORE_MAX}`;
}

/** Largeur d'une barre de progression : 4.2 -> 84. */
export function scoreEnPourcentage(score: number | undefined | null): number {
  const s = typeof score === 'number' && Number.isFinite(score) ? score : 0;
  return Math.round(Math.min(Math.max(s / SCORE_MAX, 0), 1) * 100);
}
