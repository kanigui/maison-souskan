import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { createClient } from '@supabase/supabase-js';
import {
  DomainError,
  MemoryStore,
  OfflineStore,
  SupabaseStore,
  seedState,
  type Command,
  type Profile,
  type ShopState,
  type ShopStore,
} from '@maison-souskan/core';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

export const supabase =
  url && anonKey
    ? createClient(url, anonKey, { auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false } })
    : null;
export const isDemo = !supabase;

const DEMO_KEY = 'maison-souskan-demo';

interface Ctx {
  store: ShopStore;
  remote: SupabaseStore | null;
  state: ShopState;
  user: Profile | null;
  ready: boolean;
  online: boolean;
  pending: number;
  now: string;
  run: (cmd: Command, success?: string) => Promise<boolean>;
  toast: { message: string; kind: 'ok' | 'error' } | null;
  notify: (message: string, kind?: 'ok' | 'error') => void;
  refresh: () => Promise<void>;
  switchDemoUser: (id: string) => Promise<void>;
  resetDemo: () => Promise<void>;
}

const ShopContext = createContext<Ctx | null>(null);

export function ShopProvider({ children }: { children: ReactNode }) {
  const { store, remote } = useMemo(() => {
    if (supabase) {
      const remote = new SupabaseStore(supabase);
      return { store: new OfflineStore(remote, AsyncStorage, 'maison-souskan') as ShopStore, remote };
    }
    return { store: new MemoryStore(seedState(), 'u-gerant', { storage: AsyncStorage, key: DEMO_KEY }) as ShopStore, remote: null };
  }, []);
  const [state, setState] = useState(store.getState());
  const [user, setUser] = useState<Profile | null>(store.currentUser());
  const [ready, setReady] = useState(false);
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [toast, setToast] = useState<Ctx['toast']>(null);
  const [now, setNow] = useState(() => new Date().toISOString());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((message: string, kind: 'ok' | 'error' = 'ok') => {
    setToast({ message, kind });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), kind === 'error' ? 6000 : 2500);
  }, []);

  useEffect(() => {
    const off = store.subscribe((s) => {
      setState(s);
      setUser(store.currentUser());
      setPending(store.pendingCount());
    });
    (async () => {
      if (store instanceof MemoryStore) {
        await store.refresh();
        const saved = await AsyncStorage.getItem(`${DEMO_KEY}:user`);
        if (saved) store.switchUser(saved);
      } else if (store instanceof OfflineStore) {
        await store.restore();
        await store.refresh();
      }
      setUser(store.currentUser());
      setState(store.getState());
      setReady(true);
    })();
    // Retour du réseau : envoi des actions en attente puis rechargement
    const unsubNet = NetInfo.addEventListener((s) => {
      const isOnline = !!s.isConnected && s.isInternetReachable !== false;
      setOnline(isOnline);
      if (isOnline && store instanceof OfflineStore) void store.refresh().then(() => setPending(store.pendingCount()));
    });
    const auth = supabase?.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') void store.refresh();
    });
    const clock = setInterval(() => setNow(new Date().toISOString()), 60_000);
    return () => {
      off();
      unsubNet();
      auth?.data.subscription.unsubscribe();
      clearInterval(clock);
    };
  }, [store]);

  const run = useCallback(
    async (cmd: Command, success?: string) => {
      try {
        await store.execute(cmd);
        setNow(new Date().toISOString());
        setPending(store.pendingCount());
        if (success) notify(store.pendingCount() > 0 ? `${success} (sera envoyé au retour du réseau)` : success);
        if (store instanceof OfflineStore && store.rejected.length) {
          const r = store.rejected.splice(0);
          notify(`Refusé par le serveur : ${r.map((x) => x.message).join(' ; ')}`, 'error');
        }
        return true;
      } catch (e) {
        notify(e instanceof DomainError ? e.message : `Erreur technique : ${(e as Error).message}`, 'error');
        return false;
      }
    },
    [store, notify],
  );

  const refresh = useCallback(async () => {
    await store.refresh();
    setNow(new Date().toISOString());
    setPending(store.pendingCount());
    if (store instanceof OfflineStore && store.rejected.length) {
      const r = store.rejected.splice(0);
      notify(`Refusé par le serveur : ${r.map((x) => x.message).join(' ; ')}`, 'error');
    }
  }, [store, notify]);

  const switchDemoUser = useCallback(
    async (id: string) => {
      if (store instanceof MemoryStore) {
        await AsyncStorage.setItem(`${DEMO_KEY}:user`, id);
        store.switchUser(id);
      }
    },
    [store],
  );
  const resetDemo = useCallback(async () => {
    if (store instanceof MemoryStore) await store.reset(seedState());
  }, [store]);

  const value = useMemo(
    () => ({ store, remote, state, user, ready, online, pending, now, run, toast, notify, refresh, switchDemoUser, resetDemo }),
    [store, remote, state, user, ready, online, pending, now, run, toast, notify, refresh, switchDemoUser, resetDemo],
  );
  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop() {
  const c = useContext(ShopContext);
  if (!c) throw new Error('useShop hors de ShopProvider');
  return c;
}
