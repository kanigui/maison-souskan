-- Maison Souskan — Version 1 : schéma de la base
-- Tous les montants sont des entiers en FCFA. Les identifiants sont des textes générés
-- par le client (UUID) pour que chaque action soit rejouable sans doublon (mode hors connexion).

-- gen_random_uuid() est intégré à Postgres depuis la version 13.

-- ---------------------------------------------------------------------------
-- Utilisateurs et rôles
-- ---------------------------------------------------------------------------

create type app_role as enum ('gerant', 'associe', 'acheteuse', 'stock', 'vendeur', 'livreur');

create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  phone text,
  role app_role not null default 'vendeur',
  active boolean not null default false,
  created_at timestamptz not null default now()
);

-- Le premier compte créé devient gérant ; les suivants attendent l'activation par le gérant.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  first_user boolean;
begin
  select not exists (select 1 from profiles) into first_user;
  insert into profiles (id, full_name, phone, role, active)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    new.raw_user_meta_data ->> 'phone',
    case when first_user then 'gerant'::app_role else 'vendeur'::app_role end,
    first_user
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function handle_new_user();

-- Rôle de l'utilisateur connecté (null si compte inactif ou inconnu)
create or replace function app_role() returns app_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and active
$$;

create or replace function has_role(variadic roles app_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app_role() = any (roles), false)
$$;

-- ---------------------------------------------------------------------------
-- Paramètres
-- ---------------------------------------------------------------------------

create table settings (
  key text primary key,
  value jsonb not null
);

insert into settings (key, value) values
  ('shop_name', '"Maison Souskan"'),
  ('price_coefficient', '2'),
  ('price_rounding', '100'),
  ('reservation_alert_days', '7'),
  ('slow_moving_days', '60'),
  ('inactive_client_days', '90'),
  ('loyal_client_orders', '3'),
  ('big_basket_amount', '100000'),
  ('vip_count', '10'),
  ('shop_whatsapp', '""'),
  ('public_url', '""');

-- ---------------------------------------------------------------------------
-- Catalogue et stock
-- ---------------------------------------------------------------------------

create table lots (
  id text primary key default gen_random_uuid()::text,
  code text not null unique,
  label text not null default '',
  opened_at timestamptz not null default now()
);

create table articles (
  id text primary key default gen_random_uuid()::text,
  code text not null unique,
  name text not null check (length(trim(name)) > 0),
  category text not null default '',
  description text not null default '',
  lot_id text references lots (id),
  sale_price integer not null check (sale_price >= 0),
  alert_threshold integer not null default 1 check (alert_threshold >= 0),
  photos text[] not null default '{}',
  published boolean not null default true,
  created_at timestamptz not null default now()
);

-- Coût de revient : table séparée, invisible pour les vendeurs et livreurs
create table article_costs (
  article_id text primary key references articles (id) on delete cascade,
  cost_price integer not null check (cost_price >= 0)
);

create table variants (
  id text primary key default gen_random_uuid()::text,
  article_id text not null references articles (id) on delete cascade,
  label text not null default '',
  size text,
  color text,
  sku text not null unique,
  sale_price integer check (sale_price >= 0)
);

create type location_kind as enum ('depot', 'domicile', 'vendeur');

create table locations (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  kind location_kind not null default 'depot',
  seller_id uuid references profiles (id)
);

create type movement_kind as enum ('entree', 'sortie', 'retour', 'perte', 'casse', 'don', 'ajustement', 'transfert');

create table stock_movements (
  id text primary key,
  variant_id text not null references variants (id),
  location_id text not null references locations (id),
  qty integer not null check (qty <> 0),
  kind movement_kind not null,
  ref_type text,
  ref_id text,
  note text not null default '',
  created_by uuid references profiles (id),
  created_at timestamptz not null default now()
);
create index on stock_movements (variant_id, location_id);

-- ---------------------------------------------------------------------------
-- Clients, réservations, commandes
-- ---------------------------------------------------------------------------

create table clients (
  id text primary key,
  name text not null check (length(trim(name)) > 0),
  whatsapp text not null default '',
  facebook text not null default '',
  commune text not null default '',
  address text not null default '',
  preferences text not null default '',
  marketing_consent boolean not null default false,
  consent_at timestamptz,
  seller_id uuid references profiles (id),
  created_at timestamptz not null default now()
);

create type reservation_status as enum ('active', 'convertie', 'desistement');

create table reservations (
  id text primary key,
  variant_id text not null references variants (id),
  location_id text not null references locations (id),
  client_id text not null references clients (id),
  seller_id uuid not null references profiles (id),
  qty integer not null check (qty > 0),
  status reservation_status not null default 'active',
  reason text not null default '',
  order_id text,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create type order_status as enum ('brouillon', 'confirmee', 'preparee', 'en_livraison', 'livree', 'retournee', 'annulee');
create type sales_channel as enum ('whatsapp', 'facebook', 'boutique', 'autre');
create type payment_mode as enum ('comptant', 'livraison', 'echelonne');

create table order_counters (
  year integer primary key,
  n integer not null default 0
);

create table orders (
  id text primary key,
  number text not null unique,
  client_id text not null references clients (id),
  seller_id uuid not null references profiles (id),
  channel sales_channel not null default 'whatsapp',
  status order_status not null default 'brouillon',
  payment_mode payment_mode not null default 'livraison',
  discount integer not null default 0 check (discount >= 0),
  delivery_fee integer not null default 0 check (delivery_fee >= 0),
  notes text not null default '',
  cancel_reason text not null default '',
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  delivered_at timestamptz
);
create index on orders (seller_id);
create index on orders (client_id);

alter table reservations add constraint reservations_order_fk foreign key (order_id) references orders (id);

create table order_items (
  id text primary key,
  order_id text not null references orders (id),
  variant_id text not null references variants (id),
  location_id text not null references locations (id),
  qty integer not null check (qty > 0),
  unit_price integer not null check (unit_price >= 0),
  returned_qty integer not null default 0 check (returned_qty >= 0 and returned_qty <= qty)
);
create index on order_items (order_id);

create table order_item_costs (
  order_item_id text primary key references order_items (id),
  unit_cost integer not null
);

create table installments (
  id text primary key,
  order_id text not null references orders (id),
  seq integer not null,
  due_date date not null,
  amount integer not null check (amount > 0),
  unique (order_id, seq)
);

create type payment_method as enum ('especes', 'orange_money', 'mtn_momo', 'moov_money', 'wave', 'virement');

create table payments (
  id text primary key,
  order_id text not null references orders (id),
  amount integer not null check (amount <> 0),
  method payment_method not null,
  reference text not null default '',
  delivery_id text,
  received_by uuid references profiles (id),
  paid_at timestamptz not null default now(),
  reverses_id text references payments (id)
);
create index on payments (order_id);

-- ---------------------------------------------------------------------------
-- Livraisons
-- ---------------------------------------------------------------------------

create table delivery_zones (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  area text not null check (area in ('abidjan', 'interieur')),
  fee integer not null check (fee >= 0)
);

create type delivery_status as enum ('a_planifier', 'planifiee', 'en_route', 'livree', 'echec', 'annulee');

create table deliveries (
  id text primary key,
  order_id text not null references orders (id),
  zone_id text references delivery_zones (id),
  address text not null default '',
  fee integer not null default 0,
  courier_id uuid references profiles (id),
  carrier_name text not null default '',
  scheduled_date date,
  status delivery_status not null default 'a_planifier',
  confirm_code text not null default '',
  proof_photo_url text not null default '',
  cash_collected integer not null default 0,
  failure_reason text not null default '',
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);
create index on deliveries (courier_id, scheduled_date);

alter table payments add constraint payments_delivery_fk foreign key (delivery_id) references deliveries (id);

create table cash_handovers (
  id text primary key,
  courier_id uuid not null references profiles (id),
  day date not null,
  amount_handed integer not null check (amount_handed > 0),
  received_by uuid references profiles (id),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Notifications (état lu / traité) et journal
-- ---------------------------------------------------------------------------

create table notification_states (
  user_id uuid not null references profiles (id) on delete cascade,
  key text not null,
  read_at timestamptz,
  done_at timestamptz,
  primary key (user_id, key)
);

create table audit_log (
  id text primary key default gen_random_uuid()::text,
  actor_id uuid references profiles (id),
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on audit_log (created_at desc);

-- ---------------------------------------------------------------------------
-- Traçabilité : ventes, paiements, mouvements et journal ne se modifient ni ne se suppriment.
-- Une correction crée une écriture inverse.
-- ---------------------------------------------------------------------------

create or replace function forbid_change() returns trigger language plpgsql as $$
begin
  raise exception 'Les écritures de % ne peuvent être ni modifiées ni supprimées : créez une écriture inverse.', tg_table_name
    using errcode = 'P0001';
end $$;

create trigger stock_movements_immutable before update or delete on stock_movements for each row execute function forbid_change();
create trigger payments_immutable before update or delete on payments for each row execute function forbid_change();
create trigger audit_log_immutable before update or delete on audit_log for each row execute function forbid_change();
create trigger orders_no_delete before delete on orders for each row execute function forbid_change();
create trigger order_items_no_delete before delete on order_items for each row execute function forbid_change();
