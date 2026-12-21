import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { availableQty, can, daysBetween, formatDate, newId } from '@maison-souskan/core';
import { useShop } from '../shop';
import { Empty, Field, Modal, clientName, userName, variantName } from '../ui';
import { ClientPicker } from './Clients';

export function ReservationsPage() {
  const { state, user, now, run } = useShop();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'active' | 'closes'>('active');
  const [creating, setCreating] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const alertDays = state.settings.reservation_alert_days;
  const role = user!.role;

  const list = state.reservations
    .filter((r) => (tab === 'active' ? r.status === 'active' : r.status !== 'active'))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

  // Taux de désistement par vendeur (VEN-08)
  const bySeller = new Map<string, { total: number; desist: number }>();
  for (const r of state.reservations) {
    const s = bySeller.get(r.seller_id) ?? { total: 0, desist: 0 };
    s.total += 1;
    if (r.status === 'desistement') s.desist += 1;
    bySeller.set(r.seller_id, s);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Réservations</h1>
          <div className="muted">Alerte après {alertDays} jours sans confirmation</div>
        </div>
        {can(role, 'reserver') && <button className="btn primary" onClick={() => setCreating(true)}>+ Réserver un article</button>}
      </div>
      <div className="tabs">
        <button className={tab === 'active' ? 'active' : ''} onClick={() => setTab('active')}>En cours ({state.reservations.filter((r) => r.status === 'active').length})</button>
        <button className={tab === 'closes' ? 'active' : ''} onClick={() => setTab('closes')}>Historique</button>
      </div>
      <div className="card table-wrap">
        {list.length === 0 ? <Empty>Aucune réservation.</Empty> : (
          <table>
            <thead>
              <tr><th>Date</th><th>Article</th><th>Client</th><th>Vendeur</th><th>{tab === 'active' ? 'Ancienneté' : 'Issue'}</th><th /></tr>
            </thead>
            <tbody>
              {list.map((r) => {
                const age = daysBetween(r.created_at, now);
                return (
                  <tr key={r.id}>
                    <td>{formatDate(r.created_at)}</td>
                    <td>{variantName(state, r.variant_id)}{r.qty > 1 && ` × ${r.qty}`}</td>
                    <td>{clientName(state, r.client_id)}</td>
                    <td className="small">{userName(state, r.seller_id)}</td>
                    <td>
                      {tab === 'active' ? (
                        <span className={`badge ${age >= alertDays ? 'red' : 'blue'}`}>{age} j</span>
                      ) : r.status === 'convertie' ? (
                        <span className="badge green">Vendue</span>
                      ) : (
                        <><span className="badge red">Désistement</span><div className="small muted">{r.reason}</div></>
                      )}
                    </td>
                    <td className="right">
                      {tab === 'active' && can(role, 'reserver') && (role !== 'vendeur' || r.seller_id === user!.id) && (
                        <div className="actions" style={{ justifyContent: 'flex-end' }}>
                          <button className="btn small primary" onClick={() => navigate(`/commandes/nouvelle?reservation=${r.id}`)}>Transformer en commande</button>
                          <button className="btn small danger" onClick={() => { setCancelId(r.id); setReason(''); }}>Désistement</button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {can(role, 'voir_toutes_commandes') && bySeller.size > 0 && (
        <div className="card">
          <h3>Désistements par vendeur</h3>
          <table>
            <tbody>
              {[...bySeller].map(([sid, s]) => {
                const rate = s.total ? s.desist / s.total : 0;
                return (
                  <tr key={sid}>
                    <td>{userName(state, sid)}</td>
                    <td className="small muted">{s.desist} sur {s.total} réservations</td>
                    <td className="right"><span className={`badge ${rate > 0.25 ? 'red' : 'green'}`}>{Math.round(rate * 100)} %{rate > 0.25 ? ' · à surveiller' : ''}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {creating && <ReserveModal onClose={() => setCreating(false)} />}
      {cancelId && (
        <Modal title="Enregistrer le désistement" onClose={() => setCancelId(null)} footer={<><button className="btn" onClick={() => setCancelId(null)}>Annuler</button><button className="btn primary" onClick={async () => { if (await run({ type: 'cancel_reservation', reservation_id: cancelId, reason }, "L'article est remis en vente")) setCancelId(null); }}>Confirmer</button></>}>
          <Field label="Motif du désistement">
            <select value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">Choisir</option>
              {['Le client a changé d’avis', 'Client injoignable', 'Taille ou couleur ne convient pas', 'Prix trop élevé', 'Article trouvé ailleurs', 'Autre'].map((m) => <option key={m}>{m}</option>)}
            </select>
          </Field>
          <p className="small muted">L'article redevient disponible à la vente.</p>
        </Modal>
      )}
    </>
  );
}

export function ReserveModal({ variantId, onClose }: { variantId?: string; onClose: () => void }) {
  const { state, run } = useShop();
  const [variant, setVariant] = useState(variantId ?? '');
  const [clientId, setClientId] = useState('');
  const [qty, setQty] = useState('1');
  const locations = state.locations.filter((l) => variant && availableQty(state, variant, l.id) > 0);
  const [location, setLocation] = useState('');
  const loc = location || locations[0]?.id || '';
  const options = state.variants.filter((v) => availableQty(state, v.id) > 0);

  const save = async () => {
    if (await run({ type: 'reserve', id: newId(), variant_id: variant, location_id: loc, client_id: clientId, qty: Number(qty) }, 'Article réservé')) onClose();
  };
  return (
    <Modal title="Réserver un article" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" disabled={!variant || !clientId || !loc} onClick={save}>Réserver</button></>}>
      <Field label="Article">
        <select value={variant} onChange={(e) => setVariant(e.target.value)}>
          <option value="">Choisir un article disponible</option>
          {options.map((v) => <option key={v.id} value={v.id}>{variantName(state, v.id)} — {availableQty(state, v.id)} dispo.</option>)}
        </select>
      </Field>
      <ClientPicker value={clientId} onChange={setClientId} />
      <div className="row">
        {locations.length > 1 && (
          <Field label="Emplacement">
            <select value={loc} onChange={(e) => setLocation(e.target.value)}>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({availableQty(state, variant, l.id)})</option>)}
            </select>
          </Field>
        )}
        <Field label="Quantité"><input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} /></Field>
      </div>
    </Modal>
  );
}
