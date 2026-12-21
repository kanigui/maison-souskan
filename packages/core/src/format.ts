import type { Day, IsoDate, PaymentMethod, OrderStatus, DeliveryStatus, Role, Channel, PaymentMode, MovementKind } from './types';

/** 12500 -> "12 500 FCFA" (sans décimales, espace comme séparateur de milliers) */
export function formatFCFA(amount: number): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? '-' : '';
  const digits = Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  return `${sign}${digits} FCFA`;
}

/** Date au format jour/mois/année */
export function formatDate(date: IsoDate | Day | null | undefined): string {
  if (!date) return '';
  const d = date.slice(0, 10).split('-');
  if (d.length !== 3) return date;
  return `${d[2]}/${d[1]}/${d[0]}`;
}

export function formatDateTime(date: IsoDate | null | undefined): string {
  if (!date) return '';
  const dt = new Date(date);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${formatDate(toDay(dt))} ${hh}:${mm}`;
}

/** Jour local AAAA-MM-JJ */
export function toDay(date: Date | IsoDate): Day {
  const d = typeof date === 'string' ? new Date(date) : date;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(day: Day, n: number): Day {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const dt = new Date(y, m - 1, d + n);
  return toDay(dt);
}

export function daysBetween(from: IsoDate | Day, to: IsoDate | Day): number {
  const a = new Date(from.length === 10 ? `${from}T00:00:00` : from).getTime();
  const b = new Date(to.length === 10 ? `${to}T00:00:00` : to).getTime();
  return Math.floor((b - a) / 86400000);
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  especes: 'Espèces',
  orange_money: 'Orange Money',
  mtn_momo: 'MTN MoMo',
  moov_money: 'Moov Money',
  wave: 'Wave',
  virement: 'Virement bancaire',
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  brouillon: 'Brouillon',
  confirmee: 'Confirmée',
  preparee: 'Préparée',
  en_livraison: 'En livraison',
  livree: 'Livrée',
  retournee: 'Retournée',
  annulee: 'Annulée',
};

export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  a_planifier: 'À planifier',
  planifiee: 'Planifiée',
  en_route: 'En route',
  livree: 'Livrée',
  echec: 'Échec',
  annulee: 'Annulée',
};

export const ROLE_LABELS: Record<Role, string> = {
  gerant: 'Gérant',
  associe: 'Associé',
  acheteuse: 'Acheteuse',
  stock: 'Gestionnaire de stock',
  vendeur: 'Vendeur',
  livreur: 'Livreur',
};

export const CHANNEL_LABELS: Record<Channel, string> = {
  whatsapp: 'WhatsApp',
  facebook: 'Facebook',
  boutique: 'Boutique',
  autre: 'Autre',
};

export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  comptant: 'Comptant',
  livraison: 'À la livraison',
  echelonne: 'En plusieurs versements',
};

export const MOVEMENT_KIND_LABELS: Record<MovementKind, string> = {
  entree: 'Entrée',
  sortie: 'Sortie (vente)',
  retour: 'Retour client',
  perte: 'Perte',
  casse: 'Casse',
  don: 'Don',
  ajustement: "Ajustement d'inventaire",
  transfert: 'Transfert',
};
