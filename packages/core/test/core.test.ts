import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  articleStock,
  availableQty,
  buildSchedule,
  cashReconciliation,
  clientStats,
  computeNotifications,
  dashboard,
  DomainError,
  formatFCFA,
  installmentStatuses,
  normalizePhone,
  notificationsFor,
  orderTotals,
  paymentStatus,
  receiptText,
  reminderText,
  seedState,
  suggestedSalePrice,
  toDay,
  addDays,
  type Command,
  type ShopState,
  MemoryStore,
} from '../src';

const NOW = new Date('2026-12-21T12:00:00');
const nowIso = NOW.toISOString();

function as(state: ShopState, userId: string, cmd: Command, now = nowIso) {
  const u = state.profiles.find((p) => p.id === userId)!;
  return applyCommand(state, cmd, { user_id: u.id, role: u.role, now });
}

describe('formats et prix', () => {
  it('formate les montants en FCFA sans décimales', () => {
    expect(formatFCFA(12500)).toBe('12\u202f500 FCFA');
    expect(formatFCFA(-1500.4)).toBe('-1\u202f500 FCFA');
  });
  it('propose le prix coût × 2 arrondi à 100', () => {
    expect(suggestedSalePrice(9450, { price_coefficient: 2, price_rounding: 100 })).toBe(18900);
    expect(suggestedSalePrice(9475, { price_coefficient: 2, price_rounding: 100 })).toBe(19000);
    expect(suggestedSalePrice(1000, { price_coefficient: 2, price_rounding: 100 }, 2.5)).toBe(2500);
  });
  it('normalise les numéros ivoiriens', () => {
    expect(normalizePhone('07 07 11 22 33')).toBe('2250707112233');
    expect(normalizePhone('+225 0707112233')).toBe('2250707112233');
  });
});

describe('données de démonstration', () => {
  it('se construisent sans erreur et sont cohérentes', () => {
    const s = seedState(NOW);
    expect(s.orders.length).toBe(9);
    expect(s.orders.filter((o) => o.status === 'livree').length).toBe(6);
    for (const o of s.orders.filter((o) => o.status === 'livree')) expect(paymentStatus(s, o.id)).toBe('paye');
  });
});

describe('stock et réservations (STK-04)', () => {
  it('une réservation bloque le stock et le désistement le libère', () => {
    let s = seedState(NOW);
    const before = availableQty(s, 'art-3-v1');
    s = as(s, 'u-vendeur1', { type: 'reserve', id: 'rx', variant_id: 'art-3-v1', location_id: 'loc-depot', client_id: 'cli-1', qty: 2 });
    expect(availableQty(s, 'art-3-v1')).toBe(before - 2);
    expect(() => as(s, 'u-vendeur1', { type: 'cancel_reservation', reservation_id: 'rx', reason: '' })).toThrow(DomainError);
    s = as(s, 'u-vendeur1', { type: 'cancel_reservation', reservation_id: 'rx', reason: 'Le client a changé d’avis' });
    expect(availableQty(s, 'art-3-v1')).toBe(before);
  });
  it('refuse de réserver plus que le disponible', () => {
    const s = seedState(NOW);
    const avail = availableQty(s, 'art-2-v2');
    expect(() => as(s, 'u-vendeur1', { type: 'reserve', id: 'ry', variant_id: 'art-2-v2', location_id: 'loc-depot', client_id: 'cli-1', qty: avail + 1 })).toThrow(/Stock insuffisant/);
  });
  it('un vendeur ne peut pas annuler la réservation d’un autre', () => {
    const s = seedState(NOW);
    expect(() => as(s, 'u-vendeur1', { type: 'cancel_reservation', reservation_id: 'r1', reason: 'x' })).toThrow(/pas la vôtre/);
  });
  it('alerte après 7 jours de réservation', () => {
    const s = seedState(NOW);
    const n = computeNotifications(s, nowIso).filter((x) => x.kind === 'reservation_ancienne');
    expect(n.map((x) => x.ref_id)).toEqual(['r1']);
    expect(n[0]!.level).toBe('urgent');
  });
  it('un ajustement d’inventaire exige une justification et est journalisé', () => {
    let s = seedState(NOW);
    expect(() => as(s, 'u-stock', { type: 'stock_move', id: 'm1', variant_id: 'art-1-v1', location_id: 'loc-depot', qty: -1, kind: 'ajustement', note: '' })).toThrow(/Justifiez/);
    s = as(s, 'u-stock', { type: 'stock_move', id: 'm1', variant_id: 'art-1-v1', location_id: 'loc-depot', qty: -1, kind: 'ajustement', note: 'Article taché' });
    expect(s.audit_log.at(-1)!.action).toBe('stock_ajustement');
    // rejouer la même commande ne crée pas de doublon
    const again = as(s, 'u-stock', { type: 'stock_move', id: 'm1', variant_id: 'art-1-v1', location_id: 'loc-depot', qty: -1, kind: 'ajustement', note: 'Article taché' });
    expect(again.stock_movements.length).toBe(s.stock_movements.length);
  });
  it('un vendeur ne peut pas faire de mouvement de stock', () => {
    const s = seedState(NOW);
    expect(() => as(s, 'u-vendeur1', { type: 'stock_move', id: 'm2', variant_id: 'art-1-v1', location_id: 'loc-depot', qty: 5, kind: 'entree', note: '' })).toThrow(/droit/);
  });
  it('transfère du stock vers un emplacement', () => {
    let s = seedState(NOW);
    s = as(s, 'u-stock', { type: 'transfer_stock', id: 't1', variant_id: 'art-10-v1', from_location_id: 'loc-depot', to_location_id: 'loc-domicile', qty: 2, note: '' });
    expect(availableQty(s, 'art-10-v1', 'loc-domicile')).toBe(2);
  });
});

describe('commandes, paiements et retours (CMD)', () => {
  it('convertit une réservation en commande sans double comptage', () => {
    let s = seedState(NOW);
    const before = availableQty(s, 'art-5-v1');
    s = as(s, 'u-vendeur1', {
      type: 'create_order', id: 'oc', client_id: 'cli-4', channel: 'whatsapp', payment_mode: 'livraison',
      items: [{ id: 'oc-1', variant_id: 'art-5-v1', location_id: 'loc-depot', qty: 1 }], discount: 0, delivery_fee: 1500, notes: '', reservation_ids: ['r2'], confirm: true,
    });
    expect(availableQty(s, 'art-5-v1')).toBe(before);
    expect(s.reservations.find((r) => r.id === 'r2')!.status).toBe('convertie');
    expect(s.orders.find((o) => o.id === 'oc')!.number).toMatch(/^CMD-2026-\d{4}$/);
  });
  it('seul le gérant peut changer un prix ; le coût est figé à la vente', () => {
    const s = seedState(NOW);
    const cmd: Command = { type: 'create_order', id: 'op', client_id: 'cli-1', channel: 'whatsapp', payment_mode: 'comptant', items: [{ id: 'op-1', variant_id: 'art-10-v1', location_id: 'loc-depot', qty: 1, unit_price: 5000 }], discount: 0, delivery_fee: 0, notes: '', confirm: true };
    expect(() => as(s, 'u-vendeur1', cmd)).toThrow(/gérant/);
    const s2 = as(s, 'u-gerant', cmd);
    expect(orderTotals(s2, 'op').margin).toBe(1000);
    expect(s2.audit_log.some((a) => a.action === 'modification_prix')).toBe(true);
  });
  it('refuse un encaissement supérieur au solde et calcule le statut de paiement', () => {
    let s = seedState(NOW);
    const t = orderTotals(s, 'o9');
    expect(t.total).toBe(16000 - 1000 + 1500);
    expect(() => as(s, 'u-vendeur1', { type: 'record_payment', id: 'px', order_id: 'o9', amount: t.total + 1, method: 'wave', reference: '' })).toThrow(/dépasse/);
    s = as(s, 'u-vendeur1', { type: 'record_payment', id: 'px', order_id: 'o9', amount: 5000, method: 'wave', reference: '' });
    expect(paymentStatus(s, 'o9')).toBe('partiel');
    expect(() => as(s, 'u-vendeur2', { type: 'record_payment', id: 'py', order_id: 'o9', amount: 100, method: 'wave', reference: '' })).toThrow(/pas la vôtre/);
  });
  it("n'annule pas une commande déjà payée sans écriture inverse", () => {
    let s = seedState(NOW);
    s = as(s, 'u-vendeur1', { type: 'record_payment', id: 'pz', order_id: 'o9', amount: 5000, method: 'wave', reference: '' });
    expect(() => as(s, 'u-gerant', { type: 'set_order_status', order_id: 'o9', status: 'annulee', reason: 'Client injoignable' })).toThrow(/Remboursez/);
    expect(() => as(s, 'u-vendeur1', { type: 'reverse_payment', id: 'pz-r', payment_id: 'pz', reason: 'Erreur' })).toThrow(/droit/);
    s = as(s, 'u-gerant', { type: 'reverse_payment', id: 'pz-r', payment_id: 'pz', reason: 'Remboursement' });
    expect(s.payments.length).toBeGreaterThan(0);
    s = as(s, 'u-gerant', { type: 'set_order_status', order_id: 'o9', status: 'annulee', reason: 'Client injoignable' });
    expect(s.orders.find((o) => o.id === 'o9')!.status).toBe('annulee');
  });
  it('un retour remet en stock ou passe en perte', () => {
    let s = seedState(NOW);
    const stockBefore = articleStock(s, 'art-9').on_hand;
    s = as(s, 'u-gerant', { type: 'return_items', order_id: 'o4', items: [{ order_item_id: 'o4-i1', qty: 1 }], restock: true, note: 'Taille', movement_ids: ['mv1'] });
    expect(articleStock(s, 'art-9').on_hand).toBe(stockBefore + 1);
    expect(s.orders.find((o) => o.id === 'o4')!.status).toBe('retournee');
    let s2 = seedState(NOW);
    s2 = as(s2, 'u-gerant', { type: 'return_items', order_id: 'o4', items: [{ order_item_id: 'o4-i1', qty: 1 }], restock: false, note: 'Abîmé', movement_ids: ['mv1', 'mv2'] });
    expect(articleStock(s2, 'art-9').on_hand).toBe(stockBefore);
  });
});

describe('paiement échelonné (CMD-06)', () => {
  it('construit un échéancier dont la somme est exacte', () => {
    const sch = buildSchedule(30001, 3, '2026-12-01');
    expect(sch.map((x) => x.amount)).toEqual([10001, 10000, 10000]);
    expect(sch[2]!.due_date).toBe('2027-01-30');
  });
  it('détecte le versement en retard et prépare la relance', () => {
    const s = seedState(NOW);
    const st = installmentStatuses(s, 'o7', toDay(NOW));
    expect(st.map((x) => x.overdue)).toEqual([false, true, false]);
    expect(st[1]!.days_late).toBe(5);
    expect(reminderText(s, 'o7', toDay(NOW))).toContain('10\u202f000 FCFA restent à régler');
  });
  it('refuse un échéancier qui ne correspond pas au total', () => {
    const s = seedState(NOW);
    expect(() => as(s, 'u-vendeur1', {
      type: 'create_order', id: 'oe', client_id: 'cli-1', channel: 'whatsapp', payment_mode: 'echelonne', items: [{ id: 'oe-1', variant_id: 'art-10-v1', location_id: 'loc-depot', qty: 1 }], discount: 0, delivery_fee: 0, notes: '',
      installments: [{ id: 'e1', due_date: '2026-12-25', amount: 4000 }, { id: 'e2', due_date: '2027-01-25', amount: 4000 }], confirm: true,
    })).toThrow(/somme des versements/);
  });
});

describe('livraisons (LIV)', () => {
  it('le livreur confirme avec le code et encaisse ; le stock sort', () => {
    let s = seedState(NOW);
    const before = articleStock(s, 'art-6').on_hand;
    const balance = orderTotals(s, 'o8').balance;
    expect(() => as(s, 'u-livreur', { type: 'confirm_delivery', delivery_id: 'o8-d', code: '0000', cash_collected: balance, method: 'especes', payment_id: 'p8' })).toThrow(/code/);
    expect(() => as(s, 'u-livreur', { type: 'confirm_delivery', delivery_id: 'o8-d', code: '4821', cash_collected: balance - 1000, method: 'especes', payment_id: 'p8' })).toThrow(/doit encore/);
    s = as(s, 'u-livreur', { type: 'confirm_delivery', delivery_id: 'o8-d', code: '4821', cash_collected: balance, method: 'especes', payment_id: 'p8' });
    expect(s.orders.find((o) => o.id === 'o8')!.status).toBe('livree');
    expect(articleStock(s, 'art-6').on_hand).toBe(before - 1);
    const rec = cashReconciliation(s, toDay(NOW));
    expect(rec[0]).toMatchObject({ courier_id: 'u-livreur', collected: balance, handed: 0, gap: balance });
    expect(computeNotifications(s, nowIso).some((n) => n.kind === 'especes_a_remettre')).toBe(true);
    s = as(s, 'u-gerant', { type: 'cash_handover', id: 'h1', courier_id: 'u-livreur', day: toDay(NOW), amount: balance, note: '' });
    expect(cashReconciliation(s, toDay(NOW))[0]!.gap).toBe(0);
  });
  it('un échec remet la commande en préparation ; la livraison en retard est signalée', () => {
    let s = seedState(NOW);
    s = as(s, 'u-livreur', { type: 'fail_delivery', delivery_id: 'o8-d', reason: 'Client absent' });
    expect(s.orders.find((o) => o.id === 'o8')!.status).toBe('confirmee');
    const later = new Date(NOW);
    later.setDate(later.getDate() + 2);
    const s2 = seedState(NOW);
    expect(computeNotifications(s2, later.toISOString()).some((n) => n.kind === 'livraison_retard')).toBe(true);
  });
  it('un livreur ne confirme pas la livraison d’un autre', () => {
    let s = seedState(NOW);
    s.profiles.push({ id: 'u-livreur2', full_name: 'L2', phone: null, role: 'livreur', active: true });
    expect(() => as(s, 'u-livreur2', { type: 'confirm_delivery', delivery_id: 'o8-d', code: '4821', cash_collected: 0, method: 'especes', payment_id: 'p' })).toThrow(/pas la vôtre/);
  });
  it('la date de livraison prévue suit le calendrier', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('clients, tableau de bord, notifications', () => {
  it('segmente les clients et identifie les VIP', () => {
    const s = seedState(NOW);
    const st = clientStats(s, nowIso);
    const c1 = st.find((x) => x.client_id === 'cli-1')!;
    expect(c1.delivered_orders).toBe(3);
    expect(c1.segments).toContain('fidele');
    expect(c1.segments).toContain('vip');
    expect(st.find((x) => x.client_id === 'cli-5')!.segments).toContain('echelonne_en_cours');
  });
  it('calcule le tableau de bord', () => {
    const s = seedState(NOW);
    const d = dashboard(s, nowIso);
    expect(d.pending_orders).toBe(3);
    expect(d.receivables).toBe(orderTotals(s, 'o7').balance + orderTotals(s, 'o8').balance + orderTotals(s, 'o9').balance);
    expect(d.stock_value).toBeGreaterThan(0);
    expect(d.active_reservations).toBe(2);
  });
  it('masque aux vendeurs les notifications des autres', () => {
    const s = seedState(NOW);
    const v1 = notificationsFor(s, { id: 'u-vendeur1', role: 'vendeur' }, nowIso);
    expect(v1.some((n) => n.ref_id === 'r1')).toBe(false);
    const g = notificationsFor(s, { id: 'u-gerant', role: 'gerant' }, nowIso);
    expect(g.some((n) => n.ref_id === 'r1')).toBe(true);
  });
  it('génère un reçu lisible', () => {
    const s = seedState(NOW);
    const r = receiptText(s, 'o7');
    expect(r).toContain('Reçu CMD-2026-');
    expect(r).toContain('Reste à payer');
  });
});

describe('MemoryStore', () => {
  it('applique les commandes, persiste et notifie', async () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const store = new MemoryStore(seedState(NOW), 'u-gerant', { storage, key: 'k' }, () => NOW);
    let calls = 0;
    store.subscribe(() => calls++);
    await store.execute({ type: 'mark_notification', key: 'resa:r1', done: true });
    expect(calls).toBe(1);
    expect(JSON.parse(mem.get('k')!).notification_states.length).toBe(1);
    store.switchUser('u-vendeur1');
    await expect(store.execute({ type: 'update_settings', settings: { vip_count: 3 } })).rejects.toThrow(DomainError);
  });
});

describe('disponibilités fournies par le serveur (vendeurs)', () => {
  it('sont mises à jour par les réservations et les commandes', () => {
    let s = seedState(NOW);
    const full = availableQty(s, 'art-3-v1');
    s = { ...s, stock_snapshot: [{ variant_id: 'art-3-v1', location_id: 'loc-depot', on_hand: full, reserved: 0, committed: 0, available: full }], stock_movements: [], reservations: [] };
    s = as(s, 'u-vendeur1', { type: 'reserve', id: 'rs', variant_id: 'art-3-v1', location_id: 'loc-depot', client_id: 'cli-1', qty: 1 });
    expect(availableQty(s, 'art-3-v1')).toBe(full - 1);
    s = as(s, 'u-vendeur1', { type: 'create_order', id: 'os', client_id: 'cli-1', channel: 'whatsapp', payment_mode: 'livraison', items: [{ id: 'os-1', variant_id: 'art-3-v1', location_id: 'loc-depot', qty: 1 }], discount: 0, delivery_fee: 0, notes: '', reservation_ids: ['rs'], confirm: true });
    expect(availableQty(s, 'art-3-v1')).toBe(full - 1);
    expect(() => as(s, 'u-vendeur1', { type: 'reserve', id: 'rs2', variant_id: 'art-3-v1', location_id: 'loc-depot', client_id: 'cli-1', qty: full })).toThrow(/Stock insuffisant/);
  });
});

describe('protection des données (loi n° 2013-450)', () => {
  it('le gérant efface les données personnelles, les ventes restent', () => {
    let s = seedState(NOW);
    expect(() => as(s, 'u-vendeur1', { type: 'anonymize_client', client_id: 'cli-1' })).toThrow(/gérant/);
    s = as(s, 'u-gerant', { type: 'anonymize_client', client_id: 'cli-1' });
    const c = s.clients.find((x) => x.id === 'cli-1')!;
    expect([c.name, c.whatsapp, c.address]).toEqual(['Client anonymisé', '', '']);
    expect(s.orders.filter((o) => o.client_id === 'cli-1').length).toBe(3);
  });
});
