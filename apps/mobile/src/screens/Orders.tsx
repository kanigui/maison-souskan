import { useMemo, useState } from 'react';
import { FlatList, RefreshControl, Text, View } from 'react-native';
import {
  CHANNEL_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_MODE_LABELS,
  PAYMENT_STATUS_LABELS,
  availableQty,
  buildSchedule,
  can,
  formatDate,
  formatFCFA,
  installmentStatuses,
  newId,
  orderTotals,
  paymentStatus,
  receiptText,
  reminderText,
  toDay,
  variantPrice,
  whatsappLink,
  type Channel,
  type Order,
  type OrderStatus,
  type PaymentMethod,
  type PaymentMode,
} from '@maison-souskan/core';
import { useShop } from '../shop';
import { Badge, Button, C, Card, Empty, Field, Money, Select, Sheet, onlyDigits, s } from '../ui';
import { clientName, open, variantName } from '../labels';
import { ClientSelect } from './Clients';

const STATUS_COLOR: Record<OrderStatus, string> = { brouillon: C.text2, confirmee: C.blue, preparee: C.accent, en_livraison: C.orange, livree: C.green, retournee: C.red, annulee: C.red };

export function OrdersScreen() {
  const { state, user, refresh } = useShop();
  const [filter, setFilter] = useState<'en_cours' | 'a_encaisser' | 'toutes'>('en_cours');
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const list = useMemo(
    () =>
      state.orders
        .filter((o) =>
          filter === 'toutes' ? true : filter === 'en_cours' ? ['brouillon', 'confirmee', 'preparee', 'en_livraison'].includes(o.status) : !['annulee', 'brouillon', 'retournee'].includes(o.status) && orderTotals(state, o.id).balance > 0,
        )
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [state, filter],
  );
  return (
    <View style={{ flex: 1 }}>
      <View style={{ padding: 14, paddingBottom: 6 }}>
        <View style={s.between}>
          <Text style={s.h1}>Commandes</Text>
          {can(user!.role, 'gerer_commandes') && <Button small kind="primary" title="+ Nouvelle" onPress={() => setCreating(true)} />}
        </View>
        <View style={[s.row, { marginTop: 6 }]}>
          {(['en_cours', 'a_encaisser', 'toutes'] as const).map((f) => (
            <Button key={f} small kind={filter === f ? 'primary' : 'default'} title={f === 'en_cours' ? 'En cours' : f === 'a_encaisser' ? 'À encaisser' : 'Toutes'} onPress={() => setFilter(f)} />
          ))}
        </View>
      </View>
      <FlatList
        data={list}
        keyExtractor={(o) => o.id}
        contentContainerStyle={{ padding: 14, paddingTop: 6 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }} />}
        ListEmptyComponent={<Empty text="Aucune commande." />}
        renderItem={({ item: o }) => <OrderCard order={o} onPress={() => setDetail(o.id)} />}
      />
      {creating && <NewOrderSheet onClose={() => setCreating(false)} onCreated={(id) => setDetail(id)} />}
      {detail && <OrderSheet orderId={detail} onClose={() => setDetail(null)} />}
    </View>
  );
}

function OrderCard({ order: o, onPress }: { order: Order; onPress: () => void }) {
  const { state } = useShop();
  const t = orderTotals(state, o.id);
  const ps = paymentStatus(state, o.id);
  return (
    <Card onPress={onPress}>
      <View style={s.between}>
        <Text style={s.bold}>{clientName(state, o.client_id)}</Text>
        <Money value={t.total} style={{ fontWeight: '700' }} />
      </View>
      <Text style={s.muted}>{o.number} · {formatDate(o.created_at)} · {CHANNEL_LABELS[o.channel]}</Text>
      <View style={[s.row, { marginTop: 6, flexWrap: 'wrap' }]}>
        <Badge label={ORDER_STATUS_LABELS[o.status]} color={STATUS_COLOR[o.status]} />
        <Badge label={PAYMENT_STATUS_LABELS[ps]} color={ps === 'paye' ? C.green : ps === 'partiel' ? C.orange : C.red} />
        {t.balance > 0 && o.status !== 'brouillon' && <Text style={s.muted}>Reste {formatFCFA(t.balance)}</Text>}
      </View>
    </Card>
  );
}

interface Line { id: string; variant_id: string; location_id: string; qty: number; reservation_id?: string }

export function NewOrderSheet({ onClose, onCreated, reservationId }: { onClose: () => void; onCreated?: (id: string) => void; reservationId?: string }) {
  const { state, run, now, user } = useShop();
  const resa = state.reservations.find((r) => r.id === reservationId);
  const [clientId, setClientId] = useState(resa?.client_id ?? '');
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [mode, setMode] = useState<PaymentMode>('livraison');
  const [lines, setLines] = useState<Line[]>(resa ? [{ id: newId(), variant_id: resa.variant_id, location_id: resa.location_id, qty: resa.qty, reservation_id: resa.id }] : []);
  const [zoneId, setZoneId] = useState('');
  const [discount, setDiscount] = useState('');
  const [count, setCount] = useState('2');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const zone = state.delivery_zones.find((z) => z.id === zoneId);
  const itemsTotal = lines.reduce((sum, l) => {
    const v = state.variants.find((x) => x.id === l.variant_id);
    return sum + (v ? variantPrice(state, v) * l.qty : 0);
  }, 0);
  const total = Math.max(0, itemsTotal - (Number(discount) || 0)) + (zone?.fee ?? 0);
  const schedule = mode === 'echelonne' && total > 0 ? buildSchedule(total, Math.max(2, Number(count) || 2), toDay(now), 30) : [];
  const myReservations = state.reservations.filter((r) => r.status === 'active' && r.client_id === clientId && r.seller_id === user!.id && !lines.some((l) => l.reservation_id === r.id));

  const addVariant = (variantId: string) => {
    const loc = state.locations.find((l) => availableQty(state, variantId, l.id) > 0) ?? state.locations[0];
    setLines([...lines, { id: newId(), variant_id: variantId, location_id: loc?.id ?? '', qty: 1 }]);
  };

  const submit = async () => {
    setBusy(true);
    const id = newId();
    const ok = await run(
      {
        type: 'create_order',
        id,
        client_id: clientId,
        channel,
        payment_mode: mode,
        items: lines.map((l) => ({ id: l.id, variant_id: l.variant_id, location_id: l.location_id, qty: l.qty })),
        discount: Number(discount) || 0,
        delivery_fee: zone?.fee ?? 0,
        notes: [notes, zone ? `Zone : ${zone.name}` : ''].filter(Boolean).join(' · '),
        installments: schedule.map((x) => ({ id: newId(), due_date: x.due_date, amount: x.amount })),
        reservation_ids: lines.map((l) => l.reservation_id).filter((x): x is string => !!x),
        confirm: true,
      },
      'Commande confirmée',
    );
    setBusy(false);
    if (ok) {
      onClose();
      onCreated?.(id);
    }
  };

  return (
    <Sheet visible title="Nouvelle commande" onClose={onClose}>
      <ClientSelect value={clientId} onChange={setClientId} />
      {myReservations.map((r) => (
        <Button key={r.id} small title={`+ Réservé : ${variantName(state, r.variant_id)}`} onPress={() => setLines([...lines, { id: newId(), variant_id: r.variant_id, location_id: r.location_id, qty: r.qty, reservation_id: r.id }])} />
      ))}
      <Text style={s.h3}>Articles</Text>
      {lines.map((l, i) => (
        <View key={l.id} style={[s.between, { paddingVertical: 8, borderBottomWidth: 1, borderColor: C.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={s.text}>{variantName(state, l.variant_id)} × {l.qty}</Text>
            {l.reservation_id && <Badge label="Réservé" color={C.blue} />}
          </View>
          {!l.reservation_id && <Button small title="+1" onPress={() => setLines(lines.map((x, k) => (k === i ? { ...x, qty: x.qty + 1 } : x)))} />}
          <Button small kind="danger" title="Retirer" onPress={() => setLines(lines.filter((_, k) => k !== i))} />
        </View>
      ))}
      <Select
        label="Ajouter un article"
        value=""
        onChange={addVariant}
        placeholder="Choisir un article disponible"
        options={state.variants.filter((v) => availableQty(state, v.id) > 0).map((v) => ({ value: v.id, label: variantName(state, v.id), sub: `${formatFCFA(variantPrice(state, v))} · ${availableQty(state, v.id)} dispo.` }))}
      />
      <Select label="Canal" value={channel} onChange={setChannel} options={(Object.keys(CHANNEL_LABELS) as Channel[]).map((c) => ({ value: c, label: CHANNEL_LABELS[c] }))} />
      <Select label="Paiement" value={mode} onChange={setMode} options={(Object.keys(PAYMENT_MODE_LABELS) as PaymentMode[]).map((m) => ({ value: m, label: PAYMENT_MODE_LABELS[m] }))} />
      {mode === 'echelonne' && (
        <>
          <Field label="Nombre de versements (un par mois)" value={count} onChangeText={(t) => setCount(onlyDigits(t))} keyboardType="number-pad" />
          {schedule.map((x) => <Text key={x.seq} style={s.muted}>Versement {x.seq} le {formatDate(x.due_date)} : {formatFCFA(x.amount)}</Text>)}
        </>
      )}
      <Select
        label="Zone de livraison"
        value={zoneId}
        onChange={setZoneId}
        placeholder="Sans livraison / à définir"
        options={state.delivery_zones.map((z) => ({ value: z.id, label: z.name, sub: `${z.area === 'abidjan' ? 'Abidjan' : 'Intérieur'} · ${formatFCFA(z.fee)}` }))}
      />
      <Field label="Remise (FCFA)" value={discount} onChangeText={(t) => setDiscount(onlyDigits(t))} keyboardType="number-pad" />
      <Field label="Notes" value={notes} onChangeText={setNotes} />
      <View style={[s.between, { marginVertical: 10 }]}>
        <Text style={s.bold}>Total à payer</Text>
        <Money value={total} style={{ fontSize: 20, fontWeight: '700' }} />
      </View>
      <Button kind="primary" title="Confirmer la commande" onPress={submit} disabled={busy || !clientId || lines.length === 0} />
    </Sheet>
  );
}

export function OrderSheet({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const { state, user, run, now } = useShop();
  const [paying, setPaying] = useState(false);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('orange_money');
  const [reference, setReference] = useState('');
  const o = state.orders.find((x) => x.id === orderId);
  if (!o) return null;
  const t = orderTotals(state, o.id);
  const client = state.clients.find((c) => c.id === o.client_id);
  const items = state.order_items.filter((i) => i.order_id === o.id);
  const payments = state.payments.filter((p) => p.order_id === o.id);
  const inst = installmentStatuses(state, o.id, toDay(now));
  const role = user!.role;
  const canPay = can(role, 'encaisser') && role !== 'livreur' && t.balance > 0 && !['brouillon', 'annulee', 'retournee'].includes(o.status);

  const pay = async () => {
    if (await run({ type: 'record_payment', id: newId(), order_id: o.id, amount: Number(amount), method, reference }, 'Paiement enregistré')) {
      setPaying(false);
      setReference('');
    }
  };

  return (
    <Sheet visible title={`Commande ${o.number}`} onClose={onClose}>
      <View style={[s.row, { marginBottom: 8, flexWrap: 'wrap' }]}>
        <Badge label={ORDER_STATUS_LABELS[o.status]} color={STATUS_COLOR[o.status]} />
        <Badge label={PAYMENT_STATUS_LABELS[paymentStatus(state, o.id)]} color={C.accent} />
        <Text style={s.muted}>{PAYMENT_MODE_LABELS[o.payment_mode]}</Text>
      </View>
      <Text style={s.bold}>{client?.name}</Text>
      <Text style={[s.muted, { marginBottom: 10 }]}>{client?.whatsapp} · {client?.commune} {client?.address}</Text>
      {items.map((i) => (
        <View key={i.id} style={s.between}>
          <Text style={[s.text, { flex: 1 }]}>{variantName(state, i.variant_id)} × {i.qty - i.returned_qty}</Text>
          <Money value={i.unit_price * (i.qty - i.returned_qty)} />
        </View>
      ))}
      {t.discount > 0 && <View style={s.between}><Text style={s.text}>Remise</Text><Money value={-t.discount} /></View>}
      <View style={s.between}><Text style={s.text}>Livraison</Text><Money value={t.delivery_fee} /></View>
      <View style={[s.between, { marginTop: 4 }]}><Text style={s.bold}>Total</Text><Money value={t.total} style={{ fontWeight: '700' }} /></View>
      <View style={s.between}><Text style={s.bold}>Reste à payer</Text><Money value={t.balance} style={{ fontWeight: '700', color: t.balance > 0 ? C.red : C.green }} /></View>

      {payments.length > 0 && <Text style={[s.h3, { marginTop: 12 }]}>Paiements</Text>}
      {payments.map((p) => <Text key={p.id} style={s.muted}>{formatDate(p.paid_at)} · {PAYMENT_METHOD_LABELS[p.method]} · {formatFCFA(p.amount)}</Text>)}

      {inst.length > 0 && <Text style={[s.h3, { marginTop: 12 }]}>Échéancier</Text>}
      {inst.map((i) => (
        <View key={i.id} style={s.between}>
          <Text style={s.text}>N°{i.seq} · {formatDate(i.due_date)}</Text>
          <Money value={i.amount} />
          <Badge label={i.remaining === 0 ? 'Payé' : i.overdue ? `Retard ${i.days_late} j` : 'À venir'} color={i.remaining === 0 ? C.green : i.overdue ? C.red : C.text2} />
        </View>
      ))}

      <View style={{ gap: 8, marginTop: 14 }}>
        {canPay && !paying && <Button kind="primary" title="Encaisser un paiement" onPress={() => { setAmount(String(inst.find((i) => i.remaining > 0)?.remaining ?? t.balance)); setPaying(true); }} />}
        {paying && (
          <Card>
            <Field label={`Montant (reste ${formatFCFA(t.balance)})`} value={amount} onChangeText={(x) => setAmount(onlyDigits(x))} keyboardType="number-pad" />
            <Select label="Moyen de paiement" value={method} onChange={setMethod} options={(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] }))} />
            <Field label="Référence Mobile Money" value={reference} onChangeText={setReference} autoCapitalize="characters" />
            <Button kind="primary" title="Enregistrer" onPress={pay} />
          </Card>
        )}
        {client?.whatsapp ? <Button title="Envoyer le reçu sur WhatsApp" onPress={() => open(whatsappLink(client.whatsapp, receiptText(state, o.id)))} /> : null}
        {client?.whatsapp && t.balance > 0 && o.payment_mode === 'echelonne' ? <Button title="Relancer le client" onPress={() => open(whatsappLink(client.whatsapp, reminderText(state, o.id, toDay(now))))} /> : null}
        {role === 'stock' || role === 'gerant' ? (o.status === 'confirmee' ? <Button title="Marquer préparée" onPress={() => run({ type: 'set_order_status', order_id: o.id, status: 'preparee' }, 'Commande préparée')} /> : null) : null}
      </View>
    </Sheet>
  );
}
