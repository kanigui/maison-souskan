import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { MOVEMENT_KIND_LABELS, formatDate, newId, stockLevels, type MovementKind } from '@maison-souskan/core';
import { useShop } from '../shop';
import { Button, C, Card, Field, Select, s } from '../ui';
import { clientName, variantName } from '../labels';

const KINDS: MovementKind[] = ['entree', 'ajustement', 'perte', 'casse', 'don', 'retour'];

/** Écran du gestionnaire de stock : réception, inventaire, commandes à préparer */
export function StockScreen() {
  const { state, run } = useShop();
  const [kind, setKind] = useState<MovementKind>('entree');
  const [variantId, setVariantId] = useState('');
  const [locationId, setLocationId] = useState(state.locations[0]?.id ?? '');
  const [qty, setQty] = useState('1');
  const [note, setNote] = useState('');
  const toPrepare = state.orders.filter((o) => o.status === 'confirmee');
  const low = state.articles.filter((a) => {
    const ids = new Set(state.variants.filter((v) => v.article_id === a.id).map((v) => v.id));
    return stockLevels(state).filter((l) => ids.has(l.variant_id)).reduce((x, l) => x + l.available, 0) <= a.alert_threshold;
  });

  const save = async () => {
    const n = Math.abs(Number(qty.replace(/[^\d]/g, '')) || 0) * (qty.trim().startsWith('-') ? -1 : 1);
    const signed = ['perte', 'casse', 'don'].includes(kind) ? -Math.abs(n) : ['entree', 'retour'].includes(kind) ? Math.abs(n) : n;
    if (await run({ type: 'stock_move', id: newId(), variant_id: variantId, location_id: locationId, qty: signed, kind, note }, 'Mouvement enregistré')) {
      setQty('1');
      setNote('');
    }
  };

  return (
    <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>Stock</Text>
      <Card>
        <Text style={s.h3}>Réception et inventaire</Text>
        <Select label="Type" value={kind} onChange={setKind} options={KINDS.map((k) => ({ value: k, label: MOVEMENT_KIND_LABELS[k] }))} />
        <Select label="Article" value={variantId} onChange={setVariantId} options={state.variants.map((v) => ({ value: v.id, label: variantName(state, v.id), sub: v.sku }))} />
        {state.locations.length > 1 && <Select label="Emplacement" value={locationId} onChange={setLocationId} options={state.locations.map((l) => ({ value: l.id, label: l.name }))} />}
        <Field label={kind === 'ajustement' ? 'Écart (ex. -1 ou 2)' : 'Quantité'} value={qty} onChangeText={(t) => setQty(t.replace(/[^\d-]/g, ''))} keyboardType="numbers-and-punctuation" />
        <Field label={kind === 'ajustement' ? "Justification de l'écart" : 'Note'} value={note} onChangeText={setNote} placeholder={kind === 'entree' ? 'Ex. réception LOT-2026-04' : ''} />
        <Button kind="primary" title="Enregistrer" onPress={save} disabled={!variantId || !locationId} />
      </Card>

      <Card>
        <Text style={s.h3}>Commandes à préparer ({toPrepare.length})</Text>
        {toPrepare.length === 0 && <Text style={s.muted}>Rien à préparer.</Text>}
        {toPrepare.map((o) => (
          <View key={o.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: C.border }}>
            <View style={s.between}>
              <Text style={s.bold}>{o.number} · {clientName(state, o.client_id)}</Text>
              <Text style={s.muted}>{formatDate(o.confirmed_at)}</Text>
            </View>
            {state.order_items.filter((i) => i.order_id === o.id).map((i) => <Text key={i.id} style={s.text}>• {variantName(state, i.variant_id)} × {i.qty}</Text>)}
            <View style={{ marginTop: 6 }}><Button small title="Marquer préparée" onPress={() => run({ type: 'set_order_status', order_id: o.id, status: 'preparee' }, 'Commande préparée')} /></View>
          </View>
        ))}
      </Card>

      <Card>
        <Text style={s.h3}>Sous le seuil d'alerte ({low.length})</Text>
        {low.map((a) => <Text key={a.id} style={s.text}>• {a.name}</Text>)}
        {low.length === 0 && <Text style={s.muted}>Aucun article.</Text>}
      </Card>
    </ScrollView>
  );
}
