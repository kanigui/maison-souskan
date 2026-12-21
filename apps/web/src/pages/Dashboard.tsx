import { Link } from 'react-router-dom';
import { PAYMENT_METHOD_LABELS, can, dashboard, formatDate, notificationsFor, salesByDay, slowMovingArticles, topClients, formatFCFA, type PaymentMethod } from '@maison-souskan/core';
import { useShop } from '../shop';
import { Kpi, Money } from '../ui';

export function DashboardPage() {
  const { state, user, now } = useShop();
  const d = dashboard(state, now);
  const series = salesByDay(state, now, 30);
  const max = Math.max(1, ...series.map((x) => x.amount));
  const notifs = notificationsFor(state, user!, now).filter((n) => !n.done).slice(0, 6);
  const top = topClients(state, now, 5);
  const slow = slowMovingArticles(state, now);
  const showMargins = can(user!.role, 'voir_marges');

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Tableau de bord</h1>
          <div className="muted">{formatDate(now)}</div>
        </div>
        {can(user!.role, 'gerer_commandes') && <Link className="btn primary" to="/commandes/nouvelle">+ Nouvelle commande</Link>}
      </div>

      <div className="grid kpis">
        <Kpi label="Ventes du jour" value={<Money value={d.sales_today} />} sub="Commandes livrées et payées" />
        <Kpi label="Ventes du mois" value={<Money value={d.sales_month} />} sub={showMargins && d.margin_month != null ? `Marge : ${formatFCFA(d.margin_month)}` : undefined} />
        <Kpi label="Encaissé aujourd'hui" value={<Money value={d.cash_in_today} />} sub={`Ce mois : ${formatFCFA(d.cash_in_month)}`} />
        <Kpi label="Créances clients" value={<Money value={d.receivables} />} sub="Restes à payer, y compris échelonnés" />
        <Kpi label="Commandes en cours" value={d.pending_orders} sub={`${d.deliveries_today} livraison(s) prévue(s) aujourd'hui`} />
        <Kpi label="Stock" value={`${d.stock_units} pièces`} sub={showMargins && d.stock_value != null ? `Valeur au coût : ${formatFCFA(d.stock_value)}` : `${d.low_stock_articles} article(s) sous le seuil`} />
        <Kpi label="Réservations actives" value={d.active_reservations} />
      </div>

      <div className="grid cols-2">
        <div className="card">
          <h3>Encaissements des 30 derniers jours</h3>
          <div className="bars" aria-label="Graphique des encaissements">
            {series.map((x) => (
              <div key={x.day} style={{ height: `${(x.amount / max) * 100}%` }} title={`${formatDate(x.day)} : ${formatFCFA(x.amount)}`} />
            ))}
          </div>
          <div className="small muted" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
            <span>{formatDate(series[0]?.day)}</span>
            <span>{formatDate(series.at(-1)?.day)}</span>
          </div>
          <h3 style={{ marginTop: 18 }}>Trésorerie du mois par moyen de paiement</h3>
          <table>
            <tbody>
              {(Object.keys(d.cash_by_method) as PaymentMethod[]).map((m) => (
                <tr key={m}>
                  <td>{PAYMENT_METHOD_LABELS[m]}</td>
                  <td className="right"><Money value={d.cash_by_method[m]} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div>
          <div className="card">
            <div className="page-head" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>À traiter</h3>
              <Link to="/notifications" className="small">Tout voir</Link>
            </div>
            {notifs.length === 0 && <div className="muted small">Rien à signaler.</div>}
            {notifs.map((n) => (
              <div key={n.key} className="notif">
                <span className={`dot ${n.level}`} />
                <div>
                  <strong>{n.title}</strong>
                  <div className="small muted">{n.body}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="card">
            <h3>Meilleurs clients</h3>
            {top.length === 0 && <div className="muted small">Pas encore de vente.</div>}
            <table>
              <tbody>
                {top.map((t, i) => (
                  <tr key={t.client_id}>
                    <td>{i + 1}. <Link to={`/clients/${t.client_id}`}>{t.client.name}</Link></td>
                    <td className="small muted">{t.delivered_orders} commande(s)</td>
                    <td className="right"><Money value={t.spent} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {slow.length > 0 && (
            <div className="card">
              <h3>Articles qui ne tournent pas</h3>
              <div className="small muted">Aucune vente depuis {state.settings.slow_moving_days} jours : à mettre en promotion.</div>
              <ul className="small">
                {slow.slice(0, 8).map((id) => (
                  <li key={id}>{state.articles.find((a) => a.id === id)?.name}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
