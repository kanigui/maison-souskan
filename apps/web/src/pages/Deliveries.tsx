import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  PAYMENT_METHOD_LABELS,
  can,
  cashReconciliation,
  deliveryStepText,
  formatDate,
  formatFCFA,
  newId,
  orderTotals,
  toDay,
  tours,
  whatsappLink,
  type Delivery,
  type PaymentMethod,
} from '@maison-souskan/core';
import { useShop } from '../shop';
import { DeliveryBadge, Empty, Field, Modal, Money, clientName, openWhatsApp, userName, variantName } from '../ui';
import { uploadPhoto } from '../photos';
import { DeliveryModal, ReasonModal } from './Orders';

export function DeliveriesPage() {
  const { state, user, now } = useShop();
  const role = user!.role;
  const [tab, setTab] = useState<'tournees' | 'a_planifier' | 'especes'>('tournees');
  const [day, setDay] = useState(toDay(now));
  const [planning, setPlanning] = useState<string | null>(null);

  const myTours = tours(state).filter((t) => t.day === day && (role !== 'livreur' || t.courier_id === user!.id));
  const toPlan = state.orders.filter((o) => ['confirmee', 'preparee'].includes(o.status) && !state.deliveries.some((d) => d.order_id === o.id && !['echec', 'annulee'].includes(d.status)));
  const late = state.deliveries.filter((d) => d.scheduled_date && d.scheduled_date < toDay(now) && ['a_planifier', 'planifiee', 'en_route'].includes(d.status) && (role !== 'livreur' || d.courier_id === user!.id));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Livraisons</h1>
          {late.length > 0 && <div style={{ color: 'var(--red)' }}>{late.length} livraison(s) en retard</div>}
        </div>
      </div>
      <div className="tabs">
        <button className={tab === 'tournees' ? 'active' : ''} onClick={() => setTab('tournees')}>Tournées</button>
        {can(role, 'gerer_livraisons') && <button className={tab === 'a_planifier' ? 'active' : ''} onClick={() => setTab('a_planifier')}>À planifier ({toPlan.length})</button>}
        {(can(role, 'rapprocher_especes') || role === 'livreur' || role === 'associe') && <button className={tab === 'especes' ? 'active' : ''} onClick={() => setTab('especes')}>Espèces du jour</button>}
      </div>

      {tab === 'tournees' && (
        <>
          <div className="filters">
            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            <button className="btn" onClick={() => setDay(toDay(now))}>Aujourd'hui</button>
          </div>
          {late.length > 0 && day === toDay(now) && (
            <div className="card">
              <h3 style={{ color: 'var(--red)' }}>En retard</h3>
              {late.map((d) => <DeliveryRow key={d.id} delivery={d} />)}
            </div>
          )}
          {myTours.length === 0 && <Empty>Aucune livraison prévue le {formatDate(day)}.</Empty>}
          {myTours.map((t) => (
            <div key={`${t.courier_id}${t.carrier_name}`} className="card">
              <div className="page-head" style={{ marginBottom: 8 }}>
                <h2 style={{ margin: 0 }}>🛵 {t.courier_id ? userName(state, t.courier_id) : t.carrier_name || 'Sans livreur'}</h2>
                <span className="muted">{t.deliveries.length} livraison(s) · à encaisser {formatFCFA(t.cash_expected)}</span>
              </div>
              {t.deliveries.map((d) => <DeliveryRow key={d.id} delivery={d} />)}
            </div>
          ))}
        </>
      )}

      {tab === 'a_planifier' && (
        <div className="card table-wrap">
          {toPlan.length === 0 ? <Empty>Toutes les commandes confirmées ont une livraison.</Empty> : (
            <table>
              <thead><tr><th>Commande</th><th>Client</th><th>Commune</th><th className="right">À encaisser</th><th /></tr></thead>
              <tbody>
                {toPlan.map((o) => (
                  <tr key={o.id}>
                    <td><Link to={`/commandes/${o.id}`}>{o.number}</Link></td>
                    <td>{clientName(state, o.client_id)}</td>
                    <td>{state.clients.find((c) => c.id === o.client_id)?.commune}</td>
                    <td className="right"><Money value={orderTotals(state, o.id).balance} /></td>
                    <td className="right"><button className="btn small primary" onClick={() => setPlanning(o.id)}>Planifier</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'especes' && <CashTab />}
      {planning && <DeliveryModal orderId={planning} onClose={() => setPlanning(null)} />}
    </>
  );
}

function DeliveryRow({ delivery: d }: { delivery: Delivery }) {
  const { state, user, run } = useShop();
  const [confirming, setConfirming] = useState(false);
  const [failing, setFailing] = useState(false);
  const order = state.orders.find((o) => o.id === d.order_id);
  if (!order) return null;
  const client = state.clients.find((c) => c.id === order.client_id);
  const balance = orderTotals(state, order.id).balance;
  const role = user!.role;
  const mine = role !== 'livreur' || d.courier_id === user!.id;
  const open = ['a_planifier', 'planifiee', 'en_route'].includes(d.status);
  const items = state.order_items.filter((i) => i.order_id === order.id);
  return (
    <div style={{ borderTop: '1px solid var(--border)', padding: '12px 0' }}>
      <div className="page-head" style={{ marginBottom: 4 }}>
        <div>
          <strong>{client?.name}</strong> · <Link to={`/commandes/${order.id}`} className="small">{order.number}</Link> <DeliveryBadge status={d.status} />
          <div className="small muted">
            {state.delivery_zones.find((z) => z.id === d.zone_id)?.name} — {d.address || client?.address} · {client?.whatsapp && <a href={`tel:${client.whatsapp}`}>{client.whatsapp}</a>}
          </div>
          <div className="small">{items.map((i) => `${variantName(state, i.variant_id)} × ${i.qty - i.returned_qty}`).join(', ')}</div>
          {order.notes && <div className="small">📝 {order.notes}</div>}
        </div>
        <div className="right">
          <div><strong>{balance > 0 ? `À encaisser : ${formatFCFA(balance)}` : 'Déjà payé'}</strong></div>
          {d.status === 'livree' && d.cash_collected > 0 && <div className="small muted">Encaissé : {formatFCFA(d.cash_collected)}</div>}
        </div>
      </div>
      {open && mine && (
        <div className="actions">
          {client?.whatsapp && (
            <button className="btn small" onClick={() => openWhatsApp(whatsappLink(client.whatsapp, deliveryStepText(state, d, d.status === 'en_route' ? 'en_route' : 'planifiee')))}>
              Prévenir le client
            </button>
          )}
          {d.status !== 'en_route' && (can(role, 'gerer_livraisons') || role === 'livreur') && d.courier_id && (
            <button className="btn small" onClick={() => run({ type: 'update_delivery', delivery_id: d.id, courier_id: d.courier_id, carrier_name: d.carrier_name, scheduled_date: d.scheduled_date, status: 'en_route' }, 'Livraison démarrée')}>Démarrer</button>
          )}
          {can(role, 'livrer') && <button className="btn small primary" onClick={() => setConfirming(true)}>Confirmer la remise</button>}
          {can(role, 'livrer') && <button className="btn small danger" onClick={() => setFailing(true)}>Échec</button>}
        </div>
      )}
      {d.status === 'livree' && client?.whatsapp && (
        <button className="btn small" onClick={() => openWhatsApp(whatsappLink(client.whatsapp, deliveryStepText(state, d, 'livree')))}>Remercier le client</button>
      )}
      {confirming && <ConfirmDeliveryModal delivery={d} balance={balance} echelonne={order.payment_mode === 'echelonne'} onClose={() => setConfirming(false)} />}
      {failing && <ReasonModal title="Signaler un échec de livraison" label="Raison (client absent, injoignable, refus…)" onClose={() => setFailing(false)} onConfirm={(reason) => run({ type: 'fail_delivery', delivery_id: d.id, reason }, 'Échec enregistré ; la commande revient en préparation')} />}
    </div>
  );
}

function ConfirmDeliveryModal({ delivery, balance, echelonne, onClose }: { delivery: Delivery; balance: number; echelonne: boolean; onClose: () => void }) {
  const { run, notify } = useShop();
  const [code, setCode] = useState('');
  const [photo, setPhoto] = useState('');
  const [cash, setCash] = useState(String(echelonne ? 0 : balance));
  const [method, setMethod] = useState<PaymentMethod>('especes');
  const [busy, setBusy] = useState(false);
  const onPhoto = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      setPhoto(await uploadPhoto(f, 'preuves'));
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (await run({ type: 'confirm_delivery', delivery_id: delivery.id, code, photo_url: photo || undefined, cash_collected: Number(cash) || 0, method, payment_id: newId() }, 'Livraison confirmée')) onClose();
  };
  return (
    <Modal title="Confirmer la remise du colis" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" disabled={busy || (!code && !photo)} onClick={save}>Confirmer</button></>}>
      <Field label="Code donné par le client"><input inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus style={{ fontSize: '1.4rem', letterSpacing: '0.4em', textAlign: 'center' }} /></Field>
      <Field label="Ou photo de la remise"><input type="file" accept="image/*" capture="environment" onChange={(e) => void onPhoto(e.target.files?.[0])} /></Field>
      {photo && <p className="small" style={{ color: 'var(--green)' }}>Photo ajoutée.</p>}
      <div className="row">
        <Field label={`Montant encaissé (dû : ${formatFCFA(balance)})`}><input inputMode="numeric" value={cash} onChange={(e) => setCash(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Moyen">
          <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
          </select>
        </Field>
      </div>
    </Modal>
  );
}

function CashTab() {
  const { state, user, run, now } = useShop();
  const [day, setDay] = useState(toDay(now));
  const [handing, setHanding] = useState<{ courier: string; gap: number } | null>(null);
  const [amount, setAmount] = useState('');
  const rows = cashReconciliation(state, day).filter((r) => user!.role !== 'livreur' || r.courier_id === user!.id);
  return (
    <>
      <div className="filters"><input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></div>
      <div className="card table-wrap">
        {rows.length === 0 ? <Empty>Aucune livraison confirmée ce jour-là.</Empty> : (
          <table>
            <thead><tr><th>Livreur</th><th className="right">Livraisons</th><th className="right">Espèces encaissées</th><th className="right">Remis à la boutique</th><th className="right">Écart</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.courier_id}>
                  <td>{userName(state, r.courier_id)}</td>
                  <td className="right">{r.deliveries}</td>
                  <td className="right"><Money value={r.collected} /></td>
                  <td className="right"><Money value={r.handed} /></td>
                  <td className="right">{r.gap === 0 ? <span className="badge green">Équilibré</span> : <span className="badge red">{formatFCFA(r.gap)}</span>}</td>
                  <td className="right">{can(user!.role, 'rapprocher_especes') && r.gap > 0 && <button className="btn small primary" onClick={() => { setHanding({ courier: r.courier_id, gap: r.gap }); setAmount(String(r.gap)); }}>Recevoir les espèces</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {handing && (
        <Modal title="Réception des espèces du livreur" onClose={() => setHanding(null)} footer={<><button className="btn" onClick={() => setHanding(null)}>Annuler</button><button className="btn primary" onClick={async () => { if (await run({ type: 'cash_handover', id: newId(), courier_id: handing.courier, day, amount: Number(amount), note: '' }, 'Remise enregistrée')) setHanding(null); }}>Enregistrer</button></>}>
          <Field label={`Montant reçu (attendu ${formatFCFA(handing.gap)})`}><input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} /></Field>
        </Modal>
      )}
    </>
  );
}
