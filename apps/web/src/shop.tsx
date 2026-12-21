import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createClient } from '@supabase/supabase-js';
import {
  DomainError,
  MemoryStore,
  SupabaseStore,
  seedState,
  type Command,
  type Profile,
  type ShopState,
  type ShopStore,
} from '@maison-souskan/core';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase = url && anonKey ? createClient(url, anonKey) : null;
export const isDemo = !supabase;

const DEMO_KEY = 'maison-souskan-demo';

function createStore(): ShopStore {
  if (supabase) return new SupabaseStore(supabase);
  const saved = localStorage.getItem(DEMO_KEY);
  const user = localStorage.getItem(`${DEMO_KEY}:user`) ?? 'u-gerant';
  const state = saved ? (JSON.parse(saved) as ShopState) : seedState();
  return new MemoryStore(state, user, { storage: localStorage, key: DEMO_KEY });
}

interface ShopContextValue {
  store: ShopStore;
  state: ShopState;
  user: Profile | null;
  ready: boolean;
  now: string;
  /** Exécute une commande ; affiche l'erreur et renvoie false si elle est refusée */
  run: (cmd: Command, success?: string) => Promise<boolean>;
  toast: { message: string; kind: 'ok' | 'error' } | null;
  notify: (message: string, kind?: 'ok' | 'error') => void;
}

const ShopContext = createContext<ShopContextValue | null>(null);

export function ShopProvider({ children }: { children: ReactNode }) {
  const store = useMemo(createStore, []);
  const [state, setState] = useState(store.getState());
  const [user, setUser] = useState(store.currentUser());
  const [ready, setReady] = useState(isDemo);
  const [toast, setToast] = useState<ShopContextValue['toast']>(null);
  const [now, setNow] = useState(() => new Date().toISOString());

  useEffect(() => {
    const off = store.subscribe((s) => {
      setState(s);
      setUser(store.currentUser());
    });
    if (supabase) {
      store.refresh().finally(() => setReady(true));
      const { data } = supabase.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') void store.refresh();
      });
      // Actualisation régulière (les autres utilisateurs travaillent en même temps)
      const timer = setInterval(() => document.visibilityState === 'visible' && void store.refresh(), 60_000);
      return () => {
        off();
        data.subscription.unsubscribe();
        clearInterval(timer);
      };
    }
    return off;
  }, [store]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date().toISOString()), 60_000);
    return () => clearInterval(t);
  }, []);

  const notify = useCallback((message: string, kind: 'ok' | 'error' = 'ok') => {
    setToast({ message, kind });
    setTimeout(() => setToast((t) => (t?.message === message ? null : t)), kind === 'error' ? 6000 : 3000);
  }, []);

  const run = useCallback(
    async (cmd: Command, success?: string) => {
      try {
        await store.execute(cmd);
        setNow(new Date().toISOString());
        if (success) notify(success);
        return true;
      } catch (e) {
        notify(e instanceof DomainError ? e.message : `Erreur technique : ${(e as Error).message}`, 'error');
        return false;
      }
    },
    [store, notify],
  );

  const value = useMemo(() => ({ store, state, user, ready, now, run, toast, notify }), [store, state, user, ready, now, run, toast, notify]);
  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop() {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error('useShop hors de ShopProvider');
  return ctx;
}

export function switchDemoUser(store: ShopStore, userId: string) {
  if (store instanceof MemoryStore) {
    localStorage.setItem(`${DEMO_KEY}:user`, userId);
    store.switchUser(userId);
  }
}

export async function resetDemo(store: ShopStore) {
  if (store instanceof MemoryStore) await store.reset(seedState());
}
