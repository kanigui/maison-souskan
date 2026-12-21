import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatDate, notificationsFor, type AppNotification } from '@maison-souskan/core';
import { useShop } from '../shop';
import { Empty } from '../ui';

const LEVEL_LABEL = { urgent: 'Urgent', a_traiter: 'À traiter', information: 'Information' } as const;

function linkFor(n: AppNotification): string {
  switch (n.ref_type) {
    case 'commande':
      return `/commandes/${n.ref_id}`;
    case 'reservation':
      return '/reservations';
    case 'article':
      return '/stock';
    case 'livraison':
    case 'livreur':
      return '/livraisons';
  }
}

export function NotificationsPage() {
  const { state, user, now, run } = useShop();
  const navigate = useNavigate();
  const [showDone, setShowDone] = useState(false);
  const all = notificationsFor(state, user!, now);
  const list = all.filter((n) => showDone || !n.done);
  const groups = (['urgent', 'a_traiter', 'information'] as const).map((level) => ({ level, items: list.filter((n) => n.level === level) }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Notifications</h1>
          <div className="muted">{all.filter((n) => !n.done).length} à traiter</div>
        </div>
        <label className="actions"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Afficher les notifications traitées</label>
      </div>
      {list.length === 0 && <Empty>Tout est à jour.</Empty>}
      {groups.filter((g) => g.items.length).map((g) => (
        <div key={g.level} className="card">
          <h3>{LEVEL_LABEL[g.level]} ({g.items.length})</h3>
          {g.items.map((n) => (
            <div key={n.key} className={`notif ${n.read || n.done ? 'read' : ''}`}>
              <span className={`dot ${n.level}`} />
              <div style={{ flex: 1, cursor: 'pointer' }} onClick={() => { void run({ type: 'mark_notification', key: n.key, read: true }); navigate(linkFor(n)); }}>
                <strong>{n.title}</strong>
                <div className="small muted">{n.body}</div>
                <div className="small muted">{formatDate(n.created_at)}</div>
              </div>
              <div className="actions">
                {!n.read && !n.done && <button className="btn small" onClick={() => run({ type: 'mark_notification', key: n.key, read: true })}>Lu</button>}
                {!n.done && <button className="btn small" onClick={() => run({ type: 'mark_notification', key: n.key, done: true })}>Traité</button>}
              </div>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}
