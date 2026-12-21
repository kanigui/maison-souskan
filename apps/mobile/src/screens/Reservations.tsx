import { useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { daysBetween, formatDate } from '@maison-souskan/core';
import { useShop } from '../shop';
import { Badge, Button, C, Card, Empty, Select, Sheet, s } from '../ui';
import { clientName, variantName } from '../labels';
import { NewOrderSheet } from './Orders';

const REASONS = ['Le client a changé d’avis', 'Client injoignable', 'Taille ou couleur ne convient pas', 'Prix trop élevé', 'Article trouvé ailleurs', 'Autre'];

export function ReservationsScreen() {
  const { state, user, now, run } = useShop();
  const [converting, setConverting] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const days = state.settings.reservation_alert_days;
  const list = state.reservations
    .filter((r) => r.status === 'active' && (user!.role !== 'vendeur' || r.seller_id === user!.id))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={list}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ padding: 14 }}
        ListHeaderComponent={<><Text style={s.h1}>Réservations</Text><Text style={[s.muted, { marginBottom: 10 }]}>Alerte après {days} jours. Réservez depuis l'onglet Articles.</Text></>}
        ListEmptyComponent={<Empty text="Aucune réservation en cours." />}
        renderItem={({ item: r }) => {
          const age = daysBetween(r.created_at, now);
          return (
            <Card>
              <View style={s.between}>
                <Text style={[s.bold, { flex: 1 }]}>{variantName(state, r.variant_id)}{r.qty > 1 ? ` × ${r.qty}` : ''}</Text>
                <Badge label={`${age} j`} color={age >= days ? C.red : C.blue} />
              </View>
              <Text style={s.muted}>{clientName(state, r.client_id)} · depuis le {formatDate(r.created_at)}</Text>
              <View style={[s.row, { marginTop: 10 }]}>
                <View style={{ flex: 1 }}><Button small kind="primary" title="Transformer en commande" onPress={() => setConverting(r.id)} /></View>
                <Button small kind="danger" title="Désistement" onPress={() => { setReason(''); setCancelling(r.id); }} />
              </View>
            </Card>
          );
        }}
      />
      {converting && <NewOrderSheet reservationId={converting} onClose={() => setConverting(null)} />}
      {cancelling && (
        <Sheet visible title="Désistement" onClose={() => setCancelling(null)}>
          <Select label="Motif" value={reason} onChange={setReason} options={REASONS.map((x) => ({ value: x, label: x }))} />
          <Text style={[s.muted, { marginBottom: 12 }]}>L'article redevient disponible à la vente.</Text>
          <Button kind="primary" title="Confirmer" disabled={!reason} onPress={async () => { if (await run({ type: 'cancel_reservation', reservation_id: cancelling, reason }, "L'article est remis en vente")) setCancelling(null); }} />
        </Sheet>
      )}
    </View>
  );
}
