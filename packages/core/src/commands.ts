/**
 * Toutes les écritures passent par des « commandes » sérialisables.
 *  - En mode démonstration (et hors connexion sur mobile), `applyCommand` les applique localement.
 *  - En production, l'adaptateur Supabase les envoie aux fonctions SQL du même nom (supabase/migrations),
 *    qui appliquent les mêmes règles côté serveur.
 * Chaque commande porte des identifiants générés par le client : la rejouer ne crée pas de doublon.
 */
import { toDay } from './format';
import { can, type Capability } from './roles';
import { availableQty, canTransition, orderTotals, variantPrice } from './queries';
import type {
  Article,
  Channel,
  Client,
  Day,
  DeliveryZone,
  Id,
  IsoDate,
  Location,
  Lot,
  MovementKind,
  OrderStatus,
  PaymentMethod,
  PaymentMode,
  Profile,
  Role,
  Settings,
  ShopState,
  StockMovement,
  Variant,
} from './types';

export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainError';
  }
}

export interface CommandContext {
  user_id: Id;
  role: Role;
  now: IsoDate;
}

export type Command =
  | { type: 'upsert_article'; article: Omit<Article, 'created_at'> & { created_at?: IsoDate }; cost_price?: number | null; variants: Variant[] }
  | { type: 'stock_move'; id: Id; variant_id: Id; location_id: Id; qty: number; kind: MovementKind; note: string }
  | { type: 'transfer_stock'; id: Id; variant_id: Id; from_location_id: Id; to_location_id: Id; qty: number; note: string }
  | { type: 'upsert_client'; client: Omit<Client, 'created_at' | 'consent_at' | 'seller_id'> & { seller_id?: Id | null } }
  | { type: 'anonymize_client'; client_id: Id }
  | { type: 'reserve'; id: Id; variant_id: Id; location_id: Id; client_id: Id; qty: number }
  | { type: 'cancel_reservation'; reservation_id: Id; reason: string }
  | {
      type: 'create_order';
      id: Id;
      client_id: Id;
      channel: Channel;
      payment_mode: PaymentMode;
      items: { id: Id; variant_id: Id; location_id: Id; qty: number; unit_price?: number }[];
      discount: number;
      delivery_fee: number;
      notes: string;
      installments?: { id: Id; due_date: Day; amount: number }[];
      reservation_ids?: Id[];
      confirm: boolean;
    }
  | { type: 'set_order_status'; order_id: Id; status: OrderStatus; reason?: string }
  | { type: 'record_payment'; id: Id; order_id: Id; amount: number; method: PaymentMethod; reference: string; delivery_id?: Id | null }
  | { type: 'reverse_payment'; id: Id; payment_id: Id; reason: string }
  | { type: 'return_items'; order_id: Id; items: { order_item_id: Id; qty: number }[]; restock: boolean; note: string; movement_ids: Id[] }
  | {
      type: 'create_delivery';
      id: Id;
      order_id: Id;
      zone_id: Id | null;
      address: string;
      fee?: number;
      courier_id: Id | null;
      carrier_name: string;
      scheduled_date: Day | null;
      confirm_code: string;
    }
  | { type: 'update_delivery'; delivery_id: Id; courier_id: Id | null; carrier_name: string; scheduled_date: Day | null; status: 'a_planifier' | 'planifiee' | 'en_route' | 'annulee' }
  | { type: 'confirm_delivery'; delivery_id: Id; code?: string; photo_url?: string; cash_collected: number; method: PaymentMethod; payment_id: Id }
  | { type: 'fail_delivery'; delivery_id: Id; reason: string }
  | { type: 'cash_handover'; id: Id; courier_id: Id; day: Day; amount: number; note: string }
  | { type: 'mark_notification'; key: string; read?: boolean; done?: boolean }
  | { type: 'upsert_lot'; lot: Lot }
  | { type: 'upsert_zone'; zone: DeliveryZone }
  | { type: 'upsert_location'; location: Location }
  | { type: 'upsert_profile'; profile: Profile }
  | { type: 'update_settings'; settings: Partial<Settings> };

export type CommandType = Command['type'];

function require(ctx: CommandContext, cap: Capability) {
  if (!can(ctx.role, cap)) throw new DomainError("Vous n'avez pas le droit de faire cette action.");
}

function find<T extends { id: Id }>(list: T[], id: Id, what: string): T {
  const x = list.find((i) => i.id === id);
  if (!x) throw new DomainError(`${what} introuvable.`);
  return x;
}

function exists(list: { id: Id }[], id: Id) {
  return list.some((x) => x.id === id);
}

function audit(s: ShopState, ctx: CommandContext, action: string, entity: string, entity_id: Id | null, details: Record<string, unknown> = {}) {
  s.audit_log.push({ id: `${entity}:${entity_id}:${action}:${s.audit_log.length + 1}`, actor_id: ctx.user_id, action, entity, entity_id, details, created_at: ctx.now });
}

function nextOrderNumber(s: ShopState, now: IsoDate) {
  const year = now.slice(0, 4);
  const n = s.orders.filter((o) => o.number.startsWith(`CMD-${year}-`)).length + 1;
  return `CMD-${year}-${String(n).padStart(4, '0')}`;
}

function positiveInt(n: number, what: string) {
  if (!Number.isInteger(n) || n <= 0) throw new DomainError(`${what} doit être un nombre entier positif.`);
}

function ownOrderCheck(s: ShopState, ctx: CommandContext, orderId: Id) {
  const order = find(s.orders, orderId, 'Commande');
  if (ctx.role === 'vendeur' && order.seller_id !== ctx.user_id) throw new DomainError("Cette commande n'est pas la vôtre.");
  return order;
}

/** Tient à jour les disponibilités fournies par le serveur (vendeurs, livreurs, mode hors connexion). */
function snap(s: ShopState, variantId: Id, locationId: Id, delta: { on_hand?: number; reserved?: number; committed?: number }) {
  if (!s.stock_snapshot) return;
  let row = s.stock_snapshot.find((r) => r.variant_id === variantId && r.location_id === locationId);
  if (!row) {
    row = { variant_id: variantId, location_id: locationId, on_hand: 0, reserved: 0, committed: 0, available: 0 };
    s.stock_snapshot.push(row);
  }
  row.on_hand += delta.on_hand ?? 0;
  row.reserved += delta.reserved ?? 0;
  row.committed += delta.committed ?? 0;
  row.available = row.on_hand - row.reserved - row.committed;
}

function snapOrder(s: ShopState, orderId: Id, f: (qty: number) => { on_hand?: number; reserved?: number; committed?: number }) {
  for (const it of s.order_items.filter((i) => i.order_id === orderId)) snap(s, it.variant_id, it.location_id, f(it.qty - it.returned_qty));
}

function addSaleMovements(s: ShopState, ctx: CommandContext, orderId: Id) {
  for (const it of s.order_items.filter((i) => i.order_id === orderId)) {
    const id = `sortie:${it.id}`;
    if (exists(s.stock_movements, id)) continue;
    s.stock_movements.push({
      id,
      variant_id: it.variant_id,
      location_id: it.location_id,
      qty: -(it.qty - it.returned_qty),
      kind: 'sortie',
      ref_type: 'commande',
      ref_id: orderId,
      note: '',
      created_by: ctx.user_id,
      created_at: ctx.now,
    });
  }
}

/** Contrôle la disponibilité d'une liste de lignes, en cumulant les lignes d'une même variante. */
function checkAvailability(s: ShopState, lines: { variant_id: Id; location_id: Id; qty: number }[]) {
  const need = new Map<string, number>();
  for (const l of lines) need.set(`${l.variant_id}|${l.location_id}`, (need.get(`${l.variant_id}|${l.location_id}`) ?? 0) + l.qty);
  for (const [k, qty] of need) {
    const [variantId, locationId] = k.split('|') as [Id, Id];
    const available = availableQty(s, variantId, locationId);
    if (available < qty) {
      const v = s.variants.find((x) => x.id === variantId);
      const a = v && s.articles.find((x) => x.id === v.article_id);
      throw new DomainError(`Stock insuffisant pour ${a?.name ?? 'cet article'}${v?.label ? ` (${v.label})` : ''} : ${available} disponible(s), ${qty} demandé(s).`);
    }
  }
}

function setStatus(s: ShopState, ctx: CommandContext, orderId: Id, status: OrderStatus, reason = '') {
  const order = find(s.orders, orderId, 'Commande');
  if (order.status === status) return;
  if (!canTransition(order.status, status)) throw new DomainError(`Passage impossible de « ${order.status} » à « ${status} ».`);
  const wasCommitting = (['confirmee', 'preparee', 'en_livraison'] as OrderStatus[]).includes(order.status);
  if (status === 'confirmee') {
    checkAvailability(s, s.order_items.filter((i) => i.order_id === orderId));
    order.confirmed_at = ctx.now;
    snapOrder(s, orderId, (q) => ({ committed: q }));
  }
  if (status === 'annulee') {
    if (orderTotals(s, orderId).paid > 0) throw new DomainError("Annulation impossible : des paiements ont été encaissés. Remboursez-les d'abord (écriture inverse).");
    if (!reason.trim()) throw new DomainError("Indiquez le motif d'annulation.");
    order.cancel_reason = reason;
    if (wasCommitting) snapOrder(s, orderId, (q) => ({ committed: -q }));
    for (const d of s.deliveries) if (d.order_id === orderId && !['livree', 'echec'].includes(d.status)) d.status = 'annulee';
    audit(s, ctx, 'annulation_commande', 'commande', orderId, { motif: reason });
  }
  if (status === 'livree') {
    snapOrder(s, orderId, (q) => ({ committed: -q, on_hand: -q }));
    addSaleMovements(s, ctx, orderId);
    order.delivered_at = ctx.now;
  }
  order.status = status;
}

/** Applique une commande et renvoie un nouvel état. Lève DomainError si une règle est violée. */
export function applyCommand(state: ShopState, cmd: Command, ctx: CommandContext): ShopState {
  const s: ShopState = JSON.parse(JSON.stringify(state)) as ShopState; // copie profonde (compatible Hermes)
  switch (cmd.type) {
    case 'upsert_article': {
      require(ctx, 'gerer_articles');
      const prev = s.articles.find((a) => a.id === cmd.article.id);
      if (!cmd.article.name.trim()) throw new DomainError("Le nom de l'article est obligatoire.");
      if (cmd.article.sale_price < 0) throw new DomainError('Le prix de vente ne peut pas être négatif.');
      const article: Article = { ...cmd.article, created_at: prev?.created_at ?? cmd.article.created_at ?? ctx.now };
      if (prev) {
        if (prev.sale_price !== article.sale_price) audit(s, ctx, 'modification_prix', 'article', article.id, { avant: prev.sale_price, apres: article.sale_price });
        Object.assign(prev, article);
      } else s.articles.push(article);
      if (cmd.cost_price != null) {
        const c = s.article_costs.find((x) => x.article_id === article.id);
        if (c) c.cost_price = cmd.cost_price;
        else s.article_costs.push({ article_id: article.id, cost_price: cmd.cost_price });
      }
      for (const v of cmd.variants) {
        if (v.article_id !== article.id) throw new DomainError('Variante rattachée à un autre article.');
        const pv = s.variants.find((x) => x.id === v.id);
        if (pv) Object.assign(pv, v);
        else s.variants.push(v);
      }
      return s;
    }

    case 'stock_move': {
      require(ctx, 'mouvements_stock');
      if (exists(s.stock_movements, cmd.id)) return s;
      find(s.variants, cmd.variant_id, 'Variante');
      find(s.locations, cmd.location_id, 'Emplacement');
      if (!Number.isInteger(cmd.qty) || cmd.qty === 0) throw new DomainError('La quantité doit être un entier non nul.');
      const sign: Partial<Record<MovementKind, 1 | -1>> = { entree: 1, retour: 1, perte: -1, casse: -1, don: -1, sortie: -1 };
      const expected = sign[cmd.kind];
      if (expected && Math.sign(cmd.qty) !== expected) throw new DomainError(`Un mouvement « ${cmd.kind} » doit être ${expected > 0 ? 'positif' : 'négatif'}.`);
      if (cmd.kind === 'transfert') throw new DomainError('Utilisez le transfert entre emplacements.');
      if (cmd.qty < 0 && availableQty(s, cmd.variant_id, cmd.location_id) < -cmd.qty) throw new DomainError('Stock disponible insuffisant pour cette sortie.');
      if (cmd.kind === 'ajustement' && !cmd.note.trim()) throw new DomainError("Justifiez l'écart d'inventaire.");
      const m: StockMovement = { id: cmd.id, variant_id: cmd.variant_id, location_id: cmd.location_id, qty: cmd.qty, kind: cmd.kind, ref_type: cmd.kind === 'ajustement' ? 'inventaire' : cmd.kind === 'entree' ? 'reception' : null, ref_id: null, note: cmd.note, created_by: ctx.user_id, created_at: ctx.now };
      s.stock_movements.push(m);
      if (['ajustement', 'perte', 'casse', 'don'].includes(cmd.kind)) audit(s, ctx, `stock_${cmd.kind}`, 'variante', cmd.variant_id, { qty: cmd.qty, note: cmd.note });
      return s;
    }

    case 'transfer_stock': {
      require(ctx, 'mouvements_stock');
      if (exists(s.stock_movements, `${cmd.id}:out`)) return s;
      positiveInt(cmd.qty, 'La quantité');
      if (cmd.from_location_id === cmd.to_location_id) throw new DomainError('Choisissez deux emplacements différents.');
      find(s.locations, cmd.to_location_id, 'Emplacement');
      if (availableQty(s, cmd.variant_id, cmd.from_location_id) < cmd.qty) throw new DomainError('Stock disponible insuffisant pour ce transfert.');
      const base = { variant_id: cmd.variant_id, kind: 'transfert' as const, ref_type: null, ref_id: null, note: cmd.note, created_by: ctx.user_id, created_at: ctx.now };
      s.stock_movements.push({ ...base, id: `${cmd.id}:out`, location_id: cmd.from_location_id, qty: -cmd.qty });
      s.stock_movements.push({ ...base, id: `${cmd.id}:in`, location_id: cmd.to_location_id, qty: cmd.qty });
      return s;
    }

    case 'upsert_client': {
      require(ctx, 'gerer_clients');
      const c = cmd.client;
      if (!c.name.trim()) throw new DomainError('Le nom du client est obligatoire.');
      if (!c.whatsapp.trim() && !c.facebook.trim()) throw new DomainError('Indiquez au moins un numéro WhatsApp ou un profil Facebook.');
      const prev = s.clients.find((x) => x.id === c.id);
      if (prev) {
        if (ctx.role === 'vendeur' && prev.seller_id && prev.seller_id !== ctx.user_id) throw new DomainError("Ce client est suivi par un autre vendeur.");
        const consentChanged = prev.marketing_consent !== c.marketing_consent;
        Object.assign(prev, { ...c, seller_id: prev.seller_id, consent_at: consentChanged ? (c.marketing_consent ? ctx.now : null) : prev.consent_at });
      } else {
        s.clients.push({ ...c, seller_id: c.seller_id ?? (ctx.role === 'vendeur' ? ctx.user_id : null), consent_at: c.marketing_consent ? ctx.now : null, created_at: ctx.now });
      }
      return s;
    }

    case 'anonymize_client': {
      // Droit de suppression (loi n° 2013-450) : les données personnelles sont effacées,
      // les ventes restent pour la traçabilité, rattachées à un client anonyme.
      if (ctx.role !== 'gerant') throw new DomainError('Seul le gérant peut effacer les données d’un client.');
      const c = find(s.clients, cmd.client_id, 'Client');
      Object.assign(c, { name: 'Client anonymisé', whatsapp: '', facebook: '', commune: '', address: '', preferences: '', marketing_consent: false, consent_at: null });
      audit(s, ctx, 'anonymisation_client', 'client', c.id);
      return s;
    }

    case 'reserve': {
      require(ctx, 'reserver');
      if (exists(s.reservations, cmd.id)) return s;
      positiveInt(cmd.qty, 'La quantité');
      find(s.clients, cmd.client_id, 'Client');
      find(s.variants, cmd.variant_id, 'Variante');
      checkAvailability(s, [cmd]);
      s.reservations.push({ id: cmd.id, variant_id: cmd.variant_id, location_id: cmd.location_id, client_id: cmd.client_id, seller_id: ctx.user_id, qty: cmd.qty, status: 'active', reason: '', order_id: null, created_at: ctx.now, closed_at: null });
      snap(s, cmd.variant_id, cmd.location_id, { reserved: cmd.qty });
      return s;
    }

    case 'cancel_reservation': {
      require(ctx, 'reserver');
      const r = find(s.reservations, cmd.reservation_id, 'Réservation');
      if (ctx.role === 'vendeur' && r.seller_id !== ctx.user_id) throw new DomainError("Cette réservation n'est pas la vôtre.");
      if (r.status !== 'active') return s;
      if (!cmd.reason.trim()) throw new DomainError('Indiquez le motif du désistement.');
      r.status = 'desistement';
      r.reason = cmd.reason;
      r.closed_at = ctx.now;
      snap(s, r.variant_id, r.location_id, { reserved: -r.qty });
      return s;
    }

    case 'create_order': {
      require(ctx, 'gerer_commandes');
      if (exists(s.orders, cmd.id)) return s;
      find(s.clients, cmd.client_id, 'Client');
      if (cmd.items.length === 0) throw new DomainError('Ajoutez au moins un article.');
      if (cmd.discount < 0 || cmd.delivery_fee < 0) throw new DomainError('Remise et frais de livraison doivent être positifs.');
      // Les réservations converties libèrent leur stock au profit de la commande
      for (const rid of cmd.reservation_ids ?? []) {
        const r = find(s.reservations, rid, 'Réservation');
        if (r.status !== 'active') throw new DomainError('Cette réservation est déjà close.');
        if (r.client_id !== cmd.client_id) throw new DomainError("La réservation concerne un autre client.");
        r.status = 'convertie';
        r.order_id = cmd.id;
        r.closed_at = ctx.now;
        snap(s, r.variant_id, r.location_id, { reserved: -r.qty });
      }
      s.orders.push({
        id: cmd.id,
        number: nextOrderNumber(s, ctx.now),
        client_id: cmd.client_id,
        seller_id: ctx.user_id,
        channel: cmd.channel,
        status: 'brouillon',
        payment_mode: cmd.payment_mode,
        discount: cmd.discount,
        delivery_fee: cmd.delivery_fee,
        notes: cmd.notes,
        cancel_reason: '',
        created_at: ctx.now,
        confirmed_at: null,
        delivered_at: null,
      });
      for (const it of cmd.items) {
        positiveInt(it.qty, 'La quantité');
        const v = find(s.variants, it.variant_id, 'Variante');
        const catalogue = variantPrice(s, v);
        const unit_price = it.unit_price ?? catalogue;
        if (unit_price !== catalogue) {
          if (ctx.role !== 'gerant') throw new DomainError('Seul le gérant peut modifier le prix de vente. Utilisez une remise.');
          audit(s, ctx, 'modification_prix', 'commande', cmd.id, { variante: v.id, catalogue, applique: unit_price });
        }
        s.order_items.push({ id: it.id, order_id: cmd.id, variant_id: it.variant_id, location_id: it.location_id, qty: it.qty, unit_price, returned_qty: 0 });
        const cost = s.article_costs.find((c) => c.article_id === v.article_id);
        if (cost) s.order_item_costs.push({ order_item_id: it.id, unit_cost: cost.cost_price });
      }
      if (cmd.discount > 0) audit(s, ctx, 'remise', 'commande', cmd.id, { remise: cmd.discount });
      if (cmd.payment_mode === 'echelonne') {
        const list = cmd.installments ?? [];
        if (list.length < 2) throw new DomainError('Un paiement échelonné compte au moins deux versements.');
        const total = orderTotals(s, cmd.id).total;
        const sum = list.reduce((x, i) => x + i.amount, 0);
        if (sum !== total) throw new DomainError(`La somme des versements (${sum}) doit être égale au total de la commande (${total}).`);
        list.forEach((i, idx) => s.installments.push({ id: i.id, order_id: cmd.id, seq: idx + 1, due_date: i.due_date, amount: i.amount }));
      }
      if (cmd.confirm) setStatus(s, ctx, cmd.id, 'confirmee');
      return s;
    }

    case 'set_order_status': {
      if (!can(ctx.role, 'gerer_commandes') && !can(ctx.role, 'gerer_livraisons')) throw new DomainError("Vous n'avez pas le droit de faire cette action.");
      if (ctx.role === 'vendeur') ownOrderCheck(s, ctx, cmd.order_id);
      if (cmd.status === 'retournee') throw new DomainError('Utilisez la fonction retour pour enregistrer les articles rendus.');
      if (ctx.role === 'stock' && !['preparee', 'en_livraison'].includes(cmd.status)) throw new DomainError("Le gestionnaire de stock ne peut que préparer ou expédier.");
      setStatus(s, ctx, cmd.order_id, cmd.status, cmd.reason);
      return s;
    }

    case 'record_payment': {
      require(ctx, 'encaisser');
      if (exists(s.payments, cmd.id)) return s;
      const order = find(s.orders, cmd.order_id, 'Commande');
      if (ctx.role === 'vendeur' && order.seller_id !== ctx.user_id) throw new DomainError("Cette commande n'est pas la vôtre.");
      if (ctx.role === 'livreur') {
        const d = cmd.delivery_id ? s.deliveries.find((x) => x.id === cmd.delivery_id) : null;
        if (!d || d.courier_id !== ctx.user_id) throw new DomainError('Un livreur encaisse seulement sur ses livraisons.');
      }
      if (['brouillon', 'annulee', 'retournee'].includes(order.status)) throw new DomainError('Cette commande ne peut pas recevoir de paiement.');
      positiveInt(cmd.amount, 'Le montant');
      const balance = orderTotals(s, order.id).balance;
      if (cmd.amount > balance) throw new DomainError(`Le montant dépasse le solde restant (${balance} FCFA).`);
      s.payments.push({ id: cmd.id, order_id: order.id, amount: cmd.amount, method: cmd.method, reference: cmd.reference, delivery_id: cmd.delivery_id ?? null, received_by: ctx.user_id, paid_at: ctx.now, reverses_id: null });
      audit(s, ctx, 'encaissement', 'commande', order.id, { montant: cmd.amount, moyen: cmd.method });
      return s;
    }

    case 'reverse_payment': {
      require(ctx, 'annuler_paiement');
      if (exists(s.payments, cmd.id)) return s;
      const p = find(s.payments, cmd.payment_id, 'Paiement');
      if (p.reverses_id) throw new DomainError("On n'annule pas une écriture d'annulation.");
      if (s.payments.some((x) => x.reverses_id === p.id)) throw new DomainError('Ce paiement est déjà annulé.');
      if (!cmd.reason.trim()) throw new DomainError("Indiquez le motif de l'annulation.");
      s.payments.push({ ...p, id: cmd.id, amount: -p.amount, reference: cmd.reason, received_by: ctx.user_id, paid_at: ctx.now, reverses_id: p.id });
      audit(s, ctx, 'annulation_paiement', 'paiement', p.id, { montant: p.amount, motif: cmd.reason });
      return s;
    }

    case 'return_items': {
      require(ctx, 'gerer_commandes');
      const order = ownOrderCheck(s, ctx, cmd.order_id);
      if (order.status !== 'livree' && order.status !== 'en_livraison') throw new DomainError('Seule une commande livrée ou en livraison peut être retournée.');
      if (cmd.items.length === 0) throw new DomainError('Indiquez les articles retournés.');
      const wasDelivered = order.status === 'livree';
      let k = 0;
      for (const r of cmd.items) {
        const it = find(s.order_items, r.order_item_id, 'Ligne de commande');
        if (it.order_id !== order.id) throw new DomainError('Ligne hors de cette commande.');
        positiveInt(r.qty, 'La quantité retournée');
        if (r.qty > it.qty - it.returned_qty) throw new DomainError('Quantité retournée supérieure à la quantité vendue.');
        it.returned_qty += r.qty;
        if (wasDelivered) {
          const base = { variant_id: it.variant_id, location_id: it.location_id, ref_type: 'commande' as const, ref_id: order.id, note: cmd.note, created_by: ctx.user_id, created_at: ctx.now };
          s.stock_movements.push({ ...base, id: cmd.movement_ids[k++] ?? `retour:${it.id}:${it.returned_qty}`, qty: r.qty, kind: 'retour' });
          if (!cmd.restock) s.stock_movements.push({ ...base, id: cmd.movement_ids[k++] ?? `perte:${it.id}:${it.returned_qty}`, qty: -r.qty, kind: 'perte' });
        }
      }
      const allReturned = s.order_items.filter((i) => i.order_id === order.id).every((i) => i.returned_qty === i.qty);
      if (allReturned) {
        order.status = 'retournee';
        for (const d of s.deliveries) if (d.order_id === order.id && !['livree', 'echec'].includes(d.status)) d.status = 'echec';
      } else if (!wasDelivered) {
        // Retour partiel à la livraison : le reste est remis au client
        setStatus(s, ctx, order.id, 'livree');
      }
      audit(s, ctx, 'retour', 'commande', order.id, { articles: cmd.items, remise_en_stock: cmd.restock });
      return s;
    }

    case 'create_delivery': {
      require(ctx, 'gerer_livraisons');
      if (exists(s.deliveries, cmd.id)) return s;
      const order = find(s.orders, cmd.order_id, 'Commande');
      if (['brouillon', 'annulee', 'livree', 'retournee'].includes(order.status)) throw new DomainError('Confirmez la commande avant de créer la livraison.');
      if (s.deliveries.some((d) => d.order_id === order.id && !['echec', 'annulee'].includes(d.status))) throw new DomainError('Cette commande a déjà une livraison en cours.');
      const zone = cmd.zone_id ? find(s.delivery_zones, cmd.zone_id, 'Zone') : null;
      const fee = cmd.fee ?? zone?.fee ?? 0;
      s.deliveries.push({ id: cmd.id, order_id: order.id, zone_id: cmd.zone_id, address: cmd.address, fee, courier_id: cmd.courier_id, carrier_name: cmd.carrier_name, scheduled_date: cmd.scheduled_date, status: cmd.courier_id || cmd.carrier_name ? 'planifiee' : 'a_planifier', confirm_code: cmd.confirm_code, proof_photo_url: '', cash_collected: 0, failure_reason: '', delivered_at: null, created_at: ctx.now });
      if (order.delivery_fee !== fee && order.payment_mode !== 'echelonne' && orderTotals(s, order.id).paid === 0) order.delivery_fee = fee;
      return s;
    }

    case 'update_delivery': {
      const d = find(s.deliveries, cmd.delivery_id, 'Livraison');
      if (ctx.role === 'livreur') {
        if (d.courier_id !== ctx.user_id || cmd.status !== 'en_route') throw new DomainError("Vous ne pouvez que démarrer vos propres livraisons.");
      } else require(ctx, 'gerer_livraisons');
      if (['livree', 'echec', 'annulee'].includes(d.status)) throw new DomainError('Cette livraison est close.');
      d.courier_id = ctx.role === 'livreur' ? d.courier_id : cmd.courier_id;
      d.carrier_name = ctx.role === 'livreur' ? d.carrier_name : cmd.carrier_name;
      d.scheduled_date = ctx.role === 'livreur' ? d.scheduled_date : cmd.scheduled_date;
      d.status = cmd.status;
      if (cmd.status === 'en_route') {
        const order = find(s.orders, d.order_id, 'Commande');
        if (order.status === 'confirmee' || order.status === 'preparee') order.status = 'en_livraison';
      }
      return s;
    }

    case 'confirm_delivery': {
      require(ctx, 'livrer');
      const d = find(s.deliveries, cmd.delivery_id, 'Livraison');
      if (ctx.role === 'livreur' && d.courier_id !== ctx.user_id) throw new DomainError("Cette livraison n'est pas la vôtre.");
      if (d.status === 'livree') return s;
      if (['echec', 'annulee'].includes(d.status)) throw new DomainError('Cette livraison est close.');
      const codeOk = !!d.confirm_code && cmd.code?.trim() === d.confirm_code;
      if (!codeOk && !cmd.photo_url) throw new DomainError('Saisissez le code donné par le client ou ajoutez une photo de la remise.');
      if (!Number.isInteger(cmd.cash_collected) || cmd.cash_collected < 0) throw new DomainError('Montant encaissé invalide.');
      const order = find(s.orders, d.order_id, 'Commande');
      const balance = orderTotals(s, order.id).balance;
      if (cmd.cash_collected > balance) throw new DomainError(`Le montant encaissé dépasse le solde dû (${balance} FCFA).`);
      if (order.payment_mode !== 'echelonne' && cmd.cash_collected < balance) throw new DomainError(`Le client doit encore ${balance} FCFA. Encaissez le solde ou signalez un échec.`);
      if (cmd.cash_collected > 0) {
        s.payments.push({ id: cmd.payment_id, order_id: order.id, amount: cmd.cash_collected, method: cmd.method, reference: 'Encaissement à la livraison', delivery_id: d.id, received_by: ctx.user_id, paid_at: ctx.now, reverses_id: null });
      }
      d.status = 'livree';
      d.cash_collected = cmd.cash_collected;
      d.proof_photo_url = cmd.photo_url ?? '';
      d.delivered_at = ctx.now;
      if (order.status !== 'livree') {
        if (order.status === 'confirmee' || order.status === 'preparee') order.status = 'en_livraison';
        setStatus(s, ctx, order.id, 'livree');
      }
      return s;
    }

    case 'fail_delivery': {
      require(ctx, 'livrer');
      const d = find(s.deliveries, cmd.delivery_id, 'Livraison');
      if (ctx.role === 'livreur' && d.courier_id !== ctx.user_id) throw new DomainError("Cette livraison n'est pas la vôtre.");
      if (!cmd.reason.trim()) throw new DomainError("Indiquez la raison de l'échec.");
      if (['livree', 'annulee'].includes(d.status)) throw new DomainError('Cette livraison est close.');
      d.status = 'echec';
      d.failure_reason = cmd.reason;
      const order = find(s.orders, d.order_id, 'Commande');
      if (order.status === 'en_livraison') order.status = 'preparee';
      return s;
    }

    case 'cash_handover': {
      require(ctx, 'rapprocher_especes');
      if (exists(s.cash_handovers, cmd.id)) return s;
      positiveInt(cmd.amount, 'Le montant');
      s.cash_handovers.push({ id: cmd.id, courier_id: cmd.courier_id, day: cmd.day, amount_handed: cmd.amount, received_by: ctx.user_id, note: cmd.note, created_at: ctx.now });
      audit(s, ctx, 'remise_especes', 'livreur', cmd.courier_id, { montant: cmd.amount, jour: cmd.day });
      return s;
    }

    case 'mark_notification': {
      let st = s.notification_states.find((x) => x.user_id === ctx.user_id && x.key === cmd.key);
      if (!st) {
        st = { user_id: ctx.user_id, key: cmd.key, read_at: null, done_at: null };
        s.notification_states.push(st);
      }
      if (cmd.read) st.read_at ??= ctx.now;
      if (cmd.done) {
        st.done_at ??= ctx.now;
        st.read_at ??= ctx.now;
      }
      return s;
    }

    case 'upsert_lot': {
      require(ctx, 'gerer_articles');
      if (!cmd.lot.code.trim()) throw new DomainError('Le code du lot est obligatoire.');
      if (s.lots.some((l) => l.code === cmd.lot.code && l.id !== cmd.lot.id)) throw new DomainError('Ce code de lot existe déjà.');
      const prev = s.lots.find((l) => l.id === cmd.lot.id);
      if (prev) Object.assign(prev, cmd.lot);
      else s.lots.push(cmd.lot);
      return s;
    }

    case 'upsert_zone': {
      require(ctx, 'gerer_parametres');
      const prev = s.delivery_zones.find((z) => z.id === cmd.zone.id);
      if (prev) Object.assign(prev, cmd.zone);
      else s.delivery_zones.push(cmd.zone);
      return s;
    }

    case 'upsert_location': {
      require(ctx, 'gerer_parametres');
      const prev = s.locations.find((z) => z.id === cmd.location.id);
      if (prev) Object.assign(prev, cmd.location);
      else s.locations.push(cmd.location);
      return s;
    }

    case 'upsert_profile': {
      require(ctx, 'gerer_utilisateurs');
      if (cmd.profile.id === ctx.user_id && cmd.profile.role !== 'gerant') throw new DomainError('Vous ne pouvez pas retirer votre propre rôle de gérant.');
      const prev = s.profiles.find((p) => p.id === cmd.profile.id);
      if (prev) {
        if (prev.role !== cmd.profile.role) audit(s, ctx, 'changement_role', 'utilisateur', prev.id, { avant: prev.role, apres: cmd.profile.role });
        Object.assign(prev, cmd.profile);
      } else s.profiles.push(cmd.profile);
      return s;
    }

    case 'update_settings': {
      require(ctx, 'gerer_parametres');
      s.settings = { ...s.settings, ...cmd.settings };
      audit(s, ctx, 'parametres', 'parametres', null, cmd.settings as Record<string, unknown>);
      return s;
    }
  }
}

export function todayOf(ctx: CommandContext): Day {
  return toDay(ctx.now);
}
