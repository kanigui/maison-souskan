import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useState } from 'react';
import { DomainError, ROLE_LABELS, SupabaseStore, can, notificationsFor, type Capability } from '@maison-souskan/core';
import { isDemo, resetDemo, switchDemoUser, useShop } from './shop';
import { Field } from './ui';
import { DashboardPage } from './pages/Dashboard';
import { StockPage } from './pages/Stock';
import { ReservationsPage } from './pages/Reservations';
import { OrdersPage, OrderDetailPage } from './pages/Orders';
import { NewOrderPage } from './pages/NewOrder';
import { ClientsPage, ClientDetailPage } from './pages/Clients';
import { DeliveriesPage } from './pages/Deliveries';
import { NotificationsPage } from './pages/Notifications';
import { SettingsPage } from './pages/Settings';
import { JournalPage } from './pages/Journal';
import { CatalogPage } from './pages/Catalog';

interface NavItem {
  to: string;
  label: string;
  ico: string;
  cap?: Capability;
  any?: Capability[];
}

const NAV: NavItem[] = [
  { to: '/', label: 'Tableau de bord', ico: '◧', cap: 'voir_tableau_de_bord' },
  { to: '/commandes', label: 'Commandes', ico: '🧾', any: ['gerer_commandes', 'voir_toutes_commandes'] },
  { to: '/stock', label: 'Stock', ico: '📦', any: ['gerer_articles', 'reserver', 'voir_toutes_commandes'] },
  { to: '/reservations', label: 'Réservations', ico: '🔖', any: ['reserver', 'voir_toutes_commandes'] },
  { to: '/clients', label: 'Clients', ico: '👥', any: ['gerer_clients', 'voir_toutes_commandes'] },
  { to: '/livraisons', label: 'Livraisons', ico: '🛵', any: ['gerer_livraisons', 'livrer', 'voir_toutes_commandes'] },
  { to: '/notifications', label: 'Notifications', ico: '🔔' },
  { to: '/journal', label: 'Journal', ico: '📜', cap: 'voir_journal' },
  { to: '/parametres', label: 'Paramètres', ico: '⚙', cap: 'gerer_parametres' },
];

function allowed(role: Parameters<typeof can>[0], item: NavItem) {
  if (item.cap) return can(role, item.cap);
  if (item.any) return item.any.some((c) => can(role, c));
  return true;
}

export function App() {
  const location = useLocation();
  if (location.pathname.startsWith('/catalogue')) {
    return (
      <Routes>
        <Route path="/catalogue" element={<CatalogPage />} />
        <Route path="/catalogue/:id" element={<CatalogPage />} />
      </Routes>
    );
  }
  return <BackOffice />;
}

function BackOffice() {
  const { user, ready, state, now, toast, store } = useShop();
  if (!ready) return <div className="empty">Chargement…</div>;
  if (!user) return <Login />;
  if (!user.active) return <Inactive />;

  const unread = notificationsFor(state, user, now).filter((n) => !n.done && !n.read).length;
  const items = NAV.filter((i) => allowed(user.role, i));
  const home = can(user.role, 'voir_tableau_de_bord') ? '/' : items[0]?.to ?? '/notifications';
  const mobileItems = items.slice(0, 5);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">{state.settings.shop_name}</div>
        <nav className="nav">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.to === '/'}>
              <span>
                {i.ico} {i.label}
              </span>
              {i.to === '/notifications' && unread > 0 && <span className="count">{unread}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div><strong>{user.full_name}</strong></div>
          <div className="muted">{ROLE_LABELS[user.role]}</div>
          {store instanceof SupabaseStore && (
            <button className="btn small" style={{ marginTop: 8 }} onClick={() => void store.signOut()}>
              Se déconnecter
            </button>
          )}
        </div>
      </aside>
      <main className="main">
        {isDemo && <DemoBanner />}
        <Routes>
          <Route path="/" element={can(user.role, 'voir_tableau_de_bord') ? <DashboardPage /> : <Navigate to={home} replace />} />
          <Route path="/commandes" element={<OrdersPage />} />
          <Route path="/commandes/nouvelle" element={<NewOrderPage />} />
          <Route path="/commandes/:id" element={<OrderDetailPage />} />
          <Route path="/stock" element={<StockPage />} />
          <Route path="/reservations" element={<ReservationsPage />} />
          <Route path="/clients" element={<ClientsPage />} />
          <Route path="/clients/:id" element={<ClientDetailPage />} />
          <Route path="/livraisons" element={<DeliveriesPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/journal" element={<JournalPage />} />
          <Route path="/parametres" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to={home} replace />} />
        </Routes>
      </main>
      <nav className="bottom-nav">
        {mobileItems.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.to === '/'}>
            <span className="ico">{i.ico}</span>
            {i.label.split(' ')[0]}
            {i.to === '/notifications' && unread > 0 && <span className="count">{unread}</span>}
          </NavLink>
        ))}
      </nav>
      {toast && <div className={`toast ${toast.kind}`} role="status">{toast.message}</div>}
    </div>
  );
}

function DemoBanner() {
  const { store, state, user } = useShop();
  return (
    <div className="demo-banner">
      <strong>Mode démonstration</strong>
      <span>Données fictives enregistrées dans ce navigateur. Voir l'application en tant que :</span>
      <select style={{ width: 'auto', minHeight: 32, padding: '4px 8px' }} value={user?.id} onChange={(e) => switchDemoUser(store, e.target.value)}>
        {state.profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.full_name} — {ROLE_LABELS[p.role]}
          </option>
        ))}
      </select>
      <button className="btn small" onClick={() => confirmReset(() => void resetDemo(store))}>
        Réinitialiser
      </button>
    </div>
  );
}

function confirmReset(fn: () => void) {
  if (window.confirm('Remettre les données de démonstration à zéro ?')) fn();
}

function Login() {
  const { store, toast } = useShop();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(store instanceof SupabaseStore)) return;
    setBusy(true);
    setError('');
    try {
      if (mode === 'login') await store.signIn(email.trim(), password);
      else {
        const { error } = await store.client.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
        if (error) throw new DomainError(error.message);
        setError('Un lien de réinitialisation vous a été envoyé par e-mail.');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="login card">
      <div className="brand" style={{ padding: 0, marginBottom: 12 }}>Maison Souskan</div>
      <h2>{mode === 'login' ? 'Connexion' : 'Mot de passe oublié'}</h2>
      <form onSubmit={submit}>
        <Field label="Adresse e-mail">
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        {mode === 'login' && (
          <Field label="Mot de passe">
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </Field>
        )}
        {error && <p className="small" style={{ color: 'var(--red)' }}>{error}</p>}
        <button className="btn primary" style={{ width: '100%' }} disabled={busy}>
          {mode === 'login' ? 'Se connecter' : 'Envoyer le lien'}
        </button>
      </form>
      <p className="small" style={{ marginTop: 14 }}>
        <a href="#" onClick={(e) => { e.preventDefault(); setMode(mode === 'login' ? 'reset' : 'login'); setError(''); }}>
          {mode === 'login' ? 'Mot de passe oublié ?' : 'Retour à la connexion'}
        </a>
      </p>
      <p className="small muted">Les comptes sont créés par le gérant. Le premier compte créé devient gérant.</p>
      {toast && <div className={`toast ${toast.kind}`}>{toast.message}</div>}
    </div>
  );
}

function Inactive() {
  const { store } = useShop();
  return (
    <div className="login card">
      <h2>Compte en attente</h2>
      <p>Votre compte est créé. Le gérant doit l'activer et vous attribuer un rôle avant que vous puissiez travailler.</p>
      {store instanceof SupabaseStore && (
        <button className="btn" onClick={() => void store.signOut()}>Se déconnecter</button>
      )}
    </div>
  );
}
