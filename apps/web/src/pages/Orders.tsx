import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  CHANNEL_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_MODE_LABELS,
  can,
  canTransition,
  formatDate,
  formatDateTime,
  formatFCFA,
  installmentStatuses,
  newConfirmCode,
  newId,
  orderTotals,
  paymentStatus,
  receiptText,
  reminderText,
  toDay,
  whatsappLink,
  type OrderStatus,
  type PaymentMethod,
} from '@maison-souskan/core';
import { useShop } from '../shop';
import { DeliveryBadge, Empty, Field, Modal, Money, OrderStatusBadge, PaymentBadge, clientName, openWhatsApp, userName, variantName } from '../ui';

export function OrdersPage() {
  const { state, user } = useShop();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<OrderStatus | 'en_cours' | ''>('en_cours');
  const [pay, setPay] = useState('');
  const [seller, setSeller] = useState('');

  const list = state.orders
    .filter((o) => !status || (status === 'en_cours' ? ['brouillon', 'confirmee', 'preparee', 'en_livraison'].includes(o.status) : o.status === status))
    .filter((o) => !pay || paymentStatus(state, o.id) === pay)
    .filter((o) => !seller || o.seller_id === seller)
    .filter((o) => !q || `${o.number} ${clientName(state, o.client_id)}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const sellers = state.profiles.filter((p) => p.role === 'vendeur' || p.role === 'gerant');

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Commandes</h1>
          <div className="muted">{list.length} commande(s)</div>
        </div>
        {can(user!.role, 'gerer_commandes') && <Link className="btn primary" to="/commandes/nouvelle">+ Nouvelle commande</Link>}
      </div>
      <div className="filters">
        <input placeholder="N° ou client" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value as OrderStatus)}>
          <option value="en_cours">En cours</option>
          <option value="">Toutes</option>
          {(Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]).map((s) => <option key={s} value={s}>{ORDER_STATUS_LABELS[s]}</option>)}
        </select>
        <select value={pay} onChange={(e) => setPay(e.target.value)}>
          <option value="">Tout paiement</option>
          <option value="non_paye">Non payée</option>
          <option value="partiel">Partiellement payée</option>
          <option value="paye">Payée</option>
        </select>
        {can(user!.role, 'voir_toutes_commandes') && (
          <select value={seller} onChange={(e) => setSeller(e.target.value)}>
            <option value="">Tous les vendeurs</option>
            {sellers.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
          </select>
        )}
      </div>
      <div className="card table-wrap">
        {list.length === 0 ? <Empty>Aucune commande.</Empty> : (
          <table>
            <thead><tr><th>N°</th><th>Date</th><th>Client</th><th>Vendeur</th><th>Statut</th><th>Paiement</th><th className="right">Total</th><th className="right">Reste</th></tr></thead>
            <tbody>
              {list.map((o) => {
                const t = orderTotals(state, o.id);
                return (
                  <tr key={o.id} className="clickable" onClick={() => navigate(`/commandes/${o.id}`)}>
                    <td><strong>{o.number}</strong><div className="small muted">{CHANNEL_LABELS[o.channel]}</div></td>
                    <td>{formatDate(o.created_at)}</td>
                    <td>{clientName(state, o.client_id)}</td>
                    <td className="small">{userName(state, o.seller_id)}</td>
                    <td><OrderStatusBadge status={o.status} /></td>
                    <td><PaymentBadge status={paymentStatus(state, o.id)} /></td>
                    <td className="right"><Money value={t.total} /></td>
                    <td className="right">{t.balance > 0 ? <Money value={t.balance} /> : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

const NEXT_ACTIONS: { to: OrderStatus; label: string }[] = [
  { to: 'confirmee', label: 'Confirmer' },
  { to: 'preparee', label: 'Marquer préparée' },
  { to: 'livree', label: 'Marquer livrée (remise en main propre)' },
];

export function OrderDetailPage() {
  const { id } = useParams();
  const { state, user, run, now } = useShop();
  const [paying, setPaying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [returning, setReturning] = useState(false);
  const [delivering, setDelivering] = useState(false);
  const [reversing, setReversing] = useState<string | null>(null);
  const order = state.orders.find((o) => o.id === id);
  if (!order) return <Empty>Commande introuvable.</Empty>;
  const role = user!.role;
  const t = orderTotals(state, order.id);
  const items = state.order_items.filter((i) => i.order_id === order.id);
  const payments = state.payments.filter((p) => p.order_id === order.id).sort((a, b) => a.paid_at.localeCompare(b.paid_at));
  const installments = installmentStatuses(state, order.id, toDay(now));
  const deliveries = state.deliveries.filter((d) => d.order_id === order.id);
  const client = state.clients.find((c) => c.id === order.client_id);
  const mine = role !== 'vendeur' || order.seller_id === user!.id;
  const canManage = can(role, 'gerer_commandes') && mine;
  const activeDelivery = deliveries.find((d) => !['echec', 'annulee'].includes(d.status));

  return (
    <>
      <div className="page-head">
        <div>
          <Link to="/commandes" className="small">← Commandes</Link>
          <h1>Commande {order.number}</h1>
          <div className="actions">
            <OrderStatusBadge status={order.status} />
            <PaymentBadge status={paymentStatus(state, order.id)} />
            <span className="muted small">{CHANNEL_LABELS[order.channel]} · {PAYMENT_MODE_LABELS[order.payment_mode]} · créée le {formatDateTime(order.created_at)} par {userName(state, order.seller_id)}</span>
          </div>
        </div>
        <div className="actions">
          {client?.whatsapp && <button className="btn" onClick={() => openWhatsApp(whatsappLink(client.whatsapp, receiptText(state, order.id)))}>Envoyer le reçu</button>}
          {canManage && NEXT_ACTIONS.filter((a) => canTransition(order.status, a.to)).map((a) => (
            <button key={a.to} className="btn" onClick={() => run({ type: 'set_order_status', order_id: order.id, status: a.to }, `Commande ${ORDER_STATUS_LABELS[a.to].toLowerCase()}`)}>{a.label}</button>
          ))}
          {role === 'stock' && canTransition(order.status, 'preparee') && (
            <button className="btn" onClick={() => run({ type: 'set_order_status', order_id: order.id, status: 'preparee' }, 'Commande préparée')}>Marquer préparée</button>
          )}
          {canManage && ['livree', 'en_livraison'].includes(order.status) && <button className="btn" onClick={() => setReturning(true)}>Retour / échange</button>}
          {canManage && canTransition(order.status, 'annulee') && <button className="btn danger" onClick={() => setCancelling(true)}>Annuler</button>}
        </div>
      </div>

      <div className="grid cols-2">
        <div className="card">
          <h3>Client</h3>
          <p style={{ margin: 0 }}><Link to={`/clients/${order.client_id}`}><strong>{client?.name}</strong></Link></p>
          <div className="small muted">{client?.whatsapp} · {client?.commune} {client?.address}</div>
          {order.notes && <p className="small">📝 {order.notes}</p>}
          {order.cancel_reason && <p className="small" style={{ color: 'var(--red)' }}>Motif d'annulation : {order.cancel_reason}</p>}
          <h3 style={{ marginTop: 16 }}>Articles</h3>
          <table>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>{variantName(state, i.variant_id)}{i.returned_qty > 0 && <div className="small" style={{ color: 'var(--red)' }}>{i.returned_qty} retourné(s)</div>}</td>
                  <td className="right">× {i.qty}</td>
                  <td className="right"><Money value={i.unit_price * (i.qty - i.returned_qty)} /></td>
                </tr>
              ))}
              {t.discount > 0 && <tr><td>Remise</td><td /><td className="right">-<Money value={t.discount} /></td></tr>}
              <tr><td>Livraison</td><td /><td className="right"><Money value={t.delivery_fee} /></td></tr>
              <tr><td><strong>Total</strong></td><td /><td className="right"><strong><Money value={t.total} /></strong></td></tr>
              {can(role, 'voir_marges') && t.margin != null && <tr><td className="muted">Marge sur articles</td><td /><td className="right muted"><Money value={t.margin} /></td></tr>}
            </tbody>
          </table>
        </div>

        <div>
          <div className="card">
            <div className="page-head" style={{ marginBottom: 6 }}>
              <h3 style={{ margin: 0 }}>Paiements</h3>
              {can(role, 'encaisser') && mine && role !== 'livreur' && t.balance > 0 && !['brouillon', 'annulee', 'retournee'].includes(order.status) && (
                <button className="btn small primary" onClick={() => setPaying(true)}>+ Encaisser</button>
              )}
            </div>
            {payments.length === 0 && <div className="muted small">Aucun paiement.</div>}
            <table>
              <tbody>
                {payments.map((p) => {
                  const reversed = payments.some((x) => x.reverses_id === p.id);
                  return (
                    <tr key={p.id} style={{ opacity: reversed || p.reverses_id ? 0.6 : 1 }}>
                      <td className="small">{formatDateTime(p.paid_at)}</td>
                      <td>{PAYMENT_METHOD_LABELS[p.method]}<div className="small muted">{p.reverses_id ? `Annulation : ${p.reference}` : p.reference}</div></td>
                      <td className="right"><Money value={p.amount} /></td>
                      <td className="right">{can(role, 'annuler_paiement') && !p.reverses_id && !reversed && <button className="btn small danger" onClick={() => setReversing(p.id)}>Annuler</button>}</td>
                    </tr>
                  );
                })}
                <tr><td colSpan={2}><strong>Reste à payer</strong></td><td className="right"><strong><Money value={t.balance} /></strong></td><td /></tr>
              </tbody>
            </table>
          </div>

          {installments.length > 0 && (
            <div className="card">
              <div className="page-head" style={{ marginBottom: 6 }}>
                <h3 style={{ margin: 0 }}>Échéancier</h3>
                {client?.whatsapp && t.balance > 0 && <button className="btn small" onClick={() => openWhatsApp(whatsappLink(client.whatsapp, reminderText(state, order.id, toDay(now))))}>Relancer sur WhatsApp</button>}
              </div>
              <table>
                <tbody>
                  {installments.map((i) => (
                    <tr key={i.id}>
                      <td>N°{i.seq}</td>
                      <td>{formatDate(i.due_date)}</td>
                      <td className="right"><Money value={i.amount} /></td>
                      <td className="right">
                        {i.remaining === 0 ? <span className="badge green">Payé</span> : i.overdue ? <span className="badge red">Retard {i.days_late} j</span> : i.paid > 0 ? <span className="badge orange">Reste {formatFCFA(i.remaining)}</span> : <span className="badge">À venir</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="card">
            <div className="page-head" style={{ marginBottom: 6 }}>
              <h3 style={{ margin: 0 }}>Livraison</h3>
              {can(role, 'gerer_livraisons') && !activeDelivery && ['confirmee', 'preparee'].includes(order.status) && <button className="btn small primary" onClick={() => setDelivering(true)}>Organiser la livraison</button>}
            </div>
            {deliveries.length === 0 && <div className="muted small">Pas encore de livraison.</div>}
            {deliveries.map((d) => (
              <div key={d.id} className="small" style={{ marginBottom: 8 }}>
                <DeliveryBadge status={d.status} /> {d.scheduled_date && `prévue le ${formatDate(d.scheduled_date)}`} · {d.courier_id ? userName(state, d.courier_id) : d.carrier_name || 'livreur à choisir'}
                <div className="muted">{state.delivery_zones.find((z) => z.id === d.zone_id)?.name} {d.address} · code de remise {d.confirm_code}</div>
                {d.failure_reason && <div style={{ color: 'var(--red)' }}>Échec : {d.failure_reason}</div>}
              </div>
            ))}
            {activeDelivery && <Link to="/livraisons" className="small">Voir les tournées →</Link>}
          </div>
        </div>
      </div>

      {paying && <PaymentModal orderId={order.id} balance={t.balance} suggested={installments.find((i) => i.remaining > 0)?.remaining} onClose={() => setPaying(false)} />}
      {cancelling && <ReasonModal title="Annuler la commande" label="Motif d'annulation" onClose={() => setCancelling(false)} onConfirm={(reason) => run({ type: 'set_order_status', order_id: order.id, status: 'annulee', reason }, 'Commande annulée')} />}
      {reversing && <ReasonModal title="Annuler un paiement" label="Motif (remboursement, erreur de saisie…)" onClose={() => setReversing(null)} onConfirm={(reason) => run({ type: 'reverse_payment', id: newId(), payment_id: reversing, reason }, 'Paiement annulé par écriture inverse')} />}
      {returning && <ReturnModal orderId={order.id} onClose={() => setReturning(false)} />}
      {delivering && <DeliveryModal orderId={order.id} onClose={() => setDelivering(false)} />}
    </>
  );
}

export function PaymentModal({ orderId, balance, suggested, onClose }: { orderId: string; balance: number; suggested?: number; onClose: () => void }) {
  const { run } = useShop();
  const [amount, setAmount] = useState(String(Math.min(suggested ?? balance, balance)));
  const [method, setMethod] = useState<PaymentMethod>('orange_money');
  const [reference, setReference] = useState('');
  const save = async () => {
    if (await run({ type: 'record_payment', id: newId(), order_id: orderId, amount: Number(amount), method, reference }, 'Paiement enregistré')) onClose();
  };
  return (
    <Modal title="Encaisser un paiement" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" onClick={save}>Enregistrer</button></>}>
      <div className="row">
        <Field label={`Montant (reste ${formatFCFA(balance)})`}><input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} autoFocus /></Field>
        <Field label="Moyen de paiement">
          <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Référence de la transaction (Mobile Money)"><input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Ex. MP251221.1234.A56789" /></Field>
    </Modal>
  );
}

export function ReasonModal({ title, label, onClose, onConfirm }: { title: string; label: string; onClose: () => void; onConfirm: (reason: string) => Promise<boolean> }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Retour</button><button className="btn primary" disabled={!reason.trim()} onClick={async () => { if (await onConfirm(reason)) onClose(); }}>Confirmer</button></>}>
      <Field label={label}><input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
    </Modal>
  );
}

function ReturnModal({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const { state, run } = useShop();
  const items = state.order_items.filter((i) => i.order_id === orderId && i.qty > i.returned_qty);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [restock, setRestock] = useState(true);
  const [note, setNote] = useState('');
  const save = async () => {
    const list = Object.entries(qty).filter(([, q]) => q > 0).map(([order_item_id, q]) => ({ order_item_id, qty: q }));
    if (await run({ type: 'return_items', order_id: orderId, items: list, restock, note, movement_ids: list.flatMap(() => [newId(), newId()]) }, 'Retour enregistré')) onClose();
  };
  return (
    <Modal title="Retour d'articles" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" onClick={save}>Enregistrer le retour</button></>}>
      {items.map((i) => (
        <div key={i.id} className="row" style={{ alignItems: 'center' }}>
          <div>{variantName(state, i.variant_id)}</div>
          <Field label={`Quantité retournée (max ${i.qty - i.returned_qty})`}>
            <input inputMode="numeric" value={qty[i.id] ?? 0} onChange={(e) => setQty({ ...qty, [i.id]: Math.min(i.qty - i.returned_qty, Number(e.target.value.replace(/\D/g, '')) || 0) })} />
          </Field>
        </div>
      ))}
      <Field label="État des articles">
        <select value={restock ? '1' : '0'} onChange={(e) => setRestock(e.target.value === '1')}>
          <option value="1">Bon état : remis en stock</option>
          <option value="0">Abîmé : passé en perte</option>
        </select>
      </Field>
      <Field label="Motif"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Taille, défaut, échange…" /></Field>
      <p className="small muted">Pour un échange : enregistrez le retour puis créez une nouvelle commande. Le remboursement éventuel se fait en annulant le paiement correspondant.</p>
    </Modal>
  );
}

export function DeliveryModal({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const { state, run, now } = useShop();
  const order = state.orders.find((o) => o.id === orderId)!;
  const client = state.clients.find((c) => c.id === order.client_id);
  const guessZone = state.delivery_zones.find((z) => client && z.name.toLowerCase() === client.commune.toLowerCase());
  const [zoneId, setZoneId] = useState(guessZone?.id ?? '');
  const [address, setAddress] = useState(client?.address ?? '');
  const [courier, setCourier] = useState(state.profiles.find((p) => p.role === 'livreur' && p.active)?.id ?? '');
  const [carrier, setCarrier] = useState('');
  const [date, setDate] = useState(toDay(now));
  const couriers = state.profiles.filter((p) => p.role === 'livreur' && p.active);
  const save = async () => {
    const id = newId();
    const code = newConfirmCode();
    if (await run({ type: 'create_delivery', id, order_id: orderId, zone_id: zoneId || null, address, courier_id: courier || null, carrier_name: courier ? '' : carrier, scheduled_date: date || null, confirm_code: code }, `Livraison planifiée. Code de remise : ${code}`)) onClose();
  };
  return (
    <Modal title="Organiser la livraison" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" onClick={save}>Planifier</button></>}>
      <div className="row">
        <Field label="Zone">
          <select value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
            <option value="">Choisir</option>
            {state.delivery_zones.map((z) => <option key={z.id} value={z.id}>{z.name} — {formatFCFA(z.fee)}</option>)}
          </select>
        </Field>
        <Field label="Date"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <Field label="Adresse précise"><input value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
      <div className="row">
        <Field label="Livreur interne">
          <select value={courier} onChange={(e) => setCourier(e.target.value)}>
            <option value="">Société de livraison</option>
            {couriers.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
          </select>
        </Field>
        {!courier && <Field label="Nom de la société"><input value={carrier} onChange={(e) => setCarrier(e.target.value)} /></Field>}
      </div>
      <p className="small muted">Un code de remise à 4 chiffres est créé : envoyez-le au client, il le donnera au livreur à la remise du colis.</p>
    </Modal>
  );
}
