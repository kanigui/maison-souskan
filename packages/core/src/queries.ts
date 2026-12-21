/**
 * Calculs dérivés : tout ce qui s'affiche se calcule à partir de ShopState.
 * Ces fonctions sont pures et testées (test/queries.test.ts).
 */
import { addDays, daysBetween, toDay } from './format';
import type {
  Client,
  Day,
  Delivery,
  Id,
  Installment,
  IsoDate,
  Order,
  OrderStatus,
  PaymentMethod,
  Role,
  ShopState,
  Variant,
} from './types';

/* ------------------------------------------------------------------ */
/* Stock                                                               */
/* ------------------------------------------------------------------ */

/** Statuts de commande qui immobilisent du stock sans l'avoir encore sorti */
export const COMMITTING_STATUSES: OrderStatus[] = ['confirmee', 'preparee', 'en_livraison'];

export interface StockLevel {
  variant_id: Id;
  location_id: Id;
  on_hand: number;
  reserved: number; // réservations actives
  committed: number; // commandes confirmées non livrées
  available: number;
}

function key(variantId: Id, locationId: Id) {
  return `${variantId}|${locationId}`;
}

export function stockLevels(state: ShopState): StockLevel[] {
  if (state.stock_snapshot) return state.stock_snapshot.map((l) => ({ ...l }));
  const map = new Map<string, StockLevel>();
  const get = (variant_id: Id, location_id: Id) => {
    const k = key(variant_id, location_id);
    let l = map.get(k);
    if (!l) {
      l = { variant_id, location_id, on_hand: 0, reserved: 0, committed: 0, available: 0 };
      map.set(k, l);
    }
    return l;
  };
  for (const m of state.stock_movements) get(m.variant_id, m.location_id).on_hand += m.qty;
  for (const r of state.reservations) if (r.status === 'active') get(r.variant_id, r.location_id).reserved += r.qty;
  const committingOrders = new Set(state.orders.filter((o) => COMMITTING_STATUSES.includes(o.status)).map((o) => o.id));
  for (const it of state.order_items) if (committingOrders.has(it.order_id)) get(it.variant_id, it.location_id).committed += it.qty;
  for (const l of map.values()) l.available = l.on_hand - l.reserved - l.committed;
  return [...map.values()];
}

export function availableQty(state: ShopState, variantId: Id, locationId?: Id): number {
  return stockLevels(state)
    .filter((l) => l.variant_id === variantId && (!locationId || l.location_id === locationId))
    .reduce((s, l) => s + l.available, 0);
}

export function variantPrice(state: ShopState, variant: Variant): number {
  if (variant.sale_price != null) return variant.sale_price;
  return state.articles.find((a) => a.id === variant.article_id)?.sale_price ?? 0;
}

export function articleCost(state: ShopState, articleId: Id): number | null {
  return state.article_costs.find((c) => c.article_id === articleId)?.cost_price ?? null;
}

export interface ArticleStock {
  article_id: Id;
  on_hand: number;
  available: number;
  reserved: number;
  committed: number;
  below_threshold: boolean;
  status: 'disponible' | 'reserve' | 'epuise';
}

export function articleStock(state: ShopState, articleId: Id): ArticleStock {
  const article = state.articles.find((a) => a.id === articleId);
  const variantIds = new Set(state.variants.filter((v) => v.article_id === articleId).map((v) => v.id));
  const levels = stockLevels(state).filter((l) => variantIds.has(l.variant_id));
  const sum = (f: (l: StockLevel) => number) => levels.reduce((s, l) => s + f(l), 0);
  const on_hand = sum((l) => l.on_hand);
  const available = sum((l) => l.available);
  const reserved = sum((l) => l.reserved);
  const committed = sum((l) => l.committed);
  return {
    article_id: articleId,
    on_hand,
    available,
    reserved,
    committed,
    below_threshold: article ? available <= article.alert_threshold : false,
    status: available > 0 ? 'disponible' : on_hand > 0 ? 'reserve' : 'epuise',
  };
}

/** Valeur du stock au coût d'achat (STK-05). Null si les coûts ne sont pas visibles. */
export function stockValue(state: ShopState): number | null {
  if (state.article_costs.length === 0 && state.articles.length > 0) return null;
  let total = 0;
  for (const l of stockLevels(state)) {
    const v = state.variants.find((x) => x.id === l.variant_id);
    if (!v) continue;
    total += Math.max(0, l.on_hand) * (articleCost(state, v.article_id) ?? 0);
  }
  return total;
}

/** Articles sans vente depuis N jours (STK-06) */
export function slowMovingArticles(state: ShopState, now: IsoDate): Id[] {
  const days = state.settings.slow_moving_days;
  const lastSale = new Map<Id, IsoDate>();
  for (const m of state.stock_movements) {
    if (m.kind !== 'sortie') continue;
    const v = state.variants.find((x) => x.id === m.variant_id);
    if (!v) continue;
    const prev = lastSale.get(v.article_id);
    if (!prev || prev < m.created_at) lastSale.set(v.article_id, m.created_at);
  }
  return state.articles
    .filter((a) => {
      const s = articleStock(state, a.id);
      if (s.on_hand <= 0) return false;
      const ref = lastSale.get(a.id) ?? a.created_at;
      return daysBetween(ref, now) >= days;
    })
    .map((a) => a.id);
}

/* ------------------------------------------------------------------ */
/* Commandes et paiements                                              */
/* ------------------------------------------------------------------ */

export interface OrderTotals {
  items: number;
  discount: number;
  delivery_fee: number;
  total: number;
  paid: number;
  balance: number;
  cost: number | null;
  margin: number | null;
}

export function orderTotals(state: ShopState, orderId: Id): OrderTotals {
  const order = state.orders.find((o) => o.id === orderId);
  const items = state.order_items.filter((i) => i.order_id === orderId);
  const itemsTotal = items.reduce((s, i) => s + i.unit_price * (i.qty - i.returned_qty), 0);
  const discount = order?.discount ?? 0;
  const delivery_fee = order?.delivery_fee ?? 0;
  const total = Math.max(0, itemsTotal - discount) + delivery_fee;
  const paid = state.payments.filter((p) => p.order_id === orderId).reduce((s, p) => s + p.amount, 0);
  let cost: number | null = 0;
  for (const i of items) {
    const c = state.order_item_costs.find((x) => x.order_item_id === i.id);
    if (!c) {
      cost = null;
      break;
    }
    cost += c.unit_cost * (i.qty - i.returned_qty);
  }
  const margin = cost == null ? null : Math.max(0, itemsTotal - discount) - cost;
  return { items: itemsTotal, discount, delivery_fee, total, paid, balance: total - paid, cost, margin };
}

export type PaymentStatus = 'non_paye' | 'partiel' | 'paye';

export function paymentStatus(state: ShopState, orderId: Id): PaymentStatus {
  const t = orderTotals(state, orderId);
  if (t.total > 0 && t.paid >= t.total) return 'paye';
  if (t.paid > 0) return 'partiel';
  return t.total === 0 ? 'paye' : 'non_paye';
}

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  non_paye: 'Non payée',
  partiel: 'Partiellement payée',
  paye: 'Payée',
};

/** Transitions autorisées (CMD-03) */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  brouillon: ['confirmee', 'annulee'],
  confirmee: ['preparee', 'en_livraison', 'livree', 'annulee'],
  preparee: ['en_livraison', 'livree', 'annulee'],
  en_livraison: ['livree', 'retournee', 'preparee'],
  livree: ['retournee'],
  retournee: [],
  annulee: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

/* Échéancier (CMD-06) ------------------------------------------------ */

/** Répartit un montant en n versements égaux (le reste sur le premier), espacés de `everyDays`. */
export function buildSchedule(total: number, count: number, firstDue: Day, everyDays = 30): { seq: number; due_date: Day; amount: number }[] {
  if (count < 1) throw new Error('Le nombre de versements doit être au moins 1');
  const base = Math.floor(total / count);
  const rest = total - base * count;
  return Array.from({ length: count }, (_, i) => ({
    seq: i + 1,
    due_date: addDays(firstDue, i * everyDays),
    amount: base + (i === 0 ? rest : 0),
  }));
}

export interface InstallmentStatus extends Installment {
  paid: number; // part de ce versement couverte par les paiements
  remaining: number;
  overdue: boolean;
  days_late: number;
}

/** Les paiements couvrent les échéances dans l'ordre (le plus ancien d'abord). */
export function installmentStatuses(state: ShopState, orderId: Id, today: Day): InstallmentStatus[] {
  const list = state.installments.filter((i) => i.order_id === orderId).sort((a, b) => a.seq - b.seq);
  let pool = state.payments.filter((p) => p.order_id === orderId).reduce((s, p) => s + p.amount, 0);
  return list.map((i) => {
    const paid = Math.max(0, Math.min(i.amount, pool));
    pool -= paid;
    const remaining = i.amount - paid;
    const late = remaining > 0 ? daysBetween(i.due_date, today) : 0;
    return { ...i, paid, remaining, overdue: remaining > 0 && late > 0, days_late: Math.max(0, late) };
  });
}

/** Total des créances clients : soldes restants des commandes non annulées (CMD-06) */
export function receivables(state: ShopState): { total: number; orders: { order_id: Id; balance: number }[] } {
  const orders = state.orders
    .filter((o) => o.status !== 'annulee' && o.status !== 'brouillon' && o.status !== 'retournee')
    .map((o) => ({ order_id: o.id, balance: orderTotals(state, o.id).balance }))
    .filter((x) => x.balance > 0);
  return { total: orders.reduce((s, x) => s + x.balance, 0), orders };
}

/* ------------------------------------------------------------------ */
/* Clients                                                             */
/* ------------------------------------------------------------------ */

export type ClientSegment = 'nouveau' | 'fidele' | 'inactif' | 'gros_panier' | 'vip' | 'echelonne_en_cours';

export const SEGMENT_LABELS: Record<ClientSegment, string> = {
  nouveau: 'Nouveau',
  fidele: 'Fidèle',
  inactif: 'Inactif',
  gros_panier: 'Gros panier',
  vip: 'VIP',
  echelonne_en_cours: 'Paiement échelonné en cours',
};

export interface ClientStats {
  client_id: Id;
  orders: number;
  delivered_orders: number;
  spent: number;
  average_basket: number;
  last_order_at: IsoDate | null;
  balance: number;
  segments: ClientSegment[];
}

export function clientStats(state: ShopState, now: IsoDate): ClientStats[] {
  const s = state.settings;
  const base = state.clients.map((c) => {
    const orders = state.orders.filter((o) => o.client_id === c.id && o.status !== 'brouillon' && o.status !== 'annulee');
    const delivered = orders.filter((o) => o.status === 'livree');
    const spent = delivered.reduce((sum, o) => sum + orderTotals(state, o.id).paid, 0);
    const last = orders.map((o) => o.created_at).sort().pop() ?? null;
    const balance = orders.filter((o) => o.status !== 'retournee').reduce((sum, o) => sum + Math.max(0, orderTotals(state, o.id).balance), 0);
    const hasInstallments = orders.some((o) => o.payment_mode === 'echelonne' && orderTotals(state, o.id).balance > 0);
    const segments: ClientSegment[] = [];
    if (daysBetween(c.created_at, now) <= 30 && delivered.length <= 1) segments.push('nouveau');
    if (delivered.length >= s.loyal_client_orders) segments.push('fidele');
    if (daysBetween(last ?? c.created_at, now) >= s.inactive_client_days) segments.push('inactif');
    const average = delivered.length ? Math.round(spent / delivered.length) : 0;
    if (average >= s.big_basket_amount) segments.push('gros_panier');
    if (hasInstallments) segments.push('echelonne_en_cours');
    return { client_id: c.id, orders: orders.length, delivered_orders: delivered.length, spent, average_basket: average, last_order_at: last, balance, segments };
  });
  // VIP : les meilleurs clients par montant dépensé (CLI-06)
  const ranked = [...base].filter((x) => x.spent > 0).sort((a, b) => b.spent - a.spent).slice(0, s.vip_count);
  for (const r of ranked) r.segments.push('vip');
  return base;
}

export function topClients(state: ShopState, now: IsoDate, limit = 10): (ClientStats & { client: Client })[] {
  return clientStats(state, now)
    .filter((x) => x.spent > 0)
    .sort((a, b) => b.spent - a.spent)
    .slice(0, limit)
    .map((x) => ({ ...x, client: state.clients.find((c) => c.id === x.client_id)! }));
}

/* ------------------------------------------------------------------ */
/* Livraisons                                                          */
/* ------------------------------------------------------------------ */

export interface Tour {
  courier_id: Id | null;
  carrier_name: string;
  day: Day | null;
  deliveries: Delivery[];
  cash_expected: number;
}

/** Tournées : livraisons regroupées par livreur et par jour (LIV-03) */
export function tours(state: ShopState): Tour[] {
  const map = new Map<string, Tour>();
  for (const d of state.deliveries) {
    if (d.status === 'annulee') continue;
    const k = `${d.courier_id ?? d.carrier_name}|${d.scheduled_date ?? ''}`;
    let t = map.get(k);
    if (!t) {
      t = { courier_id: d.courier_id, carrier_name: d.carrier_name, day: d.scheduled_date, deliveries: [], cash_expected: 0 };
      map.set(k, t);
    }
    t.deliveries.push(d);
    if (d.status !== 'livree' && d.status !== 'echec') {
      const order = state.orders.find((o) => o.id === d.order_id);
      if (order) t.cash_expected += Math.max(0, orderTotals(state, order.id).balance);
    }
  }
  return [...map.values()].sort((a, b) => (a.day ?? '').localeCompare(b.day ?? ''));
}

export interface CashReconciliation {
  courier_id: Id;
  day: Day;
  collected: number; // espèces déclarées encaissées sur les livraisons confirmées
  handed: number; // espèces remises à la boutique
  gap: number; // collected - handed (positif = le livreur doit encore)
  deliveries: number;
}

/** Rapprochement du soir entre espèces encaissées et remises (LIV-06) */
export function cashReconciliation(state: ShopState, day: Day): CashReconciliation[] {
  const map = new Map<Id, CashReconciliation>();
  const get = (courier_id: Id) => {
    let r = map.get(courier_id);
    if (!r) {
      r = { courier_id, day, collected: 0, handed: 0, gap: 0, deliveries: 0 };
      map.set(courier_id, r);
    }
    return r;
  };
  for (const d of state.deliveries) {
    if (d.status !== 'livree' || !d.courier_id || !d.delivered_at || toDay(d.delivered_at) !== day) continue;
    const r = get(d.courier_id);
    r.deliveries += 1;
    r.collected += state.payments
      .filter((p) => p.delivery_id === d.id && p.method === 'especes')
      .reduce((s, p) => s + p.amount, 0);
  }
  for (const h of state.cash_handovers) if (h.day === day) get(h.courier_id).handed += h.amount_handed;
  for (const r of map.values()) r.gap = r.collected - r.handed;
  return [...map.values()];
}

/* ------------------------------------------------------------------ */
/* Tableau de bord (PIL-01, version simple)                            */
/* ------------------------------------------------------------------ */

export interface Dashboard {
  sales_today: number;
  sales_month: number;
  margin_month: number | null;
  cash_in_today: number;
  cash_in_month: number;
  cash_by_method: Record<PaymentMethod, number>;
  stock_value: number | null;
  stock_units: number;
  pending_orders: number;
  receivables: number;
  active_reservations: number;
  deliveries_today: number;
  low_stock_articles: number;
}

/** Chiffre d'affaires = commandes livrées ET payées sur la période (indicateur du cahier) */
export function dashboard(state: ShopState, now: IsoDate): Dashboard {
  const today = toDay(now);
  const month = today.slice(0, 7);
  let sales_today = 0;
  let sales_month = 0;
  let margin_month: number | null = 0;
  for (const o of state.orders) {
    if (o.status !== 'livree' || !o.delivered_at) continue;
    if (paymentStatus(state, o.id) !== 'paye') continue;
    const t = orderTotals(state, o.id);
    const d = toDay(o.delivered_at);
    const amount = t.total - t.delivery_fee;
    if (d === today) sales_today += amount;
    if (d.startsWith(month)) {
      sales_month += amount;
      if (margin_month != null) margin_month = t.margin == null ? null : margin_month + t.margin;
    }
  }
  const cash_by_method: Record<PaymentMethod, number> = { especes: 0, orange_money: 0, mtn_momo: 0, moov_money: 0, wave: 0, virement: 0 };
  let cash_in_today = 0;
  let cash_in_month = 0;
  for (const p of state.payments) {
    const d = toDay(p.paid_at);
    if (d === today) cash_in_today += p.amount;
    if (d.startsWith(month)) {
      cash_in_month += p.amount;
      cash_by_method[p.method] += p.amount;
    }
  }
  const levels = stockLevels(state);
  return {
    sales_today,
    sales_month,
    margin_month,
    cash_in_today,
    cash_in_month,
    cash_by_method,
    stock_value: stockValue(state),
    stock_units: levels.reduce((s, l) => s + Math.max(0, l.on_hand), 0),
    pending_orders: state.orders.filter((o) => ['brouillon', 'confirmee', 'preparee', 'en_livraison'].includes(o.status)).length,
    receivables: receivables(state).total,
    active_reservations: state.reservations.filter((r) => r.status === 'active').length,
    deliveries_today: state.deliveries.filter((d) => d.scheduled_date === today && d.status !== 'annulee').length,
    low_stock_articles: state.articles.filter((a) => articleStock(state, a.id).below_threshold).length,
  };
}

/** Ventes des N derniers jours (pour le graphique du tableau de bord) */
export function salesByDay(state: ShopState, now: IsoDate, days = 30): { day: Day; amount: number }[] {
  const today = toDay(now);
  const out = Array.from({ length: days }, (_, i) => ({ day: addDays(today, i - days + 1), amount: 0 }));
  const idx = new Map(out.map((x, i) => [x.day, i]));
  for (const p of state.payments) {
    const i = idx.get(toDay(p.paid_at));
    if (i != null) out[i]!.amount += p.amount;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Notifications (NOT-01 à NOT-03)                                      */
/* ------------------------------------------------------------------ */

export type NotificationLevel = 'urgent' | 'a_traiter' | 'information';

export interface AppNotification {
  key: string; // stable : sert à mémoriser « lu » et « traité »
  level: NotificationLevel;
  kind: 'reservation_ancienne' | 'versement_retard' | 'stock_bas' | 'livraison_retard' | 'commande_a_preparer' | 'especes_a_remettre';
  title: string;
  body: string;
  roles: Role[];
  /** Si renseigné, la notification ne concerne que cette personne (vendeur, livreur) */
  user_id: Id | null;
  ref_type: 'reservation' | 'commande' | 'article' | 'livraison' | 'livreur';
  ref_id: Id;
  created_at: IsoDate;
}

export function computeNotifications(state: ShopState, now: IsoDate): AppNotification[] {
  const out: AppNotification[] = [];
  const today = toDay(now);
  const clientName = (id: Id) => state.clients.find((c) => c.id === id)?.name ?? 'Client';
  const variantLabel = (id: Id) => {
    const v = state.variants.find((x) => x.id === id);
    const a = v && state.articles.find((x) => x.id === v.article_id);
    return a ? `${a.name}${v && v.label ? ` (${v.label})` : ''}` : 'Article';
  };

  for (const r of state.reservations) {
    if (r.status !== 'active') continue;
    const age = daysBetween(r.created_at, now);
    if (age >= state.settings.reservation_alert_days) {
      out.push({
        key: `resa:${r.id}`,
        level: 'urgent',
        kind: 'reservation_ancienne',
        title: `Réservation de ${age} jours sans confirmation`,
        body: `${variantLabel(r.variant_id)} réservé pour ${clientName(r.client_id)}. Convertir en commande ou enregistrer le désistement.`,
        roles: ['gerant', 'vendeur'],
        user_id: r.seller_id,
        ref_type: 'reservation',
        ref_id: r.id,
        created_at: r.created_at,
      });
    }
  }

  for (const o of state.orders) {
    if (o.payment_mode !== 'echelonne' || o.status === 'annulee' || o.status === 'retournee') continue;
    for (const i of installmentStatuses(state, o.id, today)) {
      if (!i.overdue) continue;
      out.push({
        key: `versement:${i.id}`,
        level: i.days_late > 7 ? 'urgent' : 'a_traiter',
        kind: 'versement_retard',
        title: `Versement en retard de ${i.days_late} jour${i.days_late > 1 ? 's' : ''}`,
        body: `Commande ${o.number} de ${clientName(o.client_id)} : versement n°${i.seq} attendu le ${i.due_date.split('-').reverse().join('/')}.`,
        roles: ['gerant', 'vendeur'],
        user_id: o.seller_id,
        ref_type: 'commande',
        ref_id: o.id,
        created_at: `${i.due_date}T00:00:00.000Z`,
      });
    }
  }

  for (const a of state.articles) {
    const s = articleStock(state, a.id);
    if (s.on_hand === 0 && s.available <= 0 && a.alert_threshold === 0) continue;
    if (s.below_threshold) {
      out.push({
        key: `stock:${a.id}:${s.available}`,
        level: s.available <= 0 ? 'a_traiter' : 'information',
        kind: 'stock_bas',
        title: s.available <= 0 ? `${a.name} : plus de stock disponible` : `${a.name} : stock sous le seuil`,
        body: `${s.available} disponible(s), seuil d'alerte ${a.alert_threshold}.`,
        roles: ['gerant', 'stock'],
        user_id: null,
        ref_type: 'article',
        ref_id: a.id,
        created_at: now,
      });
    }
  }

  for (const d of state.deliveries) {
    if (!d.scheduled_date || ['livree', 'echec', 'annulee'].includes(d.status)) continue;
    if (d.scheduled_date < today) {
      const o = state.orders.find((x) => x.id === d.order_id);
      out.push({
        key: `livraison:${d.id}:${d.scheduled_date}`,
        level: 'urgent',
        kind: 'livraison_retard',
        title: 'Livraison en retard',
        body: `Commande ${o?.number ?? ''} prévue le ${d.scheduled_date.split('-').reverse().join('/')} pour ${o ? clientName(o.client_id) : ''}.`,
        roles: ['gerant', 'livreur', 'stock'],
        user_id: d.courier_id,
        ref_type: 'livraison',
        ref_id: d.id,
        created_at: `${d.scheduled_date}T00:00:00.000Z`,
      });
    }
  }

  for (const o of state.orders) {
    if (o.status !== 'confirmee') continue;
    out.push({
      key: `preparer:${o.id}`,
      level: 'a_traiter',
      kind: 'commande_a_preparer',
      title: `Commande ${o.number} à préparer`,
      body: `Client : ${clientName(o.client_id)}`,
      roles: ['gerant', 'stock'],
      user_id: null,
      ref_type: 'commande',
      ref_id: o.id,
      created_at: o.confirmed_at ?? o.created_at,
    });
  }

  for (const r of cashReconciliation(state, today)) {
    if (r.gap <= 0) continue;
    out.push({
      key: `especes:${r.courier_id}:${today}:${r.gap}`,
      level: 'a_traiter',
      kind: 'especes_a_remettre',
      title: 'Espèces à remettre',
      body: `${r.gap.toLocaleString('fr-FR')} FCFA encaissés aujourd'hui pas encore remis à la boutique.`,
      roles: ['gerant', 'livreur'],
      user_id: r.courier_id,
      ref_type: 'livreur',
      ref_id: r.courier_id,
      created_at: now,
    });
  }

  const order: Record<NotificationLevel, number> = { urgent: 0, a_traiter: 1, information: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level] || b.created_at.localeCompare(a.created_at));
}

/** Notifications pour un utilisateur donné, avec leur état lu / traité */
export function notificationsFor(state: ShopState, user: { id: Id; role: Role }, now: IsoDate) {
  const all = computeNotifications(state, now).filter(
    (n) => n.roles.includes(user.role) && (user.role === 'gerant' || n.user_id == null || n.user_id === user.id),
  );
  return all.map((n) => {
    const st = state.notification_states.find((s) => s.user_id === user.id && s.key === n.key);
    return { ...n, read: !!st?.read_at, done: !!st?.done_at };
  });
}

export function orderLabel(state: ShopState, order: Order): string {
  const c = state.clients.find((x) => x.id === order.client_id);
  return `${order.number} · ${c?.name ?? ''}`;
}
