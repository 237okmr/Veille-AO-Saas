/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { parserDateLimite } from './dates';

/** Règles de tri et de filtre des alertes client, utilisées par server.ts. */

interface AlerteTriable {
  score: number;
  dateMatch: string;
  dateLimite: string;
}

/**
 * Compare deux alertes selon sortBy : 'score', 'deadline' (date limite) ou 'date' (défaut).
 * - Sans date limite lisible (ex. attributions) : toujours en fin de liste.
 * - À égalité : la plus récente d'abord.
 */
export function comparerAlertes(a: AlerteTriable, b: AlerteTriable, sortBy: string, sortOrder: string): number {
  const sens = sortOrder === 'asc' ? 1 : -1;
  const recence = (x: AlerteTriable) => new Date(x.dateMatch).getTime() || 0;
  const plusRecente = recence(b) - recence(a);

  if (sortBy === 'score') {
    return (a.score - b.score) * sens || plusRecente;
  }
  if (sortBy === 'deadline') {
    const la = parserDateLimite(a.dateLimite);
    const lb = parserDateLimite(b.dateLimite);
    if (!la && !lb) return plusRecente;
    if (!la) return 1;
    if (!lb) return -1;
    return (la.getTime() - lb.getTime()) * sens || plusRecente;
  }
  return (recence(a) - recence(b)) * sens;
}

const normaliserRegion = (texte: string) =>
  String(texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();

/**
 * Vrai si l'avis concerne la région demandée. Compare des noms entiers :
 * « Est » ne ramène plus « Ouest », ni « Nord » « Nord-Ouest ».
 */
export function correspondRegion(regionAvis: string, filtre: string): boolean {
  const voulue = normaliserRegion(filtre);
  if (!voulue) return true;
  return normaliserRegion(regionAvis).split(/\s*[,;/|]\s*/).includes(voulue);
}
