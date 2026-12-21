import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CHANNEL_LABELS,
  PAYMENT_MODE_LABELS,
  addDays,
  availableQty,
  buildSchedule,
  formatFCFA,
  newId,
  toDay,
  variantPrice,
  type Channel,
  type PaymentMode,
} from '@maison-souskan/core';
import { useShop } from '../shop';
import { Field, Money, variantName } from '../ui';
import { ClientPicker } from './Clients';

interface Line { id: string; variant_id: string; location_id: string; qty: number; unit_price: number; reservation_id?: string }

export function NewOrderPage() {
  const { state, user, run, now } = useShop();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const fromReservation = state.reservations.find((r) => r.id === params.get('reservation') && r.status === 'active');

  const [clientId, setClientId] = useState(fromReservation?.client_id ?? params.get('client') ?? '');
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [mode, setMode] = useState<PaymentMode>('livraison');
  const [discount, setDiscount] = useState('');
  const [notes, setNotes] = useState('');
  const [zoneId, setZoneId] = useState('');
  const [deliveryFee, setDeliveryFee] = useState('');
  const [count, setCount] = useState(2);
  const [firstDue, setFirstDue] = useState(toDay(now));
  const [every, setEvery] = useState(30);
  const [lines, setLines] = useState<Line[]>(() => {
    if (!fromReservation) return [];
    const v = state.variants.find((x) => x.id === fromReservation.variant_id)!;
    return [{ id: newId(), variant_id: v.id, location_id: fromReservation.location_id, qty: fromReservation.qty, unit_price: variantPrice(state, v), reservation_id: fromReservation.id }];
  });
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);

  // Réservations actives du client : proposées pour conversion
  const clientReservations = state.reservations.filter((r) => r.status === 'active' && r.client_id === clientId && !lines.some((l) => l.reservation_id === r.id) && (user!.role !== 'vendeur' || r.seller_id === user!.id));

  const itemsTotal = lines.reduce((s, l) => s + l.qty * l.unit_price, 0);
  const fee = Number(deliveryFee) || 0;
  const total = Math.max(0, itemsTotal - (Number(discount) || 0)) + fee;
  const schedule = useMemo(() => (mode === 'echelonne' && total > 0 ? buildSchedule(total, count, firstDue, every) : []), [mode, total, count, firstDue, every]);

  const addVariant = (variantId: string) => {
    const v = state.variants.find((x) => x.id === variantId);
    if (!v) return;
    const loc = state.locations.find((l) => availableQty(state, v.id, l.id) > 0) ?? state.locations[0];
    setLines([...lines, { id: newId(), variant_id: v.id, location_id: loc?.id ?? '', qty: 1, unit_price: variantPrice(state, v) }]);
    setPick('');
  };

  const addReservation = (rid: string) => {
    const r = state.reservations.find((x) => x.id === rid)!;
    const v = state.variants.find((x) => x.id === r.variant_id)!;
    setLines([...lines, { id: newId(), variant_id: v.id, location_id: r.location_id, qty: r.qty, unit_price: variantPrice(state, v), reservation_id: r.id }]);
  };

  const onZone = (id: string) => {
    setZoneId(id);
    const z = state.delivery_zones.find((x) => x.id === id);
    if (z) setDeliveryFee(String(z.fee));
  };

  const submit = async (confirm: boolean) => {
    setBusy(true);
    const id = newId();
    const ok = await run(
      {
        type: 'create_order',
        id,
        client_id: clientId,
        channel,
        payment_mode: mode,
        items: lines.map((l) => ({ id: l.id, variant_id: l.variant_id, location_id: l.location_id, qty: l.qty, unit_price: user!.role === 'gerant' ? l.unit_price : undefined })),
        discount: Number(discount) || 0,
        delivery_fee: fee,
        notes: [notes, zoneId ? `Zone : ${state.delivery_zones.find((z) => z.id === zoneId)?.name}` : ''].filter(Boolean).join(' · '),
        installments: schedule.map((s) => ({ id: newId(), due_date: s.due_date, amount: s.amount })),
        reservation_ids: lines.map((l) => l.reservation_id).filter((x): x is string => !!x),
        confirm,
      },
      confirm ? 'Commande confirmée' : 'Brouillon enregistré',
    );
    setBusy(false);
    if (ok) navigate(`/commandes/${id}`);
  };

  const available = state.variants.filter((v) => availableQty(state, v.id) > 0);

  return (
    <>
      <div className="page-head">
        <h1>Nouvelle commande</h1>
      </div>
      <div className="grid cols-2">
        <div className="card">
          <ClientPicker value={clientId} onChange={setClientId} />
          <div className="row">
            <Field label="Canal">
              <select value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
                {(Object.keys(CHANNEL_LABELS) as Channel[]).map((c) => <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>)}
              </select>
            </Field>
            <Field label="Paiement">
              <select value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)}>
                {(Object.keys(PAYMENT_MODE_LABELS) as PaymentMode[]).map((m) => <option key={m} value={m}>{PAYMENT_MODE_LABELS[m]}</option>)}
              </select>
            </Field>
          </div>

          <h3>Articles</h3>
          {clientReservations.length > 0 && (
            <div className="demo-banner" style={{ background: 'var(--blue-soft)', color: 'var(--blue)' }}>
              Ce client a {clientReservations.length} réservation(s) :
              {clientReservations.map((r) => <button key={r.id} className="btn small" onClick={() => addReservation(r.id)}>+ {variantName(state, r.variant_id)}</button>)}
            </div>
          )}
          {lines.map((l, i) => (
            <div key={l.id} className="row" style={{ alignItems: 'end', borderBottom: '1px solid var(--border)', paddingBottom: 6, marginBottom: 8 }}>
              <div style={{ gridColumn: 'span 2' }}>
                <strong>{variantName(state, l.variant_id)}</strong>
                {l.reservation_id && <span className="badge blue" style={{ marginLeft: 6 }}>Réservé</span>}
                <div className="small muted">{availableQty(state, l.variant_id, l.location_id) + (l.reservation_id ? l.qty : 0)} disponible(s)</div>
              </div>
              <Field label="Qté"><input inputMode="numeric" value={l.qty} disabled={!!l.reservation_id} onChange={(e) => setLines(lines.map((x, k) => (k === i ? { ...x, qty: Number(e.target.value.replace(/\D/g, '')) || 1 } : x)))} /></Field>
              <Field label="Prix unitaire">
                {user!.role === 'gerant' ? (
                  <input inputMode="numeric" value={l.unit_price} onChange={(e) => setLines(lines.map((x, k) => (k === i ? { ...x, unit_price: Number(e.target.value.replace(/\D/g, '')) || 0 } : x)))} />
                ) : <div style={{ padding: '9px 0' }}><Money value={l.unit_price} /></div>}
              </Field>
              <button className="btn small danger" style={{ marginBottom: 12 }} onClick={() => setLines(lines.filter((_, k) => k !== i))}>Retirer</button>
            </div>
          ))}
          <Field label="Ajouter un article">
            <select value={pick} onChange={(e) => addVariant(e.target.value)}>
              <option value="">Choisir un article disponible</option>
              {available.map((v) => <option key={v.id} value={v.id}>{variantName(state, v.id)} — {formatFCFA(variantPrice(state, v))} ({availableQty(state, v.id)} dispo.)</option>)}
            </select>
          </Field>
          <Field label="Notes"><input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex. appeler avant de passer" /></Field>
        </div>

        <div>
          <div className="card">
            <h3>Livraison</h3>
            <div className="row">
              <Field label="Zone">
                <select value={zoneId} onChange={(e) => onZone(e.target.value)}>
                  <option value="">Sans livraison / à définir</option>
                  <optgroup label="Abidjan">{state.delivery_zones.filter((z) => z.area === 'abidjan').map((z) => <option key={z.id} value={z.id}>{z.name} — {formatFCFA(z.fee)}</option>)}</optgroup>
                  <optgroup label="Intérieur du pays">{state.delivery_zones.filter((z) => z.area === 'interieur').map((z) => <option key={z.id} value={z.id}>{z.name} — {formatFCFA(z.fee)}</option>)}</optgroup>
                </select>
              </Field>
              <Field label="Frais de livraison"><input inputMode="numeric" value={deliveryFee} onChange={(e) => setDeliveryFee(e.target.value.replace(/\D/g, ''))} /></Field>
            </div>
          </div>

          {mode === 'echelonne' && (
            <div className="card">
              <h3>Échéancier</h3>
              <div className="row">
                <Field label="Nombre de versements"><select value={count} onChange={(e) => setCount(Number(e.target.value))}>{[2, 3, 4, 5, 6].map((n) => <option key={n}>{n}</option>)}</select></Field>
                <Field label="Premier versement"><input type="date" value={firstDue} onChange={(e) => setFirstDue(e.target.value)} /></Field>
                <Field label="Intervalle">
                  <select value={every} onChange={(e) => setEvery(Number(e.target.value))}>
                    <option value={7}>Chaque semaine</option>
                    <option value={14}>Toutes les 2 semaines</option>
                    <option value={30}>Chaque mois</option>
                  </select>
                </Field>
              </div>
              <table>
                <tbody>
                  {schedule.map((s) => <tr key={s.seq}><td>Versement {s.seq}</td><td>{s.due_date.split('-').reverse().join('/')}</td><td className="right"><Money value={s.amount} /></td></tr>)}
                </tbody>
              </table>
              <p className="small muted">Le premier versement peut être encaissé dès la confirmation. Fin prévue : {schedule.length ? addDays(firstDue, (count - 1) * every).split('-').reverse().join('/') : '—'}.</p>
            </div>
          )}

          <div className="card">
            <h3>Total</h3>
            <table>
              <tbody>
                <tr><td>Articles</td><td className="right"><Money value={itemsTotal} /></td></tr>
                <tr><td>Remise</td><td className="right" style={{ width: 160 }}><input inputMode="numeric" value={discount} onChange={(e) => setDiscount(e.target.value.replace(/\D/g, ''))} placeholder="0" /></td></tr>
                <tr><td>Livraison</td><td className="right"><Money value={fee} /></td></tr>
                <tr><td><strong>Total à payer</strong></td><td className="right"><strong><Money value={total} /></strong></td></tr>
              </tbody>
            </table>
            <div className="actions" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
              <button className="btn" disabled={busy || !clientId || lines.length === 0} onClick={() => submit(false)}>Enregistrer en brouillon</button>
              <button className="btn primary" disabled={busy || !clientId || lines.length === 0} onClick={() => submit(true)}>Confirmer la commande</button>
            </div>
            <p className="small muted">La confirmation bloque les articles en stock jusqu'à la livraison.</p>
          </div>
        </div>
      </div>
    </>
  );
}
