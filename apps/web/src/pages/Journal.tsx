import { useState } from 'react';
import { formatDateTime } from '@maison-souskan/core';
import { useShop } from '../shop';
import { Empty, userName } from '../ui';
import { downloadCsv } from '../exports';

const ACTION_LABELS: Record<string, string> = {
  modification_prix: 'Modification de prix',
  annulation_commande: 'Annulation de commande',
  encaissement: 'Encaissement',
  annulation_paiement: 'Annulation de paiement',
  retour: 'Retour client',
  remise: 'Remise accordée',
  remise_especes: 'Remise des espèces',
  stock_ajustement: "Ajustement d'inventaire",
  stock_perte: 'Perte',
  stock_casse: 'Casse',
  stock_don: 'Don',
  changement_role: 'Changement de rôle',
  parametres: 'Paramètres modifiés',
  anonymisation_client: 'Effacement des données d’un client',
  invitation: 'Invitation d’un collaborateur',
};

export function JournalPage() {
  const { state } = useShop();
  const [action, setAction] = useState('');
  const list = [...state.audit_log].filter((a) => !action || a.action === action).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Journal des actions sensibles</h1>
          <div className="muted">Qui a modifié un prix, annulé une commande, encaissé ou remboursé un paiement</div>
        </div>
        <button className="btn" onClick={() => downloadCsv('journal.csv', list.map((a) => ({ date: formatDateTime(a.created_at), utilisateur: userName(state, a.actor_id), action: ACTION_LABELS[a.action] ?? a.action, objet: a.entity, reference: a.entity_id ?? '', details: JSON.stringify(a.details) })))}>Exporter (CSV)</button>
      </div>
      <div className="filters">
        <select value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">Toutes les actions</option>
          {Object.entries(ACTION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="card table-wrap">
        {list.length === 0 ? <Empty>Aucune action enregistrée.</Empty> : (
          <table>
            <thead><tr><th>Date</th><th>Utilisateur</th><th>Action</th><th>Détails</th></tr></thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id}>
                  <td className="small">{formatDateTime(a.created_at)}</td>
                  <td>{userName(state, a.actor_id)}</td>
                  <td>{ACTION_LABELS[a.action] ?? a.action}</td>
                  <td className="small muted">{Object.entries(a.details).map(([k, v]) => `${k} : ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
