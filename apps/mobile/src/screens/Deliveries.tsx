import { useState } from 'react';
import { FlatList, Linking, RefreshControl, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {
  DELIVERY_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  can,
  cashReconciliation,
  deliveryStepText,
  formatDate,
  formatFCFA,
  newId,
  orderTotals,
  toDay,
  whatsappLink,
  type Delivery,
  type PaymentMethod,
} from '@maison-souskan/core';
import { supabase, useShop } from '../shop';
import { Badge, Button, C, Card, Empty, Field, Select, Sheet, onlyDigits, s } from '../ui';
import { open, userName, variantName } from '../labels';

/** Écran du livreur : tournée du jour, remise du colis avec code ou photo, encaissement (LIV-03, LIV-04) */
export function DeliveriesScreen() {
  const { state, user, now, refresh } = useShop();
  const [confirming, setConfirming] = useState<Delivery | null>(null);
  const [failing, setFailing] = useState<Delivery | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const today = toDay(now);
  const mine = (d: Delivery) => user!.role !== 'livreur' || d.courier_id === user!.id;
  const open_ = state.deliveries
    .filter((d) => mine(d) && ['a_planifier', 'planifiee', 'en_route'].includes(d.status) && (!d.scheduled_date || d.scheduled_date <= today))
    .sort((a, b) => (a.scheduled_date ?? '').localeCompare(b.scheduled_date ?? ''));
  const done = state.deliveries.filter((d) => mine(d) && d.status === 'livree' && d.delivered_at && toDay(d.delivered_at) === today);
  const cash = cashReconciliation(state, today).filter((r) => user!.role !== 'livreur' || r.courier_id === user!.id);
  const toCollect = open_.reduce((sum, d) => sum + Math.max(0, orderTotals(state, d.order_id).balance), 0);

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={open_}
        keyExtractor={(d) => d.id}
        contentContainerStyle={{ padding: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }} />}
        ListHeaderComponent={
          <>
            <Text style={s.h1}>Ma tournée</Text>
            <Text style={[s.muted, { marginBottom: 10 }]}>{formatDate(today)} · {open_.length} à livrer · {formatFCFA(toCollect)} à encaisser</Text>
          </>
        }
        ListEmptyComponent={<Empty text="Aucune livraison en attente." />}
        renderItem={({ item }) => <DeliveryCard d={item} onConfirm={() => setConfirming(item)} onFail={() => setFailing(item)} />}
        ListFooterComponent={
          <>
            {done.length > 0 && <Text style={[s.h3, { marginTop: 10 }]}>Livrées aujourd'hui ({done.length})</Text>}
            {done.map((d) => {
              const o = state.orders.find((x) => x.id === d.order_id);
              return <Text key={d.id} style={s.muted}>✓ {o?.number} · {state.clients.find((c) => c.id === o?.client_id)?.name} · {formatFCFA(d.cash_collected)}</Text>;
            })}
            {cash.map((r) => (
              <Card key={r.courier_id} style={{ marginTop: 12 }}>
                <Text style={s.h3}>Espèces du jour {user!.role !== 'livreur' ? `· ${userName(state, r.courier_id)}` : ''}</Text>
                <View style={s.between}><Text style={s.text}>Encaissées</Text><Text style={s.bold}>{formatFCFA(r.collected)}</Text></View>
                <View style={s.between}><Text style={s.text}>Remises à la boutique</Text><Text style={s.bold}>{formatFCFA(r.handed)}</Text></View>
                <View style={s.between}><Text style={s.text}>À remettre</Text><Text style={[s.bold, { color: r.gap > 0 ? C.red : C.green }]}>{formatFCFA(r.gap)}</Text></View>
              </Card>
            ))}
          </>
        }
      />
      {confirming && <ConfirmSheet d={confirming} onClose={() => setConfirming(null)} />}
      {failing && <FailSheet d={failing} onClose={() => setFailing(null)} />}
    </View>
  );
}

function DeliveryCard({ d, onConfirm, onFail }: { d: Delivery; onConfirm: () => void; onFail: () => void }) {
  const { state, run, user } = useShop();
  const o = state.orders.find((x) => x.id === d.order_id);
  const c = o && state.clients.find((x) => x.id === o.client_id);
  if (!o) return null;
  const balance = orderTotals(state, o.id).balance;
  const items = state.order_items.filter((i) => i.order_id === o.id);
  const zone = state.delivery_zones.find((z) => z.id === d.zone_id);
  return (
    <Card>
      <View style={s.between}>
        <Text style={[s.bold, { flex: 1 }]}>{c?.name}</Text>
        <Badge label={DELIVERY_STATUS_LABELS[d.status]} color={d.status === 'en_route' ? C.orange : C.blue} />
      </View>
      <Text style={s.muted}>{o.number}{d.scheduled_date ? ` · prévue le ${formatDate(d.scheduled_date)}` : ''}</Text>
      <Text style={[s.text, { marginTop: 4 }]}>📍 {[zone?.name, d.address || c?.address].filter(Boolean).join(' — ')}</Text>
      <Text style={s.muted}>{items.map((i) => `${variantName(state, i.variant_id)} × ${i.qty - i.returned_qty}`).join(', ')}</Text>
      {o.notes ? <Text style={s.muted}>📝 {o.notes}</Text> : null}
      <Text style={[s.bold, { marginTop: 6, color: balance > 0 ? C.text : C.green }]}>{balance > 0 ? `À encaisser : ${formatFCFA(balance)}` : 'Déjà payé'}</Text>
      <View style={[s.row, { marginTop: 10, flexWrap: 'wrap' }]}>
        {c?.whatsapp ? <Button small title="Appeler" onPress={() => void Linking.openURL(`tel:${c.whatsapp}`)} /> : null}
        {c?.whatsapp ? <Button small title="WhatsApp" onPress={() => open(whatsappLink(c.whatsapp, deliveryStepText(state, d, 'en_route')))} /> : null}
        {d.status !== 'en_route' && d.courier_id === user!.id && (
          <Button small title="Démarrer" onPress={() => run({ type: 'update_delivery', delivery_id: d.id, courier_id: d.courier_id, carrier_name: d.carrier_name, scheduled_date: d.scheduled_date, status: 'en_route' }, 'Livraison démarrée')} />
        )}
      </View>
      {can(user!.role, 'livrer') && (
        <View style={[s.row, { marginTop: 8 }]}>
          <View style={{ flex: 1 }}><Button kind="primary" title="Colis remis" onPress={onConfirm} /></View>
          <Button kind="danger" title="Échec" onPress={onFail} />
        </View>
      )}
    </Card>
  );
}

async function takePhoto(): Promise<string | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;
  const r = await ImagePicker.launchCameraAsync({ quality: 0.5, allowsEditing: false });
  if (r.canceled || !r.assets[0]) return null;
  const uri = r.assets[0].uri;
  if (!supabase) return uri;
  // Envoi de la preuve dans le stockage privé « preuves »
  const body = await (await fetch(uri)).arrayBuffer();
  const path = `${new Date().getFullYear()}/${newId()}.jpg`;
  const { error } = await supabase.storage.from('preuves').upload(path, body, { contentType: 'image/jpeg' });
  if (error) throw new Error(error.message);
  return `preuves/${path}`;
}

function ConfirmSheet({ d, onClose }: { d: Delivery; onClose: () => void }) {
  const { state, run, notify, online } = useShop();
  const o = state.orders.find((x) => x.id === d.order_id)!;
  const balance = orderTotals(state, o.id).balance;
  const [code, setCode] = useState('');
  const [photo, setPhoto] = useState('');
  const [cash, setCash] = useState(String(o.payment_mode === 'echelonne' ? 0 : balance));
  const [method, setMethod] = useState<PaymentMethod>('especes');
  const [busy, setBusy] = useState(false);
  const shoot = async () => {
    setBusy(true);
    try {
      const p = await takePhoto();
      if (p) setPhoto(p);
    } catch (e) {
      notify(`Photo non envoyée : ${(e as Error).message}. Utilisez le code du client.`, 'error');
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (await run({ type: 'confirm_delivery', delivery_id: d.id, code, photo_url: photo || undefined, cash_collected: Number(cash) || 0, method, payment_id: newId() }, 'Livraison confirmée')) onClose();
  };
  return (
    <Sheet visible title="Remise du colis" onClose={onClose}>
      <Field label="Code à 4 chiffres donné par le client" value={code} onChangeText={(t) => setCode(onlyDigits(t).slice(0, 4))} keyboardType="number-pad" style={[s.input, { fontSize: 28, letterSpacing: 12, textAlign: 'center' }]} />
      <Button title={photo ? 'Photo ajoutée ✓' : 'Ou prendre une photo de la remise'} onPress={shoot} disabled={busy || (!online && !!supabase)} />
      <View style={{ height: 12 }} />
      <Field label={`Montant encaissé (dû : ${formatFCFA(balance)})`} value={cash} onChangeText={(t) => setCash(onlyDigits(t))} keyboardType="number-pad" />
      <Select label="Moyen de paiement" value={method} onChange={setMethod} options={(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))} />
      <Button kind="primary" title="Confirmer la livraison" onPress={save} disabled={busy || (!code && !photo)} />
    </Sheet>
  );
}

function FailSheet({ d, onClose }: { d: Delivery; onClose: () => void }) {
  const { run } = useShop();
  const [reason, setReason] = useState('');
  return (
    <Sheet visible title="Échec de livraison" onClose={onClose}>
      <Select label="Raison" value={reason} onChange={setReason} options={['Client absent', 'Client injoignable', 'Adresse introuvable', 'Le client refuse le colis', 'Le client n’a pas l’argent', 'Autre'].map((x) => ({ value: x, label: x }))} />
      <Button kind="primary" title="Enregistrer" disabled={!reason} onPress={async () => { if (await run({ type: 'fail_delivery', delivery_id: d.id, reason }, 'Échec enregistré')) onClose(); }} />
    </Sheet>
  );
}
