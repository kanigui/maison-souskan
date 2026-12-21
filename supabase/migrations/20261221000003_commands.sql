-- Maison Souskan — Version 1 : fonctions d'écriture
-- Chaque fonction cmd_<type>(p jsonb) correspond à une commande de packages/core/src/commands.ts
-- et applique les mêmes règles. Les erreurs métier sont levées avec le code P0001 et un message en français.
-- Rejouer une commande déjà appliquée (même identifiant) ne fait rien : utile pour la file hors connexion.

-- ---------------------------------------------------------------------------
-- Outils communs
-- ---------------------------------------------------------------------------

create or replace function fail(msg text) returns void language plpgsql as $$
begin
  raise exception '%', msg using errcode = 'P0001';
end $$;

-- Même tableau de droits que packages/core/src/roles.ts
create or replace function can(cap text) returns boolean
language sql stable security definer set search_path = public as $$
  select case app_role()
    when 'gerant' then true
    when 'associe' then cap in ('voir_tableau_de_bord', 'voir_marges', 'voir_toutes_commandes', 'voir_journal')
    when 'acheteuse' then cap in ('voir_marges')
    when 'stock' then cap in ('gerer_articles', 'mouvements_stock', 'voir_toutes_commandes', 'gerer_livraisons', 'voir_marges')
    when 'vendeur' then cap in ('reserver', 'gerer_commandes', 'encaisser', 'gerer_clients')
    when 'livreur' then cap in ('livrer', 'encaisser')
    else false
  end
$$;

create or replace function require_cap(cap text) returns void language plpgsql stable as $$
begin
  if not can(cap) then perform fail('Vous n''avez pas le droit de faire cette action.'); end if;
end $$;

create or replace function audit_add(p_action text, p_entity text, p_entity_id text, p_details jsonb default '{}') returns void
language sql security definer set search_path = public as $$
  insert into audit_log (actor_id, action, entity, entity_id, details) values (auth.uid(), p_action, p_entity, p_entity_id, coalesce(p_details, '{}'))
$$;

create or replace function order_total(p_order text) returns integer
language sql stable security definer set search_path = public as $$
  select greatest(0, coalesce((select sum(unit_price * (qty - returned_qty)) from order_items where order_id = p_order), 0) - o.discount)::int + o.delivery_fee
  from orders o where o.id = p_order
$$;

create or replace function order_paid(p_order text) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0)::int from payments where order_id = p_order
$$;

create or replace function order_balance(p_order text) returns integer
language sql stable as $$ select order_total(p_order) - order_paid(p_order) $$;

create or replace function check_available(p_variant text, p_location text, p_qty integer) returns void
language plpgsql security definer set search_path = public as $$
declare
  avail integer := available_qty(p_variant, p_location);
  label text;
begin
  if avail < p_qty then
    select a.name || case when v.label <> '' then ' (' || v.label || ')' else '' end into label
    from variants v join articles a on a.id = v.article_id where v.id = p_variant;
    perform fail(format('Stock insuffisant pour %s : %s disponible(s), %s demandé(s).', coalesce(label, 'cet article'), avail, p_qty));
  end if;
end $$;

create or replace function own_order(p_order text) returns orders
language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where id = p_order for update;
  if not found then perform fail('Commande introuvable.'); end if;
  if app_role() = 'vendeur' and o.seller_id <> auth.uid() then perform fail('Cette commande n''est pas la vôtre.'); end if;
  return o;
end $$;

create or replace function allowed_transition(f order_status, t order_status) returns boolean
language sql immutable as $$
  select case f
    when 'brouillon' then t in ('confirmee', 'annulee')
    when 'confirmee' then t in ('preparee', 'en_livraison', 'livree', 'annulee')
    when 'preparee' then t in ('en_livraison', 'livree', 'annulee')
    when 'en_livraison' then t in ('livree', 'retournee', 'preparee')
    when 'livree' then t in ('retournee')
    else false
  end
$$;

-- Changement de statut d'une commande avec ses effets (réservation du stock, sortie à la livraison)
create or replace function set_status(p_order text, p_status order_status, p_reason text default '') returns void
language plpgsql security definer set search_path = public as $$
declare
  o orders;
  it record;
begin
  select * into o from orders where id = p_order for update;
  if o.status = p_status then return; end if;
  if not allowed_transition(o.status, p_status) then
    perform fail(format('Passage impossible de « %s » à « %s ».', o.status, p_status));
  end if;
  if p_status = 'confirmee' then
    for it in select variant_id, location_id, sum(qty)::int as qty from order_items where order_id = p_order group by 1, 2 loop
      perform check_available(it.variant_id, it.location_id, it.qty);
    end loop;
    update orders set confirmed_at = now() where id = p_order;
  elsif p_status = 'annulee' then
    if order_paid(p_order) > 0 then
      perform fail('Annulation impossible : des paiements ont été encaissés. Remboursez-les d''abord (écriture inverse).');
    end if;
    if coalesce(trim(p_reason), '') = '' then perform fail('Indiquez le motif d''annulation.'); end if;
    update orders set cancel_reason = p_reason where id = p_order;
    update deliveries set status = 'annulee' where order_id = p_order and status not in ('livree', 'echec');
    perform audit_add('annulation_commande', 'commande', p_order, jsonb_build_object('motif', p_reason));
  elsif p_status = 'livree' then
    insert into stock_movements (id, variant_id, location_id, qty, kind, ref_type, ref_id, created_by)
    select 'sortie:' || i.id, i.variant_id, i.location_id, -(i.qty - i.returned_qty), 'sortie', 'commande', p_order, auth.uid()
    from order_items i where i.order_id = p_order and i.qty > i.returned_qty
    on conflict (id) do nothing;
    update orders set delivered_at = now() where id = p_order;
  end if;
  update orders set status = p_status where id = p_order;
end $$;

-- ---------------------------------------------------------------------------
-- Catalogue et stock
-- ---------------------------------------------------------------------------

create or replace function cmd_upsert_article(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  a jsonb := p -> 'article';
  prev articles;
  v jsonb;
begin
  perform require_cap('gerer_articles');
  if coalesce(trim(a ->> 'name'), '') = '' then perform fail('Le nom de l''article est obligatoire.'); end if;
  if (a ->> 'sale_price')::int < 0 then perform fail('Le prix de vente ne peut pas être négatif.'); end if;
  select * into prev from articles where id = a ->> 'id';
  if found and prev.sale_price <> (a ->> 'sale_price')::int then
    perform audit_add('modification_prix', 'article', prev.id, jsonb_build_object('avant', prev.sale_price, 'apres', (a ->> 'sale_price')::int));
  end if;
  insert into articles (id, code, name, category, description, lot_id, sale_price, alert_threshold, photos, published)
  values (a ->> 'id', a ->> 'code', a ->> 'name', coalesce(a ->> 'category', ''), coalesce(a ->> 'description', ''), nullif(a ->> 'lot_id', ''),
          (a ->> 'sale_price')::int, coalesce((a ->> 'alert_threshold')::int, 1),
          coalesce(array(select jsonb_array_elements_text(a -> 'photos')), '{}'), coalesce((a ->> 'published')::boolean, true))
  on conflict (id) do update set code = excluded.code, name = excluded.name, category = excluded.category, description = excluded.description,
    lot_id = excluded.lot_id, sale_price = excluded.sale_price, alert_threshold = excluded.alert_threshold, photos = excluded.photos, published = excluded.published;
  if p ? 'cost_price' and jsonb_typeof(p -> 'cost_price') = 'number' then
    insert into article_costs (article_id, cost_price) values (a ->> 'id', (p ->> 'cost_price')::int)
    on conflict (article_id) do update set cost_price = excluded.cost_price;
  end if;
  for v in select * from jsonb_array_elements(coalesce(p -> 'variants', '[]')) loop
    if v ->> 'article_id' <> a ->> 'id' then perform fail('Variante rattachée à un autre article.'); end if;
    insert into variants (id, article_id, label, size, color, sku, sale_price)
    values (v ->> 'id', v ->> 'article_id', coalesce(v ->> 'label', ''), v ->> 'size', v ->> 'color', v ->> 'sku', (v ->> 'sale_price')::int)
    on conflict (id) do update set label = excluded.label, size = excluded.size, color = excluded.color, sku = excluded.sku, sale_price = excluded.sale_price;
  end loop;
end $$;

create or replace function cmd_stock_move(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  q int := (p ->> 'qty')::int;
  k movement_kind := (p ->> 'kind')::movement_kind;
begin
  perform require_cap('mouvements_stock');
  if exists (select 1 from stock_movements where id = p ->> 'id') then return; end if;
  if not exists (select 1 from variants where id = p ->> 'variant_id') then perform fail('Variante introuvable.'); end if;
  if not exists (select 1 from locations where id = p ->> 'location_id') then perform fail('Emplacement introuvable.'); end if;
  if q = 0 then perform fail('La quantité doit être un entier non nul.'); end if;
  if k in ('entree', 'retour') and q < 0 then perform fail(format('Un mouvement « %s » doit être positif.', k)); end if;
  if k in ('perte', 'casse', 'don', 'sortie') and q > 0 then perform fail(format('Un mouvement « %s » doit être négatif.', k)); end if;
  if k = 'transfert' then perform fail('Utilisez le transfert entre emplacements.'); end if;
  if q < 0 and available_qty(p ->> 'variant_id', p ->> 'location_id') < -q then perform fail('Stock disponible insuffisant pour cette sortie.'); end if;
  if k = 'ajustement' and coalesce(trim(p ->> 'note'), '') = '' then perform fail('Justifiez l''écart d''inventaire.'); end if;
  insert into stock_movements (id, variant_id, location_id, qty, kind, ref_type, note, created_by)
  values (p ->> 'id', p ->> 'variant_id', p ->> 'location_id', q, k,
          case k when 'ajustement' then 'inventaire' when 'entree' then 'reception' end, coalesce(p ->> 'note', ''), auth.uid());
  if k in ('ajustement', 'perte', 'casse', 'don') then
    perform audit_add('stock_' || k, 'variante', p ->> 'variant_id', jsonb_build_object('qty', q, 'note', p ->> 'note'));
  end if;
end $$;

create or replace function cmd_transfer_stock(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare q int := (p ->> 'qty')::int;
begin
  perform require_cap('mouvements_stock');
  if exists (select 1 from stock_movements where id = (p ->> 'id') || ':out') then return; end if;
  if q is null or q <= 0 then perform fail('La quantité doit être un nombre entier positif.'); end if;
  if p ->> 'from_location_id' = p ->> 'to_location_id' then perform fail('Choisissez deux emplacements différents.'); end if;
  if available_qty(p ->> 'variant_id', p ->> 'from_location_id') < q then perform fail('Stock disponible insuffisant pour ce transfert.'); end if;
  insert into stock_movements (id, variant_id, location_id, qty, kind, note, created_by) values
    ((p ->> 'id') || ':out', p ->> 'variant_id', p ->> 'from_location_id', -q, 'transfert', coalesce(p ->> 'note', ''), auth.uid()),
    ((p ->> 'id') || ':in', p ->> 'variant_id', p ->> 'to_location_id', q, 'transfert', coalesce(p ->> 'note', ''), auth.uid());
end $$;

-- ---------------------------------------------------------------------------
-- Clients et réservations
-- ---------------------------------------------------------------------------

create or replace function cmd_upsert_client(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  c jsonb := p -> 'client';
  prev clients;
  consent boolean := coalesce((c ->> 'marketing_consent')::boolean, false);
begin
  perform require_cap('gerer_clients');
  if coalesce(trim(c ->> 'name'), '') = '' then perform fail('Le nom du client est obligatoire.'); end if;
  if coalesce(trim(c ->> 'whatsapp'), '') = '' and coalesce(trim(c ->> 'facebook'), '') = '' then
    perform fail('Indiquez au moins un numéro WhatsApp ou un profil Facebook.');
  end if;
  select * into prev from clients where id = c ->> 'id' for update;
  if found then
    if app_role() = 'vendeur' and prev.seller_id is not null and prev.seller_id <> auth.uid() then
      perform fail('Ce client est suivi par un autre vendeur.');
    end if;
    update clients set name = c ->> 'name', whatsapp = coalesce(c ->> 'whatsapp', ''), facebook = coalesce(c ->> 'facebook', ''),
      commune = coalesce(c ->> 'commune', ''), address = coalesce(c ->> 'address', ''), preferences = coalesce(c ->> 'preferences', ''),
      marketing_consent = consent,
      consent_at = case when prev.marketing_consent = consent then prev.consent_at when consent then now() else null end
    where id = prev.id;
  else
    insert into clients (id, name, whatsapp, facebook, commune, address, preferences, marketing_consent, consent_at, seller_id)
    values (c ->> 'id', c ->> 'name', coalesce(c ->> 'whatsapp', ''), coalesce(c ->> 'facebook', ''), coalesce(c ->> 'commune', ''),
            coalesce(c ->> 'address', ''), coalesce(c ->> 'preferences', ''), consent, case when consent then now() end,
            coalesce(nullif(c ->> 'seller_id', '')::uuid, case when app_role() = 'vendeur' then auth.uid() end));
  end if;
end $$;

-- Droit de suppression (loi n° 2013-450) : effacement des données personnelles, ventes conservées
create or replace function cmd_anonymize_client(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if app_role() is distinct from 'gerant' then perform fail('Seul le gérant peut effacer les données d''un client.'); end if;
  if not exists (select 1 from clients where id = p ->> 'client_id') then perform fail('Client introuvable.'); end if;
  update clients set name = 'Client anonymisé', whatsapp = '', facebook = '', commune = '', address = '', preferences = '',
    marketing_consent = false, consent_at = null where id = p ->> 'client_id';
  update deliveries set address = '' where order_id in (select id from orders where client_id = p ->> 'client_id');
  perform audit_add('anonymisation_client', 'client', p ->> 'client_id');
end $$;

create or replace function cmd_reserve(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare q int := (p ->> 'qty')::int;
begin
  perform require_cap('reserver');
  if exists (select 1 from reservations where id = p ->> 'id') then return; end if;
  if q is null or q <= 0 then perform fail('La quantité doit être un nombre entier positif.'); end if;
  if not exists (select 1 from clients where id = p ->> 'client_id') then perform fail('Client introuvable.'); end if;
  perform pg_advisory_xact_lock(hashtext(p ->> 'variant_id'));
  perform check_available(p ->> 'variant_id', p ->> 'location_id', q);
  insert into reservations (id, variant_id, location_id, client_id, seller_id, qty)
  values (p ->> 'id', p ->> 'variant_id', p ->> 'location_id', p ->> 'client_id', auth.uid(), q);
end $$;

create or replace function cmd_cancel_reservation(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r reservations;
begin
  perform require_cap('reserver');
  select * into r from reservations where id = p ->> 'reservation_id' for update;
  if not found then perform fail('Réservation introuvable.'); end if;
  if app_role() = 'vendeur' and r.seller_id <> auth.uid() then perform fail('Cette réservation n''est pas la vôtre.'); end if;
  if r.status <> 'active' then return; end if;
  if coalesce(trim(p ->> 'reason'), '') = '' then perform fail('Indiquez le motif du désistement.'); end if;
  update reservations set status = 'desistement', reason = p ->> 'reason', closed_at = now() where id = r.id;
end $$;

-- ---------------------------------------------------------------------------
-- Commandes et paiements
-- ---------------------------------------------------------------------------

create or replace function cmd_create_order(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  oid text := p ->> 'id';
  yr int := extract(year from now())::int;
  n int;
  it jsonb;
  inst jsonb;
  rid text;
  r reservations;
  v variants;
  catalogue int;
  price int;
  seq int := 0;
  total int;
  sum_inst int := 0;
begin
  perform require_cap('gerer_commandes');
  if exists (select 1 from orders where id = oid) then return; end if;
  if not exists (select 1 from clients where id = p ->> 'client_id') then perform fail('Client introuvable.'); end if;
  if jsonb_array_length(coalesce(p -> 'items', '[]')) = 0 then perform fail('Ajoutez au moins un article.'); end if;
  if coalesce((p ->> 'discount')::int, 0) < 0 or coalesce((p ->> 'delivery_fee')::int, 0) < 0 then
    perform fail('Remise et frais de livraison doivent être positifs.');
  end if;

  insert into order_counters (year, n) values (yr, 1)
  on conflict (year) do update set n = order_counters.n + 1
  returning order_counters.n into n;

  insert into orders (id, number, client_id, seller_id, channel, status, payment_mode, discount, delivery_fee, notes)
  values (oid, format('CMD-%s-%s', yr, lpad(n::text, 4, '0')), p ->> 'client_id', auth.uid(), (p ->> 'channel')::sales_channel,
          'brouillon', (p ->> 'payment_mode')::payment_mode, coalesce((p ->> 'discount')::int, 0), coalesce((p ->> 'delivery_fee')::int, 0),
          coalesce(p ->> 'notes', ''));

  for rid in select jsonb_array_elements_text(coalesce(p -> 'reservation_ids', '[]')) loop
    select * into r from reservations where id = rid for update;
    if not found then perform fail('Réservation introuvable.'); end if;
    if r.status <> 'active' then perform fail('Cette réservation est déjà close.'); end if;
    if r.client_id <> p ->> 'client_id' then perform fail('La réservation concerne un autre client.'); end if;
    update reservations set status = 'convertie', order_id = oid, closed_at = now() where id = rid;
  end loop;

  for it in select * from jsonb_array_elements(p -> 'items') loop
    if coalesce((it ->> 'qty')::int, 0) <= 0 then perform fail('La quantité doit être un nombre entier positif.'); end if;
    select * into v from variants where id = it ->> 'variant_id';
    if not found then perform fail('Variante introuvable.'); end if;
    select coalesce(v.sale_price, a.sale_price) into catalogue from articles a where a.id = v.article_id;
    price := coalesce((it ->> 'unit_price')::int, catalogue);
    if price <> catalogue then
      if app_role() <> 'gerant' then perform fail('Seul le gérant peut modifier le prix de vente. Utilisez une remise.'); end if;
      perform audit_add('modification_prix', 'commande', oid, jsonb_build_object('variante', v.id, 'catalogue', catalogue, 'applique', price));
    end if;
    insert into order_items (id, order_id, variant_id, location_id, qty, unit_price)
    values (it ->> 'id', oid, v.id, it ->> 'location_id', (it ->> 'qty')::int, price);
    insert into order_item_costs (order_item_id, unit_cost)
    select it ->> 'id', c.cost_price from article_costs c where c.article_id = v.article_id;
  end loop;

  if coalesce((p ->> 'discount')::int, 0) > 0 then
    perform audit_add('remise', 'commande', oid, jsonb_build_object('remise', (p ->> 'discount')::int));
  end if;

  if p ->> 'payment_mode' = 'echelonne' then
    if jsonb_array_length(coalesce(p -> 'installments', '[]')) < 2 then perform fail('Un paiement échelonné compte au moins deux versements.'); end if;
    total := order_total(oid);
    for inst in select * from jsonb_array_elements(p -> 'installments') loop
      seq := seq + 1;
      sum_inst := sum_inst + (inst ->> 'amount')::int;
      insert into installments (id, order_id, seq, due_date, amount) values (inst ->> 'id', oid, seq, (inst ->> 'due_date')::date, (inst ->> 'amount')::int);
    end loop;
    if sum_inst <> total then perform fail(format('La somme des versements (%s) doit être égale au total de la commande (%s).', sum_inst, total)); end if;
  end if;

  if coalesce((p ->> 'confirm')::boolean, false) then
    perform pg_advisory_xact_lock(hashtext('stock'));
    perform set_status(oid, 'confirmee');
  end if;
end $$;

create or replace function cmd_set_order_status(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare s order_status := (p ->> 'status')::order_status;
begin
  if not (can('gerer_commandes') or can('gerer_livraisons')) then perform fail('Vous n''avez pas le droit de faire cette action.'); end if;
  perform own_order(p ->> 'order_id');
  if s = 'retournee' then perform fail('Utilisez la fonction retour pour enregistrer les articles rendus.'); end if;
  if app_role() = 'stock' and s not in ('preparee', 'en_livraison') then perform fail('Le gestionnaire de stock ne peut que préparer ou expédier.'); end if;
  if s = 'confirmee' then perform pg_advisory_xact_lock(hashtext('stock')); end if;
  perform set_status(p ->> 'order_id', s, coalesce(p ->> 'reason', ''));
end $$;

create or replace function cmd_record_payment(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  o orders;
  amt int := (p ->> 'amount')::int;
  bal int;
begin
  perform require_cap('encaisser');
  if exists (select 1 from payments where id = p ->> 'id') then return; end if;
  o := own_order(p ->> 'order_id');
  if app_role() = 'livreur' and not exists (select 1 from deliveries where id = p ->> 'delivery_id' and courier_id = auth.uid()) then
    perform fail('Un livreur encaisse seulement sur ses livraisons.');
  end if;
  if o.status in ('brouillon', 'annulee', 'retournee') then perform fail('Cette commande ne peut pas recevoir de paiement.'); end if;
  if amt is null or amt <= 0 then perform fail('Le montant doit être un nombre entier positif.'); end if;
  bal := order_balance(o.id);
  if amt > bal then perform fail(format('Le montant dépasse le solde restant (%s FCFA).', bal)); end if;
  insert into payments (id, order_id, amount, method, reference, delivery_id, received_by)
  values (p ->> 'id', o.id, amt, (p ->> 'method')::payment_method, coalesce(p ->> 'reference', ''), nullif(p ->> 'delivery_id', ''), auth.uid());
  perform audit_add('encaissement', 'commande', o.id, jsonb_build_object('montant', amt, 'moyen', p ->> 'method'));
end $$;

create or replace function cmd_reverse_payment(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare pay payments;
begin
  perform require_cap('annuler_paiement');
  if exists (select 1 from payments where id = p ->> 'id') then return; end if;
  select * into pay from payments where id = p ->> 'payment_id';
  if not found then perform fail('Paiement introuvable.'); end if;
  if pay.reverses_id is not null then perform fail('On n''annule pas une écriture d''annulation.'); end if;
  if exists (select 1 from payments where reverses_id = pay.id) then perform fail('Ce paiement est déjà annulé.'); end if;
  if coalesce(trim(p ->> 'reason'), '') = '' then perform fail('Indiquez le motif de l''annulation.'); end if;
  insert into payments (id, order_id, amount, method, reference, delivery_id, received_by, reverses_id)
  values (p ->> 'id', pay.order_id, -pay.amount, pay.method, p ->> 'reason', pay.delivery_id, auth.uid(), pay.id);
  perform audit_add('annulation_paiement', 'paiement', pay.id, jsonb_build_object('montant', pay.amount, 'motif', p ->> 'reason'));
end $$;

create or replace function cmd_return_items(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  o orders;
  r jsonb;
  it order_items;
  q int;
  was_delivered boolean;
  ids text[] := coalesce(array(select jsonb_array_elements_text(p -> 'movement_ids')), '{}');
  k int := 0;
begin
  perform require_cap('gerer_commandes');
  o := own_order(p ->> 'order_id');
  if o.status not in ('livree', 'en_livraison') then perform fail('Seule une commande livrée ou en livraison peut être retournée.'); end if;
  if jsonb_array_length(coalesce(p -> 'items', '[]')) = 0 then perform fail('Indiquez les articles retournés.'); end if;
  was_delivered := o.status = 'livree';
  for r in select * from jsonb_array_elements(p -> 'items') loop
    select * into it from order_items where id = r ->> 'order_item_id' for update;
    if not found or it.order_id <> o.id then perform fail('Ligne hors de cette commande.'); end if;
    q := (r ->> 'qty')::int;
    if q is null or q <= 0 then perform fail('La quantité retournée doit être un nombre entier positif.'); end if;
    if q > it.qty - it.returned_qty then perform fail('Quantité retournée supérieure à la quantité vendue.'); end if;
    update order_items set returned_qty = returned_qty + q where id = it.id;
    if was_delivered then
      k := k + 1;
      insert into stock_movements (id, variant_id, location_id, qty, kind, ref_type, ref_id, note, created_by)
      values (coalesce(ids[k], 'retour:' || it.id || ':' || (it.returned_qty + q)), it.variant_id, it.location_id, q, 'retour', 'commande', o.id, coalesce(p ->> 'note', ''), auth.uid());
      if not coalesce((p ->> 'restock')::boolean, true) then
        k := k + 1;
        insert into stock_movements (id, variant_id, location_id, qty, kind, ref_type, ref_id, note, created_by)
        values (coalesce(ids[k], 'perte:' || it.id || ':' || (it.returned_qty + q)), it.variant_id, it.location_id, -q, 'perte', 'commande', o.id, coalesce(p ->> 'note', ''), auth.uid());
      end if;
    end if;
  end loop;
  if not exists (select 1 from order_items where order_id = o.id and returned_qty < qty) then
    update orders set status = 'retournee' where id = o.id;
    update deliveries set status = 'echec' where order_id = o.id and status not in ('livree', 'echec');
  elsif not was_delivered then
    perform set_status(o.id, 'livree');
  end if;
  perform audit_add('retour', 'commande', o.id, jsonb_build_object('articles', p -> 'items', 'remise_en_stock', p -> 'restock'));
end $$;

-- ---------------------------------------------------------------------------
-- Livraisons
-- ---------------------------------------------------------------------------

create or replace function cmd_create_delivery(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  o orders;
  z delivery_zones;
  f int;
begin
  perform require_cap('gerer_livraisons');
  if exists (select 1 from deliveries where id = p ->> 'id') then return; end if;
  select * into o from orders where id = p ->> 'order_id' for update;
  if not found then perform fail('Commande introuvable.'); end if;
  if o.status in ('brouillon', 'annulee', 'livree', 'retournee') then perform fail('Confirmez la commande avant de créer la livraison.'); end if;
  if exists (select 1 from deliveries where order_id = o.id and status not in ('echec', 'annulee')) then perform fail('Cette commande a déjà une livraison en cours.'); end if;
  if nullif(p ->> 'zone_id', '') is not null then
    select * into z from delivery_zones where id = p ->> 'zone_id';
    if not found then perform fail('Zone introuvable.'); end if;
  end if;
  f := coalesce((p ->> 'fee')::int, z.fee, 0);
  insert into deliveries (id, order_id, zone_id, address, fee, courier_id, carrier_name, scheduled_date, status, confirm_code)
  values (p ->> 'id', o.id, nullif(p ->> 'zone_id', ''), coalesce(p ->> 'address', ''), f, nullif(p ->> 'courier_id', '')::uuid,
          coalesce(p ->> 'carrier_name', ''), nullif(p ->> 'scheduled_date', '')::date,
          case when nullif(p ->> 'courier_id', '') is not null or coalesce(p ->> 'carrier_name', '') <> '' then 'planifiee'::delivery_status else 'a_planifier'::delivery_status end,
          coalesce(p ->> 'confirm_code', ''));
  if o.delivery_fee <> f and o.payment_mode <> 'echelonne' and order_paid(o.id) = 0 then
    update orders set delivery_fee = f where id = o.id;
  end if;
end $$;

create or replace function cmd_update_delivery(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  d deliveries;
  s delivery_status := (p ->> 'status')::delivery_status;
begin
  select * into d from deliveries where id = p ->> 'delivery_id' for update;
  if not found then perform fail('Livraison introuvable.'); end if;
  if app_role() = 'livreur' then
    if d.courier_id <> auth.uid() or s <> 'en_route' then perform fail('Vous ne pouvez que démarrer vos propres livraisons.'); end if;
  else
    perform require_cap('gerer_livraisons');
  end if;
  if d.status in ('livree', 'echec', 'annulee') then perform fail('Cette livraison est close.'); end if;
  if s not in ('a_planifier', 'planifiee', 'en_route', 'annulee') then perform fail('Statut de livraison invalide.'); end if;
  if app_role() = 'livreur' then
    update deliveries set status = s where id = d.id;
  else
    update deliveries set status = s, courier_id = nullif(p ->> 'courier_id', '')::uuid, carrier_name = coalesce(p ->> 'carrier_name', ''),
      scheduled_date = nullif(p ->> 'scheduled_date', '')::date where id = d.id;
  end if;
  if s = 'en_route' then
    update orders set status = 'en_livraison' where id = d.order_id and status in ('confirmee', 'preparee');
  end if;
end $$;

create or replace function cmd_confirm_delivery(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  d deliveries;
  o orders;
  cash int := (p ->> 'cash_collected')::int;
  bal int;
  code_ok boolean;
begin
  perform require_cap('livrer');
  select * into d from deliveries where id = p ->> 'delivery_id' for update;
  if not found then perform fail('Livraison introuvable.'); end if;
  if app_role() = 'livreur' and d.courier_id is distinct from auth.uid() then perform fail('Cette livraison n''est pas la vôtre.'); end if;
  if d.status = 'livree' then return; end if;
  if d.status in ('echec', 'annulee') then perform fail('Cette livraison est close.'); end if;
  code_ok := d.confirm_code <> '' and trim(coalesce(p ->> 'code', '')) = d.confirm_code;
  if not code_ok and coalesce(p ->> 'photo_url', '') = '' then
    perform fail('Saisissez le code donné par le client ou ajoutez une photo de la remise.');
  end if;
  if cash is null or cash < 0 then perform fail('Montant encaissé invalide.'); end if;
  select * into o from orders where id = d.order_id for update;
  bal := order_balance(o.id);
  if cash > bal then perform fail(format('Le montant encaissé dépasse le solde dû (%s FCFA).', bal)); end if;
  if o.payment_mode <> 'echelonne' and cash < bal then
    perform fail(format('Le client doit encore %s FCFA. Encaissez le solde ou signalez un échec.', bal));
  end if;
  if cash > 0 then
    insert into payments (id, order_id, amount, method, reference, delivery_id, received_by)
    values (p ->> 'payment_id', o.id, cash, (p ->> 'method')::payment_method, 'Encaissement à la livraison', d.id, auth.uid())
    on conflict (id) do nothing;
  end if;
  update deliveries set status = 'livree', cash_collected = cash, proof_photo_url = coalesce(p ->> 'photo_url', ''), delivered_at = now() where id = d.id;
  if o.status <> 'livree' then
    if o.status in ('confirmee', 'preparee') then update orders set status = 'en_livraison' where id = o.id; end if;
    perform set_status(o.id, 'livree');
  end if;
end $$;

create or replace function cmd_fail_delivery(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare d deliveries;
begin
  perform require_cap('livrer');
  select * into d from deliveries where id = p ->> 'delivery_id' for update;
  if not found then perform fail('Livraison introuvable.'); end if;
  if app_role() = 'livreur' and d.courier_id is distinct from auth.uid() then perform fail('Cette livraison n''est pas la vôtre.'); end if;
  if coalesce(trim(p ->> 'reason'), '') = '' then perform fail('Indiquez la raison de l''échec.'); end if;
  if d.status in ('livree', 'annulee') then perform fail('Cette livraison est close.'); end if;
  update deliveries set status = 'echec', failure_reason = p ->> 'reason' where id = d.id;
  update orders set status = 'preparee' where id = d.order_id and status = 'en_livraison';
end $$;

create or replace function cmd_cash_handover(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_cap('rapprocher_especes');
  if exists (select 1 from cash_handovers where id = p ->> 'id') then return; end if;
  if coalesce((p ->> 'amount')::int, 0) <= 0 then perform fail('Le montant doit être un nombre entier positif.'); end if;
  insert into cash_handovers (id, courier_id, day, amount_handed, received_by, note)
  values (p ->> 'id', (p ->> 'courier_id')::uuid, (p ->> 'day')::date, (p ->> 'amount')::int, auth.uid(), coalesce(p ->> 'note', ''));
  perform audit_add('remise_especes', 'livreur', p ->> 'courier_id', jsonb_build_object('montant', (p ->> 'amount')::int, 'jour', p ->> 'day'));
end $$;

-- ---------------------------------------------------------------------------
-- Notifications, paramètres, utilisateurs
-- ---------------------------------------------------------------------------

create or replace function cmd_mark_notification(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if app_role() is null then perform fail('Compte inactif.'); end if;
  insert into notification_states (user_id, key, read_at, done_at)
  values (auth.uid(), p ->> 'key',
          case when coalesce((p ->> 'read')::boolean, false) or coalesce((p ->> 'done')::boolean, false) then now() end,
          case when coalesce((p ->> 'done')::boolean, false) then now() end)
  on conflict (user_id, key) do update set
    read_at = coalesce(notification_states.read_at, excluded.read_at),
    done_at = coalesce(notification_states.done_at, excluded.done_at);
end $$;

create or replace function cmd_upsert_lot(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare l jsonb := p -> 'lot';
begin
  perform require_cap('gerer_articles');
  if coalesce(trim(l ->> 'code'), '') = '' then perform fail('Le code du lot est obligatoire.'); end if;
  if exists (select 1 from lots where code = l ->> 'code' and id <> l ->> 'id') then perform fail('Ce code de lot existe déjà.'); end if;
  insert into lots (id, code, label, opened_at) values (l ->> 'id', l ->> 'code', coalesce(l ->> 'label', ''), coalesce((l ->> 'opened_at')::timestamptz, now()))
  on conflict (id) do update set code = excluded.code, label = excluded.label, opened_at = excluded.opened_at;
end $$;

create or replace function cmd_upsert_zone(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare z jsonb := p -> 'zone';
begin
  perform require_cap('gerer_parametres');
  insert into delivery_zones (id, name, area, fee) values (z ->> 'id', z ->> 'name', z ->> 'area', (z ->> 'fee')::int)
  on conflict (id) do update set name = excluded.name, area = excluded.area, fee = excluded.fee;
end $$;

create or replace function cmd_upsert_location(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare l jsonb := p -> 'location';
begin
  perform require_cap('gerer_parametres');
  insert into locations (id, name, kind, seller_id) values (l ->> 'id', l ->> 'name', (l ->> 'kind')::location_kind, nullif(l ->> 'seller_id', '')::uuid)
  on conflict (id) do update set name = excluded.name, kind = excluded.kind, seller_id = excluded.seller_id;
end $$;

create or replace function cmd_upsert_profile(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  pr jsonb := p -> 'profile';
  prev profiles;
begin
  perform require_cap('gerer_utilisateurs');
  if (pr ->> 'id')::uuid = auth.uid() and pr ->> 'role' <> 'gerant' then perform fail('Vous ne pouvez pas retirer votre propre rôle de gérant.'); end if;
  select * into prev from profiles where id = (pr ->> 'id')::uuid for update;
  if not found then perform fail('Le compte doit d''abord être créé (invitation par e-mail).'); end if;
  if prev.role::text <> pr ->> 'role' then
    perform audit_add('changement_role', 'utilisateur', prev.id::text, jsonb_build_object('avant', prev.role, 'apres', pr ->> 'role'));
  end if;
  update profiles set full_name = coalesce(pr ->> 'full_name', full_name), phone = pr ->> 'phone', role = (pr ->> 'role')::app_role,
    active = coalesce((pr ->> 'active')::boolean, active) where id = prev.id;
end $$;

create or replace function cmd_update_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare k text; v jsonb;
begin
  perform require_cap('gerer_parametres');
  for k, v in select * from jsonb_each(p -> 'settings') loop
    insert into settings (key, value) values (k, v) on conflict (key) do update set value = excluded.value;
  end loop;
  perform audit_add('parametres', 'parametres', null, p -> 'settings');
end $$;

-- Seules les fonctions cmd_* et les lectures sont accessibles aux utilisateurs connectés
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname like 'cmd\_%' or f.proname in ('stock_levels', 'app_role', 'has_role', 'can', 'is_office', 'visible_order') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;
grant execute on function public_catalog() to anon, authenticated;
grant execute on function public_settings() to anon, authenticated;
