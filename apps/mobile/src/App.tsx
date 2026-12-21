import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { notificationsFor, type Role } from '@maison-souskan/core';
import { ShopProvider, useShop } from './shop';
import { C, s } from './ui';
import { LoginScreen, InactiveScreen } from './screens/Login';
import { ArticlesScreen } from './screens/Articles';
import { ReservationsScreen } from './screens/Reservations';
import { OrdersScreen } from './screens/Orders';
import { DeliveriesScreen } from './screens/Deliveries';
import { StockScreen } from './screens/Stock';
import { NotificationsScreen } from './screens/Notifications';
import { AccountScreen } from './screens/Account';

export type TabKey = 'articles' | 'reservations' | 'commandes' | 'livraisons' | 'stock' | 'notifications' | 'compte';

const TAB_LABELS: Record<TabKey, [string, string]> = {
  articles: ['👗', 'Articles'],
  reservations: ['🔖', 'Réservations'],
  commandes: ['🧾', 'Commandes'],
  livraisons: ['🛵', 'Livraisons'],
  stock: ['📦', 'Stock'],
  notifications: ['🔔', 'Alertes'],
  compte: ['👤', 'Compte'],
};

/** Onglets selon le rôle : l'application mobile sert surtout au terrain */
const TABS_BY_ROLE: Record<Role, TabKey[]> = {
  vendeur: ['articles', 'reservations', 'commandes', 'notifications', 'compte'],
  livreur: ['livraisons', 'notifications', 'compte'],
  stock: ['stock', 'articles', 'commandes', 'livraisons', 'compte'],
  gerant: ['commandes', 'articles', 'livraisons', 'stock', 'notifications', 'compte'],
  associe: ['commandes', 'articles', 'notifications', 'compte'],
  acheteuse: ['articles', 'compte'],
};

export function App() {
  return (
    <SafeAreaProvider>
      <ShopProvider>
        <StatusBar style="dark" />
        <Root />
      </ShopProvider>
    </SafeAreaProvider>
  );
}

function Root() {
  const { ready, user, toast, state, now, online, pending } = useShop();
  const [tab, setTab] = useState<TabKey | null>(null);

  if (!ready) {
    return (
      <View style={[s.screen, { justifyContent: 'center' }]}>
        <ActivityIndicator color={C.accent} size="large" />
      </View>
    );
  }
  if (!user) return <LoginScreen />;
  if (!user.active) return <InactiveScreen />;

  const tabs = TABS_BY_ROLE[user.role];
  const current = tab && tabs.includes(tab) ? tab : tabs[0]!;
  const unread = notificationsFor(state, user, now).filter((n) => !n.read && !n.done).length;

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      {(!online || pending > 0) && (
        <View style={{ backgroundColor: online ? '#2c6fad1A' : '#b8620a1A', padding: 6 }}>
          <Text style={{ textAlign: 'center', color: online ? C.blue : C.orange, fontSize: 13, fontWeight: '600' }}>
            {online ? `Envoi de ${pending} action(s) en attente…` : `Hors connexion${pending ? ` · ${pending} action(s) en attente` : ''} — vous pouvez continuer à travailler`}
          </Text>
        </View>
      )}
      <View style={{ flex: 1 }}>
        {current === 'articles' && <ArticlesScreen />}
        {current === 'reservations' && <ReservationsScreen />}
        {current === 'commandes' && <OrdersScreen />}
        {current === 'livraisons' && <DeliveriesScreen />}
        {current === 'stock' && <StockScreen />}
        {current === 'notifications' && <NotificationsScreen />}
        {current === 'compte' && <AccountScreen />}
      </View>
      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: C.border, backgroundColor: C.card }}>
        {tabs.map((t) => (
          <Pressable key={t} accessibilityRole="tab" onPress={() => setTab(t)} style={{ flex: 1, alignItems: 'center', paddingVertical: 8 }}>
            <Text style={{ fontSize: 20 }}>{TAB_LABELS[t][0]}</Text>
            <Text style={{ fontSize: 11, color: current === t ? C.accent : C.text2, fontWeight: current === t ? '700' : '400' }}>
              {TAB_LABELS[t][1]}
              {t === 'notifications' && unread > 0 ? ` (${unread})` : ''}
            </Text>
          </Pressable>
        ))}
      </View>
      {toast && (
        <View style={{ position: 'absolute', bottom: 80, left: 16, right: 16, backgroundColor: toast.kind === 'ok' ? C.green : C.red, borderRadius: 10, padding: 12 }} accessibilityLiveRegion="polite">
          <Text style={{ color: '#fff', fontWeight: '600' }}>{toast.message}</Text>
        </View>
      )}
    </SafeAreaView>
  );
}
