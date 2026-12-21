-- Maison Souskan — Version 1 : droits d'accès par rôle (Row Level Security)
-- Principe : les utilisateurs LISENT les tables selon leur rôle, et n'ÉCRIVENT jamais directement.
-- Toutes les écritures passent par les fonctions cmd_* (fichier suivant), qui contrôlent les règles métier.

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','settings','lots','articles','article_costs','variants','locations','stock_movements',
    'clients','reservations','order_counters','orders','order_items','order_item_costs','installments',
    'payments','delivery_zones','deliveries','cash_handovers','notification_states','audit_log'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('grant select on %I to authenticated', t);
  end loop;
end $$;

-- Rôles « de bureau » : voient toute l'activité
create or replace function is_office() returns boolean
language sql stable security definer set search_path = public as $$
  select has_role('gerant', 'associe', 'stock')
$$;

-- Commandes visibles par l'utilisateur connecté
create or replace function visible_order(o_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_office()
    or exists (select 1 from orders o where o.id = o_id and o.seller_id = auth.uid() and has_role('vendeur'))
    or exists (select 1 from deliveries d where d.order_id = o_id and d.courier_id = auth.uid() and has_role('livreur'))
$$;

create policy profiles_read on profiles for select using (app_role() is not null or id = auth.uid());
create policy settings_read on settings for select using (app_role() is not null);
create policy lots_read on lots for select using (app_role() is not null);
create policy articles_read on articles for select using (app_role() is not null);
create policy variants_read on variants for select using (app_role() is not null);
create policy locations_read on locations for select using (app_role() is not null);
create policy zones_read on delivery_zones for select using (app_role() is not null);

create policy article_costs_read on article_costs for select using (has_role('gerant', 'associe', 'stock', 'acheteuse'));
create policy order_item_costs_read on order_item_costs for select using (has_role('gerant', 'associe'));

create policy movements_read on stock_movements for select using (is_office());

create policy clients_read on clients for select using (
  is_office()
  or (has_role('vendeur') and (seller_id = auth.uid() or exists (select 1 from orders o where o.client_id = clients.id and o.seller_id = auth.uid())))
  or (has_role('livreur') and exists (select 1 from orders o join deliveries d on d.order_id = o.id where o.client_id = clients.id and d.courier_id = auth.uid()))
);

create policy reservations_read on reservations for select using (is_office() or (has_role('vendeur') and seller_id = auth.uid()));
create policy orders_read on orders for select using (visible_order(id));
create policy order_items_read on order_items for select using (visible_order(order_id));
create policy installments_read on installments for select using (visible_order(order_id));
create policy payments_read on payments for select using (visible_order(order_id));
create policy deliveries_read on deliveries for select using (
  is_office() or (has_role('livreur') and courier_id = auth.uid()) or (has_role('vendeur') and visible_order(order_id))
);
create policy handovers_read on cash_handovers for select using (has_role('gerant', 'associe') or (has_role('livreur') and courier_id = auth.uid()));
create policy notif_read on notification_states for select using (user_id = auth.uid());
create policy audit_read on audit_log for select using (has_role('gerant', 'associe'));

-- ---------------------------------------------------------------------------
-- Disponibilité du stock (calculée sur TOUTES les données, sans révéler qui a réservé ou vendu)
-- Sert aux vendeurs et livreurs, qui ne voient pas les mouvements des autres.
-- ---------------------------------------------------------------------------

create or replace function stock_levels()
returns table (variant_id text, location_id text, on_hand integer, reserved integer, committed integer, available integer)
language sql stable security definer set search_path = public as $$
  with keys as (
    select m.variant_id, m.location_id from stock_movements m
    union select r.variant_id, r.location_id from reservations r where r.status = 'active'
    union select i.variant_id, i.location_id from order_items i join orders o on o.id = i.order_id
      where o.status in ('confirmee', 'preparee', 'en_livraison')
  ), levels as (
    select k.variant_id, k.location_id,
      coalesce((select sum(m.qty) from stock_movements m where m.variant_id = k.variant_id and m.location_id = k.location_id), 0)::int as on_hand,
      coalesce((select sum(r.qty) from reservations r where r.variant_id = k.variant_id and r.location_id = k.location_id and r.status = 'active'), 0)::int as reserved,
      coalesce((select sum(i.qty) from order_items i join orders o on o.id = i.order_id
        where i.variant_id = k.variant_id and i.location_id = k.location_id and o.status in ('confirmee', 'preparee', 'en_livraison')), 0)::int as committed
    from keys k
    where app_role() is not null
  )
  select variant_id, location_id, on_hand, reserved, committed, on_hand - reserved - committed from levels
$$;

create or replace function available_qty(p_variant text, p_location text) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce((select sum(m.qty) from stock_movements m where m.variant_id = p_variant and m.location_id = p_location), 0)::int
       - coalesce((select sum(r.qty) from reservations r where r.variant_id = p_variant and r.location_id = p_location and r.status = 'active'), 0)::int
       - coalesce((select sum(i.qty) from order_items i join orders o on o.id = i.order_id
           where i.variant_id = p_variant and i.location_id = p_location and o.status in ('confirmee', 'preparee', 'en_livraison')), 0)::int
$$;

-- ---------------------------------------------------------------------------
-- Catalogue public (CMD-01) : accessible sans compte, sans coûts ni quantités exactes
-- ---------------------------------------------------------------------------

create or replace function public_catalog()
returns table (id text, code text, name text, category text, description text, photos text[], price integer, variants jsonb)
language sql stable security definer set search_path = public as $$
  select a.id, a.code, a.name, a.category, a.description, a.photos, a.sale_price,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'label', v.label, 'price', coalesce(v.sale_price, a.sale_price),
        'available', (select coalesce(sum(available_qty(v.id, l.id)), 0) from locations l) > 0
      ) order by v.sku)
      from variants v where v.article_id = a.id
    ), '[]'::jsonb)
  from articles a
  where a.published
  order by a.created_at desc
$$;

-- Nom et numéro WhatsApp de la boutique, pour le bouton « Commander » du catalogue public
create or replace function public_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from settings where key in ('shop_name', 'shop_whatsapp', 'public_url')
$$;

revoke all on function public_catalog() from public;
grant execute on function public_catalog() to anon, authenticated;
grant execute on function stock_levels() to authenticated;
