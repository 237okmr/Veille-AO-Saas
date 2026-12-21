import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { StatutPaiementClient } from '../../types';
import { CreditCard, Plus, X, Save, CheckCircle2, AlertTriangle, HelpCircle } from 'lucide-react';
import { useToast } from '../../context/ToastContext';

const LABEL_STATUT: Record<string, string> = {
  A_JOUR: 'À jour',
  EN_RETARD: 'En retard',
  JAMAIS_PAYE: 'Jamais payé'
};

const BadgeStatut: React.FC<{ statut: string }> = ({ statut }) => {
  const style =
    statut === 'A_JOUR'
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
      : statut === 'EN_RETARD'
      ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300 border-red-200 dark:border-red-800'
      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  const Icon = statut === 'A_JOUR' ? CheckCircle2 : statut === 'EN_RETARD' ? AlertTriangle : HelpCircle;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${style}`}>
      <Icon className="w-3 h-3" />
      {LABEL_STATUT[statut] || statut}
    </span>
  );
};

export const AdminPaiements: React.FC = () => {
  const [statuts, setStatuts] = useState<StatutPaiementClient[]>([]);
  const [loading, setLoading] = useState(true);
  const [clientForm, setClientForm] = useState<StatutPaiementClient | null>(null);
  const [montant, setMontant] = useState('');
  const [mode, setMode] = useState('');
  const [prochaineEcheance, setProchaineEcheance] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await api.getAdminPaiements();
      setStatuts(Array.isArray(res.donnees) ? res.donnees : []);
    } catch (e: any) {
      toast.error('Erreur', e.message);
      setStatuts([]);
    } finally {
      setLoading(false);
    }
  };

  const ouvrirFormulaire = (c: StatutPaiementClient) => {
    setClientForm(c);
    setMontant('');
    setMode('');
    setProchaineEcheance('');
    setNote('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientForm || !montant || !mode || !prochaineEcheance) return;
    setSaving(true);
    try {
      await api.enregistrerAdminPaiement({
        idClient: clientForm.idClient,
        montant: Number(montant),
        mode,
        prochaineEcheance,
        note: note || undefined
      });
      toast.success('Paiement enregistré', `${clientForm.nom} est maintenant à jour.`);
      setClientForm(null);
      loadData();
    } catch (e: any) {
      toast.error('Erreur', e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-5xl mx-auto">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Paiements</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Suivi manuel de l'abonnement des clients. Enregistrez ici chaque paiement reçu (virement, Mobile Money...).
          Un client en retard n'est que signalé : son accès n'est jamais coupé automatiquement.
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 uppercase text-[10px] tracking-wider font-semibold">
              <tr>
                <th className="py-3 px-4">Client</th>
                <th className="py-3 px-4">Dernier paiement</th>
                <th className="py-3 px-4">Prochaine échéance</th>
                <th className="py-3 px-4">Statut</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-6 px-4 text-center text-slate-400">Chargement...</td>
                </tr>
              ) : statuts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 px-4 text-center text-slate-400">Aucun client actif.</td>
                </tr>
              ) : (
                statuts.map((c) => (
                  <tr key={c.idClient} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">{c.nom}</td>
                    <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300">
                      {c.dernierPaiement
                        ? `${c.dernierPaiement.montant} FCFA — ${c.dernierPaiement.mode} (${c.dernierPaiement.date})`
                        : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300">{c.prochaineEcheance || '—'}</td>
                    <td className="py-3.5 px-4"><BadgeStatut statut={c.statut} /></td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        onClick={() => ouvrirFormulaire(c)}
                        className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg text-[11px] font-semibold text-white bg-teal-700 hover:bg-teal-800 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Enregistrer un paiement
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {clientForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-teal-700" />
                Paiement — {clientForm.nom}
              </h3>
              <button onClick={() => setClientForm(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Montant (FCFA)</label>
                <input
                  type="number"
                  min="1"
                  value={montant}
                  onChange={(e) => setMontant(e.target.value)}
                  required
                  className="w-full py-2 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Mode de paiement</label>
                <input
                  type="text"
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                  placeholder="Mobile Money, virement, espèces..."
                  required
                  className="w-full py-2 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Prochaine échéance</label>
                <input
                  type="date"
                  value={prochaineEcheance}
                  onChange={(e) => setProchaineEcheance(e.target.value)}
                  required
                  className="w-full py-2 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">Note (optionnel)</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full py-2 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setClientForm(null)}
                  className="py-2 px-4 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 py-2 px-4 rounded-xl text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
