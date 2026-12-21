import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ABIDJAN_ZONES,
  SEGMENT_LABELS,
  can,
  clientStats,
  formatDate,
  newId,
  orderTotals,
  paymentStatus,
  whatsappLink,
  type Client,
  type ClientSegment,
} from '@maison-souskan/core';
import { useShop } from '../shop';
import { Empty, Field, Modal, Money, OrderStatusBadge, PaymentBadge, openWhatsApp, userName, variantName } from '../ui';

const SEGMENT_COLORS: Record<ClientSegment, string> = { nouveau: 'blue', fidele: 'green', inactif: '', gros_panier: 'accent', vip: 'accent', echelonne_en_cours: 'orange' };

export function SegmentBadges({ segments }: { segments: ClientSegment[] }) {
  return (
    <span className="actions" style={{ gap: 4 }}>
      {segments.map((s) => <span key={s} className={`badge ${SEGMENT_COLORS[s]}`}>{SEGMENT_LABELS[s]}</span>)}
    </span>
  );
}

export function ClientsPage() {
  const { state, user, now } = useShop();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [segment, setSegment] = useState<ClientSegment | ''>('');
  const [sort, setSort] = useState<'nom' | 'depense'>('nom');
  const [creating, setCreating] = useState(false);
  const stats = useMemo(() => new Map(clientStats(state, now).map((s) => [s.client_id, s])), [state, now]);

  const list = state.clients
    .filter((c) => !q || `${c.name} ${c.whatsapp} ${c.commune}`.toLowerCase().includes(q.toLowerCase()))
    .filter((c) => !segment || stats.get(c.id)?.segments.includes(segment))
    .sort((a, b) => (sort === 'nom' ? a.name.localeCompare(b.name) : (stats.get(b.id)?.spent ?? 0) - (stats.get(a.id)?.spent ?? 0)));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Clients</h1>
          <div className="muted">{state.clients.length} clients</div>
        </div>
        {can(user!.role, 'gerer_clients') && <button className="btn primary" onClick={() => setCreating(true)}>+ Client</button>}
      </div>
      <div className="filters">
        <input placeholder="Nom, téléphone, commune" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={segment} onChange={(e) => setSegment(e.target.value as ClientSegment)}>
          <option value="">Tous les segments</option>
          {(Object.keys(SEGMENT_LABELS) as ClientSegment[]).map((s) => <option key={s} value={s}>{SEGMENT_LABELS[s]}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as 'nom')}>
          <option value="nom">Trier par nom</option>
          <option value="depense">Meilleurs clients d'abord</option>
        </select>
      </div>
      <div className="card table-wrap">
        {list.length === 0 ? <Empty>Aucun client.</Empty> : (
          <table>
            <thead><tr><th>Client</th><th>Commune</th><th>Segments</th><th className="right">Commandes</th><th className="right">Dépensé</th><th className="right">Reste dû</th></tr></thead>
            <tbody>
              {list.map((c) => {
                const s = stats.get(c.id)!;
                return (
                  <tr key={c.id} className="clickable" onClick={() => navigate(`/clients/${c.id}`)}>
                    <td><strong>{c.name}</strong><div className="small muted">{c.whatsapp}</div></td>
                    <td>{c.commune}</td>
                    <td><SegmentBadges segments={s.segments} /></td>
                    <td className="right">{s.orders}</td>
                    <td className="right"><Money value={s.spent} /></td>
                    <td className="right">{s.balance > 0 ? <Money value={s.balance} /> : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {creating && <ClientModal onClose={() => setCreating(false)} onSaved={(id) => navigate(`/clients/${id}`)} />}
    </>
  );
}

export function ClientDetailPage() {
  const { id } = useParams();
  const { state, user, now, run } = useShop();
  const [editing, setEditing] = useState(false);
  const client = state.clients.find((c) => c.id === id);
  if (!client) return <Empty>Client introuvable.</Empty>;
  const stats = clientStats(state, now).find((s) => s.client_id === client.id)!;
  const orders = state.orders.filter((o) => o.client_id === client.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const reservations = state.reservations.filter((r) => r.client_id === client.id);
  const payments = state.payments.filter((p) => orders.some((o) => o.id === p.order_id));

  return (
    <>
      <div className="page-head">
        <div>
          <Link to="/clients" className="small">← Clients</Link>
          <h1>{client.name}</h1>
          <SegmentBadges segments={stats.segments} />
        </div>
        <div className="actions">
          {client.whatsapp && <button className="btn" onClick={() => openWhatsApp(whatsappLink(client.whatsapp, `Bonjour ${client.name}, c'est ${state.settings.shop_name}. `))}>Écrire sur WhatsApp</button>}
          {can(user!.role, 'gerer_clients') && <button className="btn" onClick={() => setEditing(true)}>Modifier</button>}
          {user!.role === 'gerant' && client.name !== 'Client anonymisé' && (
            <button className="btn danger" onClick={() => { if (window.confirm('Effacer définitivement les données personnelles de ce client ? Ses ventes restent enregistrées sans son nom.')) void run({ type: 'anonymize_client', client_id: client.id }, 'Données du client effacées'); }}>Effacer ses données</button>
          )}
          {can(user!.role, 'gerer_commandes') && <Link className="btn primary" to={`/commandes/nouvelle?client=${client.id}`}>+ Commande</Link>}
        </div>
      </div>
      <div className="grid cols-2">
        <div className="card">
          <h3>Fiche</h3>
          <dl className="info">
            <dt>WhatsApp</dt><dd>{client.whatsapp || '—'}</dd>
            <dt>Facebook</dt><dd>{client.facebook || '—'}</dd>
            <dt>Commune</dt><dd>{client.commune || '—'}</dd>
            <dt>Adresse</dt><dd>{client.address || '—'}</dd>
            <dt>Préférences</dt><dd>{client.preferences || '—'}</dd>
            <dt>Messages promotionnels</dt><dd>{client.marketing_consent ? `Accepte (depuis le ${formatDate(client.consent_at)})` : 'Refuse ou non demandé'}</dd>
            <dt>Suivi par</dt><dd>{userName(state, client.seller_id)}</dd>
            <dt>Client depuis</dt><dd>{formatDate(client.created_at)}</dd>
          </dl>
        </div>
        <div className="card">
          <h3>Chiffres</h3>
          <dl className="info">
            <dt>Commandes</dt><dd>{stats.orders} dont {stats.delivered_orders} livrée(s)</dd>
            <dt>Total dépensé</dt><dd><Money value={stats.spent} /></dd>
            <dt>Panier moyen</dt><dd><Money value={stats.average_basket} /></dd>
            <dt>Reste dû</dt><dd><Money value={stats.balance} /></dd>
            <dt>Dernière commande</dt><dd>{formatDate(stats.last_order_at) || '—'}</dd>
          </dl>
        </div>
      </div>
      <div className="card table-wrap">
        <h3>Commandes</h3>
        {orders.length === 0 ? <Empty>Aucune commande.</Empty> : (
          <table>
            <thead><tr><th>N°</th><th>Date</th><th>Articles</th><th>Statut</th><th>Paiement</th><th className="right">Total</th></tr></thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td><Link to={`/commandes/${o.id}`}>{o.number}</Link></td>
                  <td>{formatDate(o.created_at)}</td>
                  <td className="small">{state.order_items.filter((i) => i.order_id === o.id).map((i) => variantName(state, i.variant_id)).join(', ')}</td>
                  <td><OrderStatusBadge status={o.status} /></td>
                  <td><PaymentBadge status={paymentStatus(state, o.id)} /></td>
                  <td className="right"><Money value={orderTotals(state, o.id).total} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="grid cols-2">
        <div className="card">
          <h3>Paiements</h3>
          {payments.length === 0 ? <div className="muted small">Aucun paiement.</div> : (
            <table><tbody>{payments.map((p) => <tr key={p.id}><td>{formatDate(p.paid_at)}</td><td className="right"><Money value={p.amount} /></td></tr>)}</tbody></table>
          )}
        </div>
        <div className="card">
          <h3>Réservations</h3>
          {reservations.length === 0 ? <div className="muted small">Aucune réservation.</div> : (
            <table><tbody>{reservations.map((r) => <tr key={r.id}><td>{formatDate(r.created_at)}</td><td>{variantName(state, r.variant_id)}</td><td>{r.status === 'active' ? 'En cours' : r.status === 'convertie' ? 'Vendue' : `Désistement : ${r.reason}`}</td></tr>)}</tbody></table>
          )}
        </div>
      </div>
      {editing && <ClientModal client={client} onClose={() => setEditing(false)} />}
    </>
  );
}

export function ClientModal({ client, onClose, onSaved }: { client?: Client; onClose: () => void; onSaved?: (id: string) => void }) {
  const { run } = useShop();
  const [form, setForm] = useState({
    name: client?.name ?? '',
    whatsapp: client?.whatsapp ?? '',
    facebook: client?.facebook ?? '',
    commune: client?.commune ?? '',
    address: client?.address ?? '',
    preferences: client?.preferences ?? '',
    marketing_consent: client?.marketing_consent ?? false,
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: k === 'marketing_consent' ? e.target.checked : e.target.value });
  const save = async () => {
    const id = client?.id ?? newId();
    if (await run({ type: 'upsert_client', client: { id, ...form } }, 'Client enregistré')) {
      onClose();
      onSaved?.(id);
    }
  };
  return (
    <Modal title={client ? 'Modifier le client' : 'Nouveau client'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" onClick={save}>Enregistrer</button></>}>
      <Field label="Nom"><input value={form.name} onChange={set('name')} autoFocus /></Field>
      <div className="row">
        <Field label="Numéro WhatsApp"><input type="tel" value={form.whatsapp} onChange={set('whatsapp')} placeholder="07 07 00 00 00" /></Field>
        <Field label="Profil Facebook"><input value={form.facebook} onChange={set('facebook')} /></Field>
      </div>
      <div className="row">
        <Field label="Commune ou quartier">
          <input list="communes" value={form.commune} onChange={set('commune')} />
          <datalist id="communes">{ABIDJAN_ZONES.map(([n]) => <option key={n} value={n} />)}</datalist>
        </Field>
        <Field label="Adresse de livraison"><input value={form.address} onChange={set('address')} /></Field>
      </div>
      <Field label="Préférences (tailles, styles)"><input value={form.preferences} onChange={set('preferences')} /></Field>
      <label className="actions"><input type="checkbox" checked={form.marketing_consent} onChange={set('marketing_consent')} /> Le client accepte de recevoir nos nouveautés et promotions</label>
      <p className="small muted">Loi ivoirienne n° 2013-450 : le consentement est daté. Le client peut demander à tout moment la suppression de ses données.</p>
    </Modal>
  );
}

/** Choix d'un client avec recherche et création rapide */
export function ClientPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { state } = useShop();
  const [creating, setCreating] = useState(false);
  return (
    <div className="field">
      <span>Client</span>
      <div className="actions" style={{ flexWrap: 'nowrap' }}>
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choisir un client</option>
          {[...state.clients].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.id} value={c.id}>{c.name}{c.whatsapp ? ` · ${c.whatsapp}` : ''}</option>)}
        </select>
        <button type="button" className="btn" onClick={() => setCreating(true)}>+ Nouveau</button>
      </div>
      {creating && <ClientModal onClose={() => setCreating(false)} onSaved={onChange} />}
    </div>
  );
}
