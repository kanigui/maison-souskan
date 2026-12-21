import { Alert, ScrollView, Text, View } from 'react-native';
import { ROLE_LABELS } from '@maison-souskan/core';
import { isDemo, useShop } from '../shop';
import { Button, Card, Select, s } from '../ui';

export function AccountScreen() {
  const { user, state, remote, online, pending, refresh, switchDemoUser, resetDemo } = useShop();
  return (
    <ScrollView contentContainerStyle={s.pad}>
      <Text style={s.h1}>Mon compte</Text>
      <Card>
        <Text style={s.bold}>{user!.full_name}</Text>
        <Text style={s.muted}>{ROLE_LABELS[user!.role]}{user!.phone ? ` · ${user!.phone}` : ''}</Text>
      </Card>
      <Card>
        <Text style={s.h3}>Synchronisation</Text>
        <Text style={s.text}>{online ? 'Connecté au réseau' : 'Hors connexion'}</Text>
        <Text style={[s.muted, { marginBottom: 10 }]}>{pending ? `${pending} action(s) en attente d'envoi` : 'Toutes les actions sont envoyées.'}</Text>
        <Button title="Synchroniser maintenant" onPress={() => void refresh()} />
      </Card>
      {isDemo && (
        <Card>
          <Text style={s.h3}>Mode démonstration</Text>
          <Text style={[s.muted, { marginBottom: 10 }]}>Données fictives, enregistrées sur ce téléphone. Changez de rôle pour essayer chaque écran.</Text>
          <Select label="Voir l'application en tant que" value={user!.id} onChange={(id) => void switchDemoUser(id)} options={state.profiles.map((p) => ({ value: p.id, label: p.full_name, sub: ROLE_LABELS[p.role] }))} />
          <Button title="Réinitialiser les données" onPress={() => Alert.alert('Réinitialiser', 'Remettre les données de démonstration à zéro ?', [{ text: 'Annuler', style: 'cancel' }, { text: 'Réinitialiser', style: 'destructive', onPress: () => void resetDemo() }])} />
        </Card>
      )}
      {remote && (
        <View style={{ marginTop: 8 }}>
          <Button
            kind="danger"
            title="Se déconnecter"
            onPress={() =>
              pending
                ? Alert.alert('Actions en attente', `${pending} action(s) ne sont pas encore envoyées. Reconnectez-vous au réseau avant de vous déconnecter.`)
                : void remote.signOut()
            }
          />
        </View>
      )}
      <Text style={[s.muted, { marginTop: 20, textAlign: 'center' }]}>Maison Souskan · version 1.0.0</Text>
    </ScrollView>
  );
}
