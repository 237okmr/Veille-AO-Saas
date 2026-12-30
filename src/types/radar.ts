/**
 * Types officiels pour le Radar Market Advisor CM (LOT 3A & LOT H3)
 */

export interface AvisRadar {
  id: string;
  titre: string;
  autorite: string; // maître d'ouvrage
  region: string;
  source: 'ARMP' | 'COLEPS' | 'BAILLEURS' | 'ONU' | 'UE';
  procedure: 'AONO' | 'AMI' | 'AOI' | 'DC';
  montantFcfa: number | null;
  montantTexte?: string | null;
  dateLimiteIso: string;
  scoreIa: number; // 0 à 5
}

export type CategorieAvis = 'national' | 'international';
