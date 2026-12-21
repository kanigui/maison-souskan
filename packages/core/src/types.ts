/**
 * Modèle de données de la version 1.
 * Les noms de champs suivent les colonnes de la base Postgres (snake_case)
 * pour que l'adaptateur Supabase n'ait rien à convertir.
 * Tous les montants sont des entiers en FCFA.
 */

export type Id = string;
/** Date ISO 8601 (ex. 2026-12-21T10:00:00.000Z) */
export type IsoDate = string;
/** Jour au format AAAA-MM-JJ */
export type Day = string;

export type Role = 'gerant' | 'associe' | 'acheteuse' | 'stock' | 'vendeur' | 'livreur';

export interface Profile {
  id: Id;
  full_name: string;
  phone: string | null;
  role: Role;
  active: boolean;
}

export interface Lot {
  id: Id;
  code: string; // ex. LOT-2026-03
  label: string;
  opened_at: IsoDate;
}

export interface Article {
  id: Id;
  code: string;
  name: string;
  category: string;
  description: string;
  lot_id: Id | null;
  sale_price: number;
  alert_threshold: number;
  photos: string[];
  published: boolean;
  created_at: IsoDate;
}

/** Coût de revient, séparé de l'article : invisible pour les vendeurs et livreurs. */
export interface ArticleCost {
  article_id: Id;
  cost_price: number;
}

export interface Variant {
  id: Id;
  article_id: Id;
  label: string; // ex. "M / Noir"
  size: string | null;
  color: string | null;
  sku: string;
  /** Prix spécifique à la variante, sinon celui de l'article */
  sale_price: number | null;
}

export type LocationKind = 'depot' | 'domicile' | 'vendeur';

export interface Location {
  id: Id;
  name: string;
  kind: LocationKind;
  seller_id: Id | null;
}

export type MovementKind =
  | 'entree'
  | 'sortie'
  | 'retour'
  | 'perte'
  | 'casse'
  | 'don'
  | 'ajustement'
  | 'transfert';

export interface StockMovement {
  id: Id;
  variant_id: Id;
  location_id: Id;
  /** Positif = entrée en stock, négatif = sortie */
  qty: number;
  kind: MovementKind;
  ref_type: 'commande' | 'reservation' | 'inventaire' | 'reception' | null;
  ref_id: Id | null;
  note: string;
  created_by: Id;
  created_at: IsoDate;
}

export interface Client {
  id: Id;
  name: string;
  whatsapp: string;
  facebook: string;
  commune: string;
  address: string;
  preferences: string;
  marketing_consent: boolean;
  consent_at: IsoDate | null;
  seller_id: Id | null;
  created_at: IsoDate;
}

export type ReservationStatus = 'active' | 'convertie' | 'desistement';

export interface Reservation {
  id: Id;
  variant_id: Id;
  location_id: Id;
  client_id: Id;
  seller_id: Id;
  qty: number;
  status: ReservationStatus;
  reason: string;
  order_id: Id | null;
  created_at: IsoDate;
  closed_at: IsoDate | null;
}

export type OrderStatus =
  | 'brouillon'
  | 'confirmee'
  | 'preparee'
  | 'en_livraison'
  | 'livree'
  | 'retournee'
  | 'annulee';

export type Channel = 'whatsapp' | 'facebook' | 'boutique' | 'autre';
export type PaymentMode = 'comptant' | 'livraison' | 'echelonne';

export interface Order {
  id: Id;
  number: string; // CMD-2026-0001
  client_id: Id;
  seller_id: Id;
  channel: Channel;
  status: OrderStatus;
  payment_mode: PaymentMode;
  discount: number;
  delivery_fee: number;
  notes: string;
  cancel_reason: string;
  created_at: IsoDate;
  confirmed_at: IsoDate | null;
  delivered_at: IsoDate | null;
}

export interface OrderItem {
  id: Id;
  order_id: Id;
  variant_id: Id;
  location_id: Id;
  qty: number;
  unit_price: number;
  /** Quantité déjà retournée */
  returned_qty: number;
}

/** Coût figé au moment de la vente, invisible pour vendeurs et livreurs. */
export interface OrderItemCost {
  order_item_id: Id;
  unit_cost: number;
}

export interface Installment {
  id: Id;
  order_id: Id;
  seq: number;
  due_date: Day;
  amount: number;
}

export type PaymentMethod =
  | 'especes'
  | 'orange_money'
  | 'mtn_momo'
  | 'moov_money'
  | 'wave'
  | 'virement';

export interface Payment {
  id: Id;
  order_id: Id;
  /** Un remboursement ou une correction est un montant négatif (écriture inverse) */
  amount: number;
  method: PaymentMethod;
  reference: string;
  delivery_id: Id | null;
  received_by: Id;
  paid_at: IsoDate;
  reverses_id: Id | null;
}

export interface DeliveryZone {
  id: Id;
  name: string;
  area: 'abidjan' | 'interieur';
  fee: number;
}

export type DeliveryStatus = 'a_planifier' | 'planifiee' | 'en_route' | 'livree' | 'echec' | 'annulee';

export interface Delivery {
  id: Id;
  order_id: Id;
  zone_id: Id | null;
  address: string;
  fee: number;
  courier_id: Id | null;
  carrier_name: string;
  scheduled_date: Day | null;
  status: DeliveryStatus;
  confirm_code: string;
  proof_photo_url: string;
  cash_collected: number;
  failure_reason: string;
  delivered_at: IsoDate | null;
  created_at: IsoDate;
}

/** Remise des espèces d'un livreur en fin de journée (LIV-06) */
export interface CashHandover {
  id: Id;
  courier_id: Id;
  day: Day;
  amount_handed: number;
  received_by: Id;
  note: string;
  created_at: IsoDate;
}

export interface NotificationState {
  user_id: Id;
  key: string;
  read_at: IsoDate | null;
  done_at: IsoDate | null;
}

export interface AuditEntry {
  id: Id;
  actor_id: Id | null;
  action: string;
  entity: string;
  entity_id: Id | null;
  details: Record<string, unknown>;
  created_at: IsoDate;
}

export interface Settings {
  shop_name: string;
  /** Coefficient appliqué au coût de revient pour proposer un prix de vente (ACH-01) */
  price_coefficient: number;
  /** Arrondi des prix de vente proposés, en FCFA */
  price_rounding: number;
  /** Jours après lesquels une réservation non confirmée déclenche une alerte (STK-04) */
  reservation_alert_days: number;
  /** Jours sans vente pour signaler un article qui ne tourne pas (STK-06) */
  slow_moving_days: number;
  /** Jours d'inactivité d'un client (CLI-03) */
  inactive_client_days: number;
  /** Nombre de commandes livrées pour être client fidèle (CLI-03) */
  loyal_client_orders: number;
  /** Panier à partir duquel un client est « gros panier » (CLI-03) */
  big_basket_amount: number;
  /** Nombre de clients VIP dans le classement (CLI-06) */
  vip_count: number;
  /** Numéro WhatsApp de la boutique (format international sans +) */
  shop_whatsapp: string;
  /** Adresse publique du catalogue, pour les liens partagés */
  public_url: string;
}

export const DEFAULT_SETTINGS: Settings = {
  shop_name: 'Maison Souskan',
  price_coefficient: 2,
  price_rounding: 100,
  reservation_alert_days: 7,
  slow_moving_days: 60,
  inactive_client_days: 90,
  loyal_client_orders: 3,
  big_basket_amount: 100000,
  vip_count: 10,
  shop_whatsapp: '',
  public_url: '',
};

/** Photographie complète des données visibles par l'utilisateur connecté. */
export interface ShopState {
  settings: Settings;
  profiles: Profile[];
  lots: Lot[];
  articles: Article[];
  article_costs: ArticleCost[];
  variants: Variant[];
  locations: Location[];
  stock_movements: StockMovement[];
  clients: Client[];
  reservations: Reservation[];
  orders: Order[];
  order_items: OrderItem[];
  order_item_costs: OrderItemCost[];
  installments: Installment[];
  payments: Payment[];
  delivery_zones: DeliveryZone[];
  deliveries: Delivery[];
  cash_handovers: CashHandover[];
  notification_states: NotificationState[];
  audit_log: AuditEntry[];
  /**
   * Disponibilités calculées par le serveur. Renseigné pour les vendeurs et livreurs, qui ne voient pas
   * les mouvements, réservations et commandes des autres : `stockLevels` l'utilise alors comme base.
   */
  stock_snapshot?: StockSnapshotRow[] | null;
}

export interface StockSnapshotRow {
  variant_id: Id;
  location_id: Id;
  on_hand: number;
  reserved: number;
  committed: number;
  available: number;
}

export function emptyState(settings: Partial<Settings> = {}): ShopState {
  return {
    settings: { ...DEFAULT_SETTINGS, ...settings },
    profiles: [],
    lots: [],
    articles: [],
    article_costs: [],
    variants: [],
    locations: [],
    stock_movements: [],
    clients: [],
    reservations: [],
    orders: [],
    order_items: [],
    order_item_costs: [],
    installments: [],
    payments: [],
    delivery_zones: [],
    deliveries: [],
    cash_handovers: [],
    notification_states: [],
    audit_log: [],
  };
}
