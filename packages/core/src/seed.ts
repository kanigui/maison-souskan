/**
 * Données de démonstration (fictives). Elles sont créées en rejouant de vraies commandes métier,
 * ce qui garantit qu'elles respectent les mêmes règles que la production.
 */
import { applyCommand, type Command, type CommandContext } from './commands';
import { addDays, toDay } from './format';
import { emptyState, type Profile, type ShopState } from './types';

export const DEMO_USERS: Profile[] = [
  { id: 'u-gerant', full_name: 'Gérant (démo)', phone: '0700000001', role: 'gerant', active: true },
  { id: 'u-associe', full_name: 'Associé (démo)', phone: '0700000002', role: 'associe', active: true },
  { id: 'u-stock', full_name: 'Gestionnaire de stock (démo)', phone: '0700000003', role: 'stock', active: true },
  { id: 'u-vendeur1', full_name: 'Vendeuse Awa (démo)', phone: '0700000004', role: 'vendeur', active: true },
  { id: 'u-vendeur2', full_name: 'Vendeur Koffi (démo)', phone: '0700000005', role: 'vendeur', active: true },
  { id: 'u-livreur', full_name: 'Livreur Moussa (démo)', phone: '0700000006', role: 'livreur', active: true },
];

export const ABIDJAN_ZONES: [string, number][] = [
  ['Cocody', 1500],
  ['Plateau', 1500],
  ['Marcory', 1500],
  ['Treichville', 1500],
  ['Adjamé', 1500],
  ['Koumassi', 2000],
  ['Yopougon', 2000],
  ['Abobo', 2000],
  ['Port-Bouët', 2000],
  ['Attécoubé', 2000],
  ['Bingerville', 2500],
  ['Anyama', 2500],
  ['Songon', 3000],
];

export const INTERIOR_ZONES: [string, number][] = [
  ['Grand-Bassam', 3000],
  ['Yamoussoukro', 4000],
  ['Bouaké', 5000],
  ['San-Pédro', 5000],
  ['Daloa', 5000],
  ['Korhogo', 6000],
];

const ARTICLES: { code: string; name: string; category: string; cost: number; price: number; sizes: string[]; color: string; qty: number }[] = [
  { code: 'ROB-001', name: 'Robe longue wax', category: 'Prêt-à-porter', cost: 9500, price: 19000, sizes: ['S', 'M', 'L'], color: 'Bleu', qty: 3 },
  { code: 'ROB-002', name: 'Robe cocktail satin', category: 'Prêt-à-porter', cost: 14000, price: 28000, sizes: ['M', 'L'], color: 'Noir', qty: 2 },
  { code: 'CHE-001', name: 'Chemise lin homme', category: 'Prêt-à-porter', cost: 7000, price: 14000, sizes: ['M', 'L', 'XL'], color: 'Blanc', qty: 4 },
  { code: 'JEA-001', name: 'Jean slim femme', category: 'Prêt-à-porter', cost: 8000, price: 16000, sizes: ['36', '38', '40'], color: 'Brut', qty: 3 },
  { code: 'CHA-001', name: 'Escarpins vernis', category: 'Chaussures', cost: 12000, price: 25000, sizes: ['37', '38', '39'], color: 'Nude', qty: 2 },
  { code: 'CHA-002', name: 'Baskets blanches', category: 'Chaussures', cost: 15000, price: 30000, sizes: ['40', '42', '44'], color: 'Blanc', qty: 2 },
  { code: 'SAC-001', name: 'Sac à main cuir', category: 'Sacs', cost: 18000, price: 36000, sizes: [''], color: 'Camel', qty: 3 },
  { code: 'SAC-002', name: 'Pochette de soirée', category: 'Sacs', cost: 6000, price: 12000, sizes: [''], color: 'Doré', qty: 5 },
  { code: 'ACC-001', name: 'Montre dorée', category: 'Accessoires', cost: 10000, price: 20000, sizes: [''], color: 'Doré', qty: 4 },
  { code: 'ACC-002', name: 'Lunettes de soleil', category: 'Accessoires', cost: 4000, price: 9000, sizes: [''], color: 'Écaille', qty: 6 },
];

const CLIENTS = [
  ['Aminata K.', '0707112233', 'Cocody', 'Angré 8e tranche'],
  ['Fatou D.', '0505223344', 'Yopougon', 'Niangon Sud'],
  ['Mariam T.', '0101334455', 'Marcory', 'Zone 4'],
  ['Christelle A.', '0707445566', 'Plateau', 'Rue du Commerce'],
  ['Inès B.', '0505556677', 'Koumassi', 'Remblais'],
  ['Serge Y.', '0101667788', 'Abobo', 'Gare'],
] as const;

export function seedState(now: Date = new Date()): ShopState {
  let s = emptyState({ shop_whatsapp: '2250700000000' });
  s.profiles = DEMO_USERS.map((u) => ({ ...u }));
  const today = toDay(now);
  const at = (daysAgo: number, hour = 10) => {
    const d = new Date(now);
    d.setDate(d.getDate() - daysAgo);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
  };
  const run = (cmd: Command, user = 'u-gerant', when = at(0)) => {
    const u = s.profiles.find((p) => p.id === user)!;
    const ctx: CommandContext = { user_id: u.id, role: u.role, now: when };
    s = applyCommand(s, cmd, ctx);
  };

  s.lots.push({ id: 'lot-2026-03', code: 'LOT-2026-03', label: 'Lot de novembre (France)', opened_at: at(45) });
  run({ type: 'upsert_location', location: { id: 'loc-depot', name: 'Dépôt principal', kind: 'depot', seller_id: null } });
  run({ type: 'upsert_location', location: { id: 'loc-domicile', name: 'Domicile', kind: 'domicile', seller_id: null } });
  [...ABIDJAN_ZONES.map((z) => [...z, 'abidjan'] as const), ...INTERIOR_ZONES.map((z) => [...z, 'interieur'] as const)].forEach(([name, fee, area], i) =>
    run({ type: 'upsert_zone', zone: { id: `zone-${i + 1}`, name, fee, area } }),
  );

  ARTICLES.forEach((a, i) => {
    const id = `art-${i + 1}`;
    run(
      {
        type: 'upsert_article',
        article: { id, code: a.code, name: a.name, category: a.category, description: '', lot_id: 'lot-2026-03', sale_price: a.price, alert_threshold: 1, photos: [], published: true },
        cost_price: a.cost,
        variants: a.sizes.map((size, k) => ({ id: `${id}-v${k + 1}`, article_id: id, label: [size, a.color].filter(Boolean).join(' / '), size: size || null, color: a.color, sku: `${a.code}-${size || 'U'}`, sale_price: null })),
      },
      'u-gerant',
      at(40),
    );
    a.sizes.forEach((_, k) => run({ type: 'stock_move', id: `rec-${id}-${k}`, variant_id: `${id}-v${k + 1}`, location_id: 'loc-depot', qty: a.qty, kind: 'entree', note: 'Réception LOT-2026-03' }, 'u-stock', at(38)));
  });

  CLIENTS.forEach(([name, whatsapp, commune, address], i) =>
    run(
      { type: 'upsert_client', client: { id: `cli-${i + 1}`, name, whatsapp, facebook: '', commune, address, preferences: '', marketing_consent: i % 2 === 0 } },
      i % 2 ? 'u-vendeur2' : 'u-vendeur1',
      at(35 - i),
    ),
  );

  // Commandes livrées et payées
  const sold: [string, string, string, number, 'u-vendeur1' | 'u-vendeur2', 'orange_money' | 'wave' | 'especes'][] = [
    ['o1', 'cli-1', 'art-1-v2', 30, 'u-vendeur1', 'orange_money'],
    ['o2', 'cli-2', 'art-7-v1', 20, 'u-vendeur2', 'wave'],
    ['o3', 'cli-1', 'art-5-v2', 12, 'u-vendeur1', 'especes'],
    ['o4', 'cli-3', 'art-9-v1', 6, 'u-vendeur1', 'orange_money'],
    ['o5', 'cli-4', 'art-3-v2', 2, 'u-vendeur2', 'wave'],
    ['o6', 'cli-1', 'art-8-v1', 1, 'u-vendeur1', 'especes'],
  ];
  for (const [oid, client, variant, daysAgo, seller, method] of sold) {
    run({ type: 'create_order', id: oid, client_id: client, channel: 'whatsapp', payment_mode: 'comptant', items: [{ id: `${oid}-i1`, variant_id: variant, location_id: 'loc-depot', qty: 1 }], discount: 0, delivery_fee: 1500, notes: '', confirm: true }, seller, at(daysAgo, 9));
    run({ type: 'create_delivery', id: `${oid}-d`, order_id: oid, zone_id: 'zone-1', address: '', courier_id: 'u-livreur', carrier_name: '', scheduled_date: toDay(at(daysAgo)), confirm_code: '1234' }, 'u-gerant', at(daysAgo, 10));
    if (method === 'especes') {
      run({ type: 'confirm_delivery', delivery_id: `${oid}-d`, code: '1234', cash_collected: s.orders.find((o) => o.id === oid) ? totalOf(s, oid) : 0, method: 'especes', payment_id: `${oid}-p` }, 'u-livreur', at(daysAgo, 15));
    } else {
      run({ type: 'record_payment', id: `${oid}-p`, order_id: oid, amount: totalOf(s, oid), method, reference: 'MM-' + oid }, seller, at(daysAgo, 11));
      run({ type: 'confirm_delivery', delivery_id: `${oid}-d`, code: '1234', cash_collected: 0, method: 'especes', payment_id: `${oid}-p0` }, 'u-livreur', at(daysAgo, 15));
    }
  }
  run({ type: 'cash_handover', id: 'h-o3', courier_id: 'u-livreur', day: toDay(at(12)), amount: totalOf(s, 'o3'), note: '' }, 'u-gerant', at(12, 19));

  // Paiement échelonné en cours, avec un versement en retard
  run(
    {
      type: 'create_order',
      id: 'o7',
      client_id: 'cli-5',
      channel: 'facebook',
      payment_mode: 'echelonne',
      items: [{ id: 'o7-i1', variant_id: 'art-2-v1', location_id: 'loc-depot', qty: 1 }],
      discount: 0,
      delivery_fee: 2000,
      notes: 'Paiement en 3 fois',
      installments: [
        { id: 'o7-e1', due_date: addDays(today, -25), amount: 10000 },
        { id: 'o7-e2', due_date: addDays(today, -5), amount: 10000 },
        { id: 'o7-e3', due_date: addDays(today, 10), amount: 10000 },
      ],
      confirm: true,
    },
    'u-vendeur2',
    at(26),
  );
  run({ type: 'record_payment', id: 'o7-p1', order_id: 'o7', amount: 10000, method: 'mtn_momo', reference: '' }, 'u-vendeur2', at(25));

  // Commande confirmée à préparer et à livrer aujourd'hui
  run({ type: 'create_order', id: 'o8', client_id: 'cli-6', channel: 'whatsapp', payment_mode: 'livraison', items: [{ id: 'o8-i1', variant_id: 'art-6-v2', location_id: 'loc-depot', qty: 1 }, { id: 'o8-i2', variant_id: 'art-10-v1', location_id: 'loc-depot', qty: 1 }], discount: 0, delivery_fee: 2000, notes: '', confirm: true }, 'u-vendeur2', at(1));
  run({ type: 'create_delivery', id: 'o8-d', order_id: 'o8', zone_id: 'zone-8', address: 'Abobo Gare, près de la pharmacie', courier_id: 'u-livreur', carrier_name: '', scheduled_date: today, confirm_code: '4821' }, 'u-gerant', at(0, 8));
  run({ type: 'create_order', id: 'o9', client_id: 'cli-3', channel: 'whatsapp', payment_mode: 'livraison', items: [{ id: 'o9-i1', variant_id: 'art-4-v2', location_id: 'loc-depot', qty: 1 }], discount: 1000, delivery_fee: 1500, notes: 'Appeler avant de passer', confirm: true }, 'u-vendeur1', at(0, 9));

  // Réservations : une récente, une de plus de 7 jours
  run({ type: 'reserve', id: 'r1', variant_id: 'art-1-v1', location_id: 'loc-depot', client_id: 'cli-2', qty: 1 }, 'u-vendeur2', at(9));
  run({ type: 'reserve', id: 'r2', variant_id: 'art-5-v1', location_id: 'loc-depot', client_id: 'cli-4', qty: 1 }, 'u-vendeur1', at(2));

  s.audit_log = s.audit_log.slice(-20);
  return s;
}

function totalOf(s: ShopState, orderId: string): number {
  const items = s.order_items.filter((i) => i.order_id === orderId).reduce((x, i) => x + i.unit_price * i.qty, 0);
  const o = s.orders.find((x) => x.id === orderId)!;
  return items - o.discount + o.delivery_fee;
}
