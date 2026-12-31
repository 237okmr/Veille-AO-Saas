import type { MetierAccueil } from '../utils/accueilAvis';
import type { Langue } from './accueil';

type PhrasesEtapes = readonly [string, string, string, string];

/** Une phrase par étape (Repérer, Décider, Préparer, S'associer) et par métier. Textes validés le 31/12/2026. */
export const PHRASES_PARCOURS: Record<Langue, Record<MetierAccueil, PhrasesEtapes>> = {
  fr: {
    TOUS: [
      'Les avis nationaux et internationaux liés à votre activité, notés sur 5 selon votre profil.',
      'Répondre ou non : tranchez, notez vos raisons et gardez une trace de la décision.',
      'Vos avis ouverts classés par date limite, avec le nombre de jours restants.',
      'Un marché est attribué ? Proposez vos services à l’entreprise retenue.'
    ],
    ETUDES: [
      'Études, audits, maîtrise d’œuvre, assistance technique : les missions notées sur 5 selon votre profil.',
      'Lisez pourquoi l’avis vous correspond, tranchez en équipe et gardez vos raisons par écrit.',
      'Vos avis classés par date limite, pour réunir à temps vos experts et leurs CV.',
      'Une mission est attribuée ? Proposez vos experts au cabinet retenu.'
    ],
    BTP: [
      'Routes, bâtiments, forages, assainissement : les avis de travaux notés sur 5 selon votre profil.',
      'Région, délai, budget quand il est publié : décidez si le chantier vaut une offre.',
      'Vos avis classés par date limite, pour prévoir la visite du site et le chiffrage.',
      'Un chantier est attribué ? Proposez vos équipes en sous-traitance à l’entreprise retenue.'
    ],
    FOURNITURES: [
      'Mobilier, véhicules, matériel, consommables : les achats publics notés sur 5 selon votre profil.',
      'Acheteur, région, délai : décidez si vous pouvez livrer, et notez pourquoi.',
      'Vos avis classés par date limite, pour demander à temps les prix de vos fournisseurs.',
      'Un marché est attribué ? Proposez vos produits ou la livraison à l’entreprise retenue.'
    ],
    INFORMATIQUE: [
      'Logiciels, réseaux, hébergement, maintenance : les avis notés sur 5 selon votre profil.',
      'Répondre ou passer votre tour : gardez la décision de l’équipe et ses raisons.',
      'Vos avis classés par date limite, pour organiser le travail de l’équipe technique.',
      'Un projet est attribué ? Proposez l’installation, la formation ou la maintenance.'
    ],
    SANTE: [
      'Médicaments, réactifs, équipements médicaux : les avis notés sur 5 selon votre profil.',
      'Acheteur, région, délai : décidez si vous pouvez répondre, et notez pourquoi.',
      'Vos avis classés par date limite, pour réunir à temps vos prix et vos documents.',
      'Un marché est attribué ? Proposez vos produits ou la maintenance à l’entreprise retenue.'
    ]
  },
  en: {
    TOUS: [
      'National and international notices related to your business, scored out of 5 against your profile.',
      'Bid or not: make the call, note your reasons and keep a record of the decision.',
      'Your open notices sorted by deadline, with the number of days left.',
      'Contract awarded? Offer your services to the winning company.'
    ],
    ETUDES: [
      'Studies, audits, project management, technical assistance: assignments scored out of 5 for you.',
      'See why a notice matches you, decide as a team and keep your reasons in writing.',
      'Your notices sorted by deadline, to gather your experts and their CVs in time.',
      'Assignment awarded? Offer your experts to the winning firm.'
    ],
    BTP: [
      'Roads, buildings, boreholes, sanitation: works notices scored out of 5 against your profile.',
      'Region, deadline, budget when published: decide whether the job is worth a bid.',
      'Your notices sorted by deadline, to plan the site visit and the costing.',
      'Works contract awarded? Offer your crews as a subcontractor to the winning company.'
    ],
    FOURNITURES: [
      'Furniture, vehicles, equipment, consumables: public purchases scored out of 5 for you.',
      'Buyer, region, deadline: decide whether you can deliver, and note why.',
      'Your notices sorted by deadline, to get your suppliers’ prices in time.',
      'Contract awarded? Offer your products or delivery to the winning company.'
    ],
    INFORMATIQUE: [
      'Software, networks, hosting, maintenance: notices scored out of 5 against your profile.',
      'Bid or pass: keep the team’s decision and the reasons behind it.',
      'Your notices sorted by deadline, to organise your technical team’s work.',
      'Project awarded? Offer installation, training or maintenance.'
    ],
    SANTE: [
      'Medicines, reagents, medical equipment: notices scored out of 5 against your profile.',
      'Buyer, region, deadline: decide whether you can bid, and note why.',
      'Your notices sorted by deadline, to gather your prices and documents in time.',
      'Contract awarded? Offer your products or maintenance to the winning company.'
    ]
  }
};
