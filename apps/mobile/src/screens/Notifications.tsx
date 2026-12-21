import { FlatList, Text, View } from 'react-native';
import { notificationsFor } from '@maison-souskan/core';
import { useShop } from '../shop';
import { Button, C, Card, Empty, s } from '../ui';

const COLORS = { urgent: C.red, a_traiter: C.orange, information: C.blue } as const;
const LABELS = { urgent: 'Urgent', a_traiter: 'À traiter', information: 'Information' } as const;

export function NotificationsScreen() {
  const { state, user, now, run } = useShop();
  const list = notificationsFor(state, user!, now).filter((n) => !n.done);
  return (
    <FlatList
      data={list}
      keyExtractor={(n) => n.key}
      contentContainerStyle={{ padding: 14 }}
      ListHeaderComponent={<Text style={s.h1}>Alertes</Text>}
      ListEmptyComponent={<Empty text="Tout est à jour." />}
      renderItem={({ item: n }) => (
        <Card style={{ borderLeftWidth: 4, borderLeftColor: COLORS[n.level], opacity: n.read ? 0.65 : 1 }}>
          <Text style={[s.muted, { color: COLORS[n.level], fontWeight: '700' }]}>{LABELS[n.level]}</Text>
          <Text style={s.bold}>{n.title}</Text>
          <Text style={s.muted}>{n.body}</Text>
          <View style={[s.row, { marginTop: 8 }]}>
            {!n.read && <Button small title="Lu" onPress={() => run({ type: 'mark_notification', key: n.key, read: true })} />}
            <Button small title="Traité" onPress={() => run({ type: 'mark_notification', key: n.key, done: true })} />
          </View>
        </Card>
      )}
    />
  );
}
