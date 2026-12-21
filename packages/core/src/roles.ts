import type { Role } from './types';

/**
 * Droits par rôle. La base Supabase applique les mêmes règles (RLS) :
 * ce tableau sert à l'interface pour afficher ou masquer les écrans et boutons.
 */
export type Capability =
  | 'voir_tableau_de_bord'
  | 'voir_marges' // coûts de revient, marges, valeur du stock
  | 'gerer_articles'
  | 'mouvements_stock'
  | 'reserver'
  | 'gerer_commandes'
  | 'voir_toutes_commandes'
  | 'encaisser'
  | 'annuler_paiement'
  | 'gerer_clients'
  | 'gerer_livraisons'
  | 'livrer'
  | 'rapprocher_especes'
  | 'gerer_utilisateurs'
  | 'gerer_parametres'
  | 'voir_journal';

const MATRIX: Record<Role, Capability[]> = {
  gerant: [
    'voir_tableau_de_bord',
    'voir_marges',
    'gerer_articles',
    'mouvements_stock',
    'reserver',
    'gerer_commandes',
    'voir_toutes_commandes',
    'encaisser',
    'annuler_paiement',
    'gerer_clients',
    'gerer_livraisons',
    'livrer',
    'rapprocher_especes',
    'gerer_utilisateurs',
    'gerer_parametres',
    'voir_journal',
  ],
  // Associé en lecture seule (question ouverte du cahier : choix retenu pour la V1)
  associe: ['voir_tableau_de_bord', 'voir_marges', 'voir_toutes_commandes', 'voir_journal'],
  acheteuse: ['voir_marges'],
  stock: ['gerer_articles', 'mouvements_stock', 'voir_toutes_commandes', 'gerer_livraisons', 'voir_marges'],
  vendeur: ['reserver', 'gerer_commandes', 'encaisser', 'gerer_clients'],
  livreur: ['livrer', 'encaisser'],
};

export function can(role: Role | null | undefined, capability: Capability): boolean {
  if (!role) return false;
  return MATRIX[role].includes(capability);
}

export function capabilities(role: Role): readonly Capability[] {
  return MATRIX[role];
}
