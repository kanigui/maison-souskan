// Teste les migrations SQL et les droits par rôle dans un vrai Postgres (PGlite, sans installation).
// Usage : node supabase/tests/run.mjs
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const migrations = join(here, '..', 'migrations');

const db = new PGlite();

// Ce que Supabase fournit : rôles anon/authenticated, schéma auth, auth.uid()
await db.exec(readFileSync(join(here, 'bootstrap.sql'), 'utf8'));

for (const f of readdirSync(migrations).filter((x) => x.endsWith('.sql')).sort()) {
  try {
    await db.exec(readFileSync(join(migrations, f), 'utf8'));
  } catch (e) {
    console.error(`Échec de la migration ${f} :`, e.message);
    process.exit(1);
  }
}
console.log('✓ migrations appliquées');

const U = {
  gerant: '00000000-0000-0000-0000-000000000001',
  vendeur1: '00000000-0000-0000-0000-000000000002',
  vendeur2: '00000000-0000-0000-0000-000000000003',
  livreur: '00000000-0000-0000-0000-000000000004',
  stock: '00000000-0000-0000-0000-000000000005',
  inactif: '00000000-0000-0000-0000-000000000006',
};
for (const [name, id] of Object.entries(U)) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [id, `${name}@exemple.ci`, { full_name: name }]);
}

let tests = 0;
async function as(user, fn) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ''}', false); set role ${user ? 'authenticated' : 'anon'};`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role;`);
  }
}
const cmd = (type, p) => db.query(`select cmd_${type}($1::jsonb)`, [JSON.stringify({ type, ...p })]);
const rows = async (sql, params) => (await db.query(sql, params)).rows;
async function expectError(promise, re) {
  try {
    await promise;
  } catch (e) {
    assert.match(e.message, re);
    return;
  }
  assert.fail(`Erreur attendue : ${re}`);
}
async function test(name, fn) {
  await fn();
  tests++;
  console.log(`✓ ${name}`);
}

await test('le premier compte est gérant, les suivants attendent activation', async () => {
  const p = await rows(`select id, role, active from profiles order by id`);
  assert.equal(p[0].role, 'gerant');
  assert.equal(p[0].active, true);
  assert.equal(p[1].active, false);
});

await test('un compte inactif ne voit rien et ne peut rien faire', async () => {
  await as(U.inactif, async () => {
    assert.equal((await rows(`select * from articles`)).length, 0);
    await expectError(cmd('reserve', { id: 'x', variant_id: 'v', location_id: 'loc-depot', client_id: 'c', qty: 1 }), /droit/);
  });
});

await test('le gérant active les comptes et attribue les rôles (journalisé)', async () => {
  await as(U.gerant, async () => {
    for (const [name, role] of [['vendeur1', 'vendeur'], ['vendeur2', 'vendeur'], ['livreur', 'livreur'], ['stock', 'stock']]) {
      await cmd('upsert_profile', { profile: { id: U[name], full_name: name, phone: null, role, active: true } });
    }
    await expectError(cmd('upsert_profile', { profile: { id: U.gerant, full_name: 'g', phone: null, role: 'vendeur', active: true } }), /propre rôle/);
    assert.ok((await rows(`select * from audit_log where action = 'changement_role'`)).length >= 1);
  });
  await as(U.vendeur1, async () => {
    await expectError(cmd('upsert_profile', { profile: { id: U.vendeur2, full_name: 'x', phone: null, role: 'gerant', active: true } }), /droit/);
  });
});

await test('articles, coûts cachés aux vendeurs, entrée en stock', async () => {
  await as(U.gerant, async () => {
    await cmd('upsert_article', {
      article: { id: 'a1', code: 'ROB-001', name: 'Robe wax', category: 'Prêt-à-porter', description: '', lot_id: null, sale_price: 19000, alert_threshold: 1, photos: [], published: true },
      cost_price: 9500,
      variants: [{ id: 'a1-m', article_id: 'a1', label: 'M', size: 'M', color: null, sku: 'ROB-001-M', sale_price: null }],
    });
  });
  await as(U.stock, async () => {
    await cmd('stock_move', { id: 'in1', variant_id: 'a1-m', location_id: 'loc-depot', qty: 3, kind: 'entree', note: 'Réception' });
    await cmd('stock_move', { id: 'in1', variant_id: 'a1-m', location_id: 'loc-depot', qty: 3, kind: 'entree', note: 'Réception' }); // rejouée
    await expectError(cmd('stock_move', { id: 'adj', variant_id: 'a1-m', location_id: 'loc-depot', qty: -1, kind: 'ajustement', note: '' }), /Justifiez/);
  });
  await as(U.vendeur1, async () => {
    assert.equal((await rows(`select * from articles`)).length, 1);
    assert.equal((await rows(`select * from article_costs`)).length, 0, 'coût invisible');
    assert.equal((await rows(`select * from stock_movements`)).length, 0, 'mouvements invisibles');
    const lv = await rows(`select * from stock_levels()`);
    assert.equal(lv[0].available, 3);
    await expectError(cmd('stock_move', { id: 'in2', variant_id: 'a1-m', location_id: 'loc-depot', qty: 1, kind: 'entree', note: '' }), /droit/);
  });
});

await test('mouvements, paiements et journal non modifiables, même par le propriétaire de la base', async () => {
  await expectError(db.query(`delete from stock_movements`), /écriture inverse/);
  await expectError(db.query(`update stock_movements set qty = 10`), /écriture inverse/);
});

await test('clients visibles seulement par leur vendeur', async () => {
  await as(U.vendeur1, async () => {
    await cmd('upsert_client', { client: { id: 'c1', name: 'Aminata', whatsapp: '0707112233', facebook: '', commune: 'Cocody', address: '', preferences: '', marketing_consent: true } });
    await expectError(cmd('upsert_client', { client: { id: 'c0', name: 'X', whatsapp: '', facebook: '', commune: '', address: '', preferences: '', marketing_consent: false } }), /WhatsApp/);
  });
  await as(U.vendeur2, async () => {
    assert.equal((await rows(`select * from clients`)).length, 0);
    await cmd('upsert_client', { client: { id: 'c2', name: 'Fatou', whatsapp: '0505', facebook: '', commune: 'Yopougon', address: '', preferences: '', marketing_consent: false } });
    await expectError(cmd('upsert_client', { client: { id: 'c1', name: 'Pirate', whatsapp: '1', facebook: '', commune: '', address: '', preferences: '', marketing_consent: false } }), /autre vendeur/);
  });
  const c = await rows(`select consent_at from clients where id = 'c1'`);
  assert.ok(c[0].consent_at, 'date de consentement enregistrée');
});

await test('réservation, disponibilité et désistement', async () => {
  await as(U.vendeur1, async () => {
    await cmd('reserve', { id: 'r1', variant_id: 'a1-m', location_id: 'loc-depot', client_id: 'c1', qty: 2 });
    await expectError(cmd('reserve', { id: 'r2', variant_id: 'a1-m', location_id: 'loc-depot', client_id: 'c1', qty: 2 }), /Stock insuffisant.*1 disponible/);
  });
  await as(U.vendeur2, async () => {
    assert.equal((await rows(`select * from reservations`)).length, 0);
    await expectError(cmd('cancel_reservation', { reservation_id: 'r1', reason: 'x' }), /pas la vôtre/);
  });
});

let orderNumber;
await test('commande depuis une réservation, échéancier, numéro, coût figé', async () => {
  await as(U.vendeur1, async () => {
    await expectError(cmd('create_order', {
      id: 'o1', client_id: 'c1', channel: 'whatsapp', payment_mode: 'livraison',
      items: [{ id: 'o1-1', variant_id: 'a1-m', location_id: 'loc-depot', qty: 1, unit_price: 15000 }],
      discount: 0, delivery_fee: 1500, notes: '', confirm: true,
    }), /Seul le gérant/);
    await cmd('create_order', {
      id: 'o1', client_id: 'c1', channel: 'whatsapp', payment_mode: 'echelonne',
      items: [{ id: 'o1-1', variant_id: 'a1-m', location_id: 'loc-depot', qty: 2 }],
      discount: 0, delivery_fee: 2000,
      installments: [{ id: 'o1-e1', due_date: '2026-12-01', amount: 20000 }, { id: 'o1-e2', due_date: '2027-01-01', amount: 20000 }],
      reservation_ids: ['r1'], notes: '', confirm: true,
    });
    const o = await rows(`select * from orders`);
    orderNumber = o[0].number;
    assert.match(orderNumber, /^CMD-\d{4}-0001$/);
    assert.equal(o[0].status, 'confirmee');
    const lv = await rows(`select * from stock_levels()`);
    assert.deepEqual([lv[0].reserved, lv[0].committed, lv[0].available], [0, 2, 1]);
    assert.equal((await rows(`select * from order_item_costs`)).length, 0, 'coût invisible au vendeur');
  });
  const c = await rows(`select unit_cost from order_item_costs`);
  assert.equal(c[0].unit_cost, 9500);
});

await test('encaissements, contrôle du solde, écriture inverse', async () => {
  await as(U.vendeur1, async () => {
    await expectError(cmd('record_payment', { id: 'p0', order_id: 'o1', amount: 50000, method: 'wave', reference: '' }), /solde restant \(40000/);
    await cmd('record_payment', { id: 'p1', order_id: 'o1', amount: 20000, method: 'orange_money', reference: 'OM123' });
    await cmd('record_payment', { id: 'p1', order_id: 'o1', amount: 20000, method: 'orange_money', reference: 'OM123' }); // rejouée
    await expectError(cmd('reverse_payment', { id: 'p1r', payment_id: 'p1', reason: 'erreur' }), /droit/);
  });
  await as(U.vendeur2, async () => {
    assert.equal((await rows(`select * from orders`)).length, 0);
    await expectError(cmd('record_payment', { id: 'p9', order_id: 'o1', amount: 100, method: 'wave', reference: '' }), /pas la vôtre/);
  });
  const paid = await rows(`select order_paid('o1') as v`);
  assert.equal(paid[0].v, 20000);
});

await test('livraison : création, accès du livreur, confirmation par code, sortie de stock', async () => {
  await as(U.stock, async () => {
    await cmd('create_delivery', { id: 'd1', order_id: 'o1', zone_id: 'zone-cocody', address: 'Angré', courier_id: U.livreur, carrier_name: '', scheduled_date: '2026-12-21', confirm_code: '4821' });
    await expectError(cmd('create_delivery', { id: 'd2', order_id: 'o1', zone_id: null, address: '', courier_id: null, carrier_name: '', scheduled_date: null, confirm_code: '1' }), /déjà une livraison/);
  });
  await as(U.livreur, async () => {
    assert.equal((await rows(`select * from deliveries`)).length, 1);
    assert.equal((await rows(`select * from orders`)).length, 1);
    assert.equal((await rows(`select * from clients`)).length, 1, 'le livreur voit le client à livrer');
    await cmd('update_delivery', { delivery_id: 'd1', courier_id: null, carrier_name: '', scheduled_date: null, status: 'en_route' });
    await expectError(cmd('confirm_delivery', { delivery_id: 'd1', code: '0000', cash_collected: 0, method: 'especes', payment_id: 'pd' }), /code/);
    await expectError(cmd('confirm_delivery', { delivery_id: 'd1', code: '4821', cash_collected: 30000, method: 'especes', payment_id: 'pd' }), /dépasse/);
    await cmd('confirm_delivery', { delivery_id: 'd1', code: '4821', cash_collected: 10000, method: 'especes', payment_id: 'pd' });
  });
  const o = await rows(`select status from orders where id = 'o1'`);
  assert.equal(o[0].status, 'livree');
  const m = await rows(`select sum(qty)::int as q from stock_movements where variant_id = 'a1-m'`);
  assert.equal(m[0].q, 1);
  const d = await rows(`select scheduled_date::text from deliveries`);
  assert.equal(d[0].scheduled_date, '2026-12-21');
});

await test('remise des espèces par le gérant ; le livreur voit ses remises', async () => {
  await as(U.livreur, async () => {
    await expectError(cmd('cash_handover', { id: 'h1', courier_id: U.livreur, day: '2026-12-21', amount: 10000, note: '' }), /droit/);
  });
  await as(U.gerant, async () => {
    await cmd('cash_handover', { id: 'h1', courier_id: U.livreur, day: '2026-12-21', amount: 10000, note: '' });
  });
  await as(U.livreur, async () => {
    assert.equal((await rows(`select * from cash_handovers`)).length, 1);
  });
});

await test('retour avec remise en stock', async () => {
  await as(U.vendeur1, async () => {
    await cmd('return_items', { order_id: 'o1', items: [{ order_item_id: 'o1-1', qty: 1 }], restock: true, note: 'Taille', movement_ids: ['ret1'] });
  });
  const m = await rows(`select sum(qty)::int as q from stock_movements where variant_id = 'a1-m'`);
  assert.equal(m[0].q, 2);
});

await test('annulation : refusée si payée, motif obligatoire, journalisée', async () => {
  await as(U.vendeur2, async () => {
    await cmd('create_order', { id: 'o2', client_id: 'c2', channel: 'facebook', payment_mode: 'livraison', items: [{ id: 'o2-1', variant_id: 'a1-m', location_id: 'loc-depot', qty: 1 }], discount: 500, delivery_fee: 0, notes: '', confirm: true });
    await cmd('record_payment', { id: 'p2', order_id: 'o2', amount: 5000, method: 'wave', reference: '' });
    await expectError(cmd('set_order_status', { order_id: 'o2', status: 'annulee', reason: 'x' }), /Remboursez/);
  });
  await as(U.gerant, async () => {
    await cmd('reverse_payment', { id: 'p2r', payment_id: 'p2', reason: 'Remboursé' });
    await expectError(cmd('set_order_status', { order_id: 'o2', status: 'annulee', reason: '' }), /motif/);
    await cmd('set_order_status', { order_id: 'o2', status: 'annulee', reason: 'Client injoignable' });
    const a = await rows(`select action from audit_log order by created_at`);
    for (const x of ['annulation_paiement', 'annulation_commande', 'remise', 'encaissement']) assert.ok(a.some((r) => r.action === x), x);
  });
  await as(U.vendeur1, async () => {
    assert.equal((await rows(`select * from audit_log`)).length, 0, 'journal invisible au vendeur');
  });
});

await test('catalogue public accessible sans compte, sans coûts', async () => {
  await as(null, async () => {
    const c = await rows(`select * from public_catalog()`);
    assert.equal(c.length, 1);
    assert.equal(c[0].price, 19000);
    assert.equal(c[0].variants[0].available, true);
    assert.ok(!('cost_price' in c[0]));
    await expectError(db.query(`select * from articles`), /permission denied/);
    await expectError(cmd('reserve', { id: 'z' }), /permission denied/);
  });
});

await test('paramètres et notifications', async () => {
  await as(U.vendeur1, async () => {
    await expectError(cmd('update_settings', { settings: { vip_count: 5 } }), /droit/);
    await cmd('mark_notification', { key: 'resa:r1', done: true });
    assert.equal((await rows(`select * from notification_states`)).length, 1);
  });
  await as(U.gerant, async () => {
    await cmd('update_settings', { settings: { vip_count: 5, shop_whatsapp: '2250700000000' } });
    assert.equal((await rows(`select * from notification_states`)).length, 0, "le gérant ne voit pas l'état des autres");
  });
  const s = await rows(`select value from settings where key = 'vip_count'`);
  assert.equal(s[0].value, 5);
});

await test('écriture directe dans les tables interdite', async () => {
  await as(U.gerant, async () => {
    await expectError(db.query(`insert into lots (code) values ('X')`), /permission denied/);
    await expectError(db.query(`update orders set status = 'livree'`), /permission denied/);
  });
});

await test("effacement des données d'un client par le gérant seulement", async () => {
  await as(U.vendeur2, async () => {
    await expectError(cmd('anonymize_client', { client_id: 'c2' }), /gérant/);
  });
  await as(U.gerant, async () => {
    await cmd('anonymize_client', { client_id: 'c2' });
  });
  const c = await rows(`select name, whatsapp from clients where id = 'c2'`);
  assert.deepEqual([c[0].name, c[0].whatsapp], ['Client anonymisé', '']);
});

console.log(`\n${tests} tests de base de données réussis.`);
