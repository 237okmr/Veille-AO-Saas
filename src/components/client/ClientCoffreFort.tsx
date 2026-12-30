import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { CoffreFortResume, CoffreFortPiece } from '../../types';
import { FolderLock, FileCheck2, FileClock, FileX2, FileQuestion, ExternalLink } from 'lucide-react';
import { useToast } from '../../context/ToastContext';

const LABELS_TYPE_PIECE: Record<string, string> = {
  ANR: 'Attestation de Non-Redevance (ANR)',
  CNPS: 'Attestation CNPS',
  REGISTRE_COMMERCE: 'Registre de Commerce (RCCM)',
  DOMICILIATION_BANCAIRE: 'Attestation de Domiciliation Bancaire'
};

const STATUT_AFFICHAGE: Record<
  CoffreFortPiece['statut'],
  { label: string; icon: React.ElementType; classe: string }
> = {
  VALIDE: { label: 'Valide', icon: FileCheck2, classe: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-900/30 dark:text-emerald-300' },
  A_RENOUVELER: { label: 'À renouveler', icon: FileClock, classe: 'text-amber-700 bg-amber-50 dark:bg-amber-900/30 dark:text-amber-300' },
  EXPIRE: { label: 'Expirée', icon: FileX2, classe: 'text-rose-700 bg-rose-50 dark:bg-rose-900/30 dark:text-rose-300' },
  MANQUANTE: { label: 'Manquante', icon: FileQuestion, classe: 'text-slate-500 bg-slate-100 dark:bg-slate-800 dark:text-slate-400' }
};

export const ClientCoffreFort: React.FC = () => {
  const [resume, setResume] = useState<CoffreFortResume | null>(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  useEffect(() => {
    loadCoffreFort();
  }, []);

  const loadCoffreFort = async () => {
    setLoading(true);
    try {
      const res = await api.getCoffreFort();
      if (res.donnees) {
        setResume(res.donnees);
      }
    } catch (e: any) {
      toast.error('Erreur', e.message);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="p-6 space-y-4 max-w-3xl mx-auto animate-pulse">
        <div className="h-64 rounded-2xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  const pieces = resume?.pieces ?? [];

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-3xl mx-auto">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
          <FolderLock className="w-5 h-5 text-teal-700" />
          Mes pièces
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Statut des pièces administratives de votre coffre-fort. Le dépôt et le
          renouvellement des pièces sont assurés par l'équipe Market Advisor CM.
          Pour transmettre une pièce manquante ou à renouveler, joignez-la en réponse à l'un
          de vos e-mails d'alerte.
        </p>
      </div>

      {resume?.dossierDriveUrl && (
        <a
          href={resume.dossierDriveUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm text-teal-700 hover:underline"
        >
          Voir le dossier Drive <ExternalLink className="w-3.5 h-3.5" />
        </a>
      )}

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs divide-y divide-slate-100 dark:divide-slate-800">
        {pieces.map((piece) => {
          const affichage = STATUT_AFFICHAGE[piece.statut];
          const Icon = affichage.icon;
          return (
            <div key={piece.typePiece} className="p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {LABELS_TYPE_PIECE[piece.typePiece] || piece.typePiece}
                </div>
                {piece.dateExpiration && (
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Expire le {new Date(piece.dateExpiration).toLocaleDateString('fr-FR')}
                  </div>
                )}
              </div>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold shrink-0 ${affichage.classe}`}
              >
                <Icon className="w-3.5 h-3.5" />
                {affichage.label}
              </span>
            </div>
          );
        })}
        {pieces.length === 0 && (
          <div className="p-6 text-sm text-slate-500 dark:text-slate-400 text-center">
            Aucune pièce enregistrée pour le moment.
          </div>
        )}
      </div>
    </div>
  );
};
