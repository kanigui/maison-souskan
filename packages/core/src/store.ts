/**
 * Accès aux données. Trois implémentations du même contrat :
 *  - MemoryStore : démonstration et tests, tout en local ;
 *  - SupabaseStore : production (lecture des tables filtrées par les droits, écriture par fonctions SQL) ;
 *  - OfflineStore : enveloppe SupabaseStore pour le mobile, avec file d'attente hors connexion.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { applyCommand, DomainError, type Command } from './commands';
import { emptyState, type Profile, type ShopState, DEFAULT_SETTINGS } from './types';

export type Listener = (state: ShopState) => void;

export interface ShopStore {
  readonly mode: 'demo' | 'supabase' | 'offline';
  getState(): ShopState;
  currentUser(): Profile | null;
  subscribe(listener: Listener): () => void;
  refresh(): Promise<void>;
  /** Exécute une commande. Lève DomainError avec un message en français si elle est refusée. */
  execute(cmd: Command): Promise<void>;
  /** Commandes en attente d'envoi (mode hors connexion) */
  pendingCount(): number;
}

abstract class BaseStore {
  protected state: ShopState = emptyState();
  protected listeners = new Set<Listener>();
  getState() {
    return this.state;
  }
  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  protected emit() {
    for (const l of this.listeners) l(this.state);
  }
  pendingCount() {
    return 0;
  }
}

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null> | string | null;
  setItem(key: string, value: string): Promise<void> | void;
}

/* ------------------------------------------------------------------ */

export class MemoryStore extends BaseStore implements ShopStore {
  readonly mode = 'demo' as const;
  private userId: string;
  constructor(
    initial: ShopState,
    userId: string,
    private storage?: { storage: KeyValueStorage; key: string },
    private clock: () => Date = () => new Date(),
  ) {
    super();
    this.state = initial;
    this.userId = userId;
  }
  currentUser() {
    return this.state.profiles.find((p) => p.id === this.userId) ?? null;
  }
  /** Démonstration : changer de rôle pour voir l'application comme un vendeur, un livreur… */
  switchUser(userId: string) {
    this.userId = userId;
    this.emit();
  }
  async refresh() {
    if (!this.storage) return;
    const raw = await this.storage.storage.getItem(this.storage.key);
    if (raw) {
      const saved = JSON.parse(raw) as ShopState;
      this.state = { ...emptyState(), ...saved, settings: { ...DEFAULT_SETTINGS, ...saved.settings } };
      this.emit();
    }
  }
  async execute(cmd: Command) {
    const user = this.currentUser();
    if (!user) throw new DomainError('Utilisateur inconnu.');
    this.state = applyCommand(this.state, cmd, { user_id: user.id, role: user.role, now: this.clock().toISOString() });
    if (this.storage) await this.storage.storage.setItem(this.storage.key, JSON.stringify(this.state));
    this.emit();
  }
  async reset(state: ShopState) {
    this.state = state;
    if (this.storage) await this.storage.storage.setItem(this.storage.key, JSON.stringify(this.state));
    this.emit();
  }
}

/* ------------------------------------------------------------------ */

/** Tables lues au chargement. Les droits (RLS) filtrent ce que chaque rôle reçoit. */
const TABLES = [
  'profiles',
  'lots',
  'articles',
  'article_costs',
  'variants',
  'locations',
  'stock_movements',
  'clients',
  'reservations',
  'orders',
  'order_items',
  'order_item_costs',
  'installments',
  'payments',
  'delivery_zones',
  'deliveries',
  'cash_handovers',
  'notification_states',
  'audit_log',
] as const;

const PAGE = 1000;

export class SupabaseStore extends BaseStore implements ShopStore {
  readonly mode = 'supabase' as const;
  private profile: Profile | null = null;
  constructor(public readonly client: SupabaseClient) {
    super();
  }
  currentUser() {
    return this.profile;
  }

  private async fetchAll(table: string): Promise<unknown[]> {
    const rows: unknown[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.client.from(table).select('*').range(from, from + PAGE - 1);
      if (error) throw new Error(`${table} : ${error.message}`);
      rows.push(...(data ?? []));
      if (!data || data.length < PAGE) break;
    }
    return rows;
  }

  async refresh() {
    // getSession lit la session enregistrée sur l'appareil : sans réseau, on ne se croit pas déconnecté
    const { data: sess } = await this.client.auth.getSession();
    const auth = { user: sess.session?.user ?? null };
    if (!auth.user) {
      this.profile = null;
      this.state = emptyState();
      this.emit();
      return;
    }
    const results = await Promise.all(TABLES.map((t) => this.fetchAll(t)));
    const next = emptyState() as unknown as Record<string, unknown>;
    TABLES.forEach((t, i) => (next[t] = results[i]));
    const { data: settingsRows } = await this.client.from('settings').select('key,value');
    const settings = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
    for (const r of (settingsRows ?? []) as { key: string; value: unknown }[]) settings[r.key] = r.value;
    next.settings = settings;
    this.state = next as unknown as ShopState;
    this.profile = this.state.profiles.find((p) => p.id === auth.user!.id) ?? null;
    // Vendeurs et livreurs ne voient pas tout le stock : disponibilités calculées par le serveur
    if (this.profile && ['vendeur', 'livreur', 'acheteuse'].includes(this.profile.role)) {
      const { data, error } = await this.client.rpc('stock_levels');
      if (error) throw new Error(`stock_levels : ${error.message}`);
      this.state.stock_snapshot = data as ShopState['stock_snapshot'];
    }
    this.emit();
  }

  /** Envoie la commande à la fonction SQL `cmd_<type>` sans recharger. */
  async send(cmd: Command) {
    const { error } = await this.client.rpc(`cmd_${cmd.type}`, { p: cmd });
    if (error) {
      // Les fonctions SQL lèvent les erreurs métier avec le code P0001 et un message en français
      if (error.code === 'P0001') throw new DomainError(error.message);
      throw new Error(error.message);
    }
  }

  async execute(cmd: Command) {
    await this.send(cmd);
    await this.refresh();
  }

  async signIn(email: string, password: string) {
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw new DomainError(error.message === 'Invalid login credentials' ? 'Adresse ou mot de passe incorrect.' : error.message);
    await this.refresh();
  }

  async signOut() {
    await this.client.auth.signOut();
    await this.refresh();
  }
}

/* ------------------------------------------------------------------ */

interface QueuedCommand {
  cmd: Command;
  queued_at: string;
}

/**
 * Mode hors connexion du mobile : chaque commande est appliquée tout de suite sur la copie locale
 * (le livreur voit sa livraison confirmée), mise en file, puis envoyée au serveur dès que le réseau revient.
 * Si le serveur refuse une commande (ex. dernier article vendu entre-temps), elle est retirée de la file
 * et signalée dans `rejected`.
 */
export class OfflineStore extends BaseStore implements ShopStore {
  readonly mode = 'offline' as const;
  private queue: QueuedCommand[] = [];
  private flushing = false;
  rejected: { cmd: Command; message: string }[] = [];

  constructor(
    private remote: SupabaseStore,
    private storage: KeyValueStorage,
    private key = 'maison-souskan',
  ) {
    super();
    remote.subscribe((s) => {
      this.state = this.replayQueue(s);
      this.emit();
    });
  }

  currentUser() {
    return this.remote.currentUser();
  }
  pendingCount() {
    return this.queue.length;
  }

  /** Charge la copie locale et la file (au démarrage, même sans réseau). */
  async restore() {
    const [snap, q] = await Promise.all([this.storage.getItem(`${this.key}:state`), this.storage.getItem(`${this.key}:queue`)]);
    if (q) this.queue = JSON.parse(q);
    if (snap) {
      const saved = JSON.parse(snap) as { state: ShopState; profile: Profile | null };
      this.state = saved.state;
      (this.remote as unknown as { profile: Profile | null }).profile ??= saved.profile;
      this.state = this.replayQueue(this.state);
      this.emit();
    }
  }

  private replayQueue(base: ShopState): ShopState {
    const user = this.remote.currentUser();
    if (!user) return base;
    let s = base;
    for (const q of this.queue) {
      try {
        s = applyCommand(s, q.cmd, { user_id: user.id, role: user.role, now: q.queued_at });
      } catch {
        /* sera tranché par le serveur */
      }
    }
    return s;
  }

  private async persist() {
    await this.storage.setItem(`${this.key}:queue`, JSON.stringify(this.queue));
    await this.storage.setItem(`${this.key}:state`, JSON.stringify({ state: this.remote.getState(), profile: this.remote.currentUser() }));
  }

  async refresh() {
    await this.flush();
    try {
      await this.remote.refresh();
      await this.persist();
    } catch {
      /* hors connexion : on garde la copie locale */
    }
  }

  async execute(cmd: Command) {
    const user = this.currentUser();
    if (!user) throw new DomainError('Connectez-vous une première fois avec du réseau.');
    const queued_at = new Date().toISOString();
    // Contrôle local immédiat : une erreur métier évidente est montrée tout de suite
    this.state = applyCommand(this.state, cmd, { user_id: user.id, role: user.role, now: queued_at });
    this.queue.push({ cmd, queued_at });
    await this.persist();
    this.emit();
    void this.refresh();
  }

  async flush() {
    if (this.flushing) return;
    this.flushing = true;
    try {
      while (this.queue.length) {
        const q = this.queue[0]!;
        try {
          await this.remote.send(q.cmd);
        } catch (e) {
          if (e instanceof DomainError) this.rejected.push({ cmd: q.cmd, message: e.message });
          else throw e; // réseau : on réessaiera
        }
        this.queue.shift();
        await this.storage.setItem(`${this.key}:queue`, JSON.stringify(this.queue));
      }
    } catch {
      /* hors connexion */
    } finally {
      this.flushing = false;
    }
  }
}
