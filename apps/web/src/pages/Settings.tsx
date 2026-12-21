import { useState } from 'react';
import { ROLE_LABELS, formatFCFA, newId, type DeliveryZone, type Location, type Profile, type Role, type Settings } from '@maison-souskan/core';
import { isDemo, supabase, useShop } from '../shop';
import { Field, Modal, Money } from '../ui';
import { exportClients, exportOrders, exportPayments } from '../exports';

export function SettingsPage() {
  const [tab, setTab] = useState<'general' | 'utilisateurs' | 'zones' | 'emplacements' | 'lots' | 'exports'>('general');
  return (
    <>
      <div className="page-head"><h1>Paramètres</h1></div>
      <div className="tabs">
        {([['general', 'Général'], ['utilisateurs', 'Utilisateurs et rôles'], ['zones', 'Zones de livraison'], ['emplacements', 'Emplacements'], ['lots', 'Lots'], ['exports', 'Exports']] as const).map(([k, l]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'general' && <General />}
      {tab === 'utilisateurs' && <Users />}
      {tab === 'zones' && <Zones />}
      {tab === 'emplacements' && <Locations />}
      {tab === 'lots' && <Lots />}
      {tab === 'exports' && <Exports />}
    </>
  );
}

function General() {
  const { state, run } = useShop();
  const [s, setS] = useState<Settings>(state.settings);
  const num = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: Number(e.target.value.replace(/[^\d.]/g, '')) || 0 });
  const txt = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: e.target.value });
  return (
    <div className="card">
      <div className="row">
        <Field label="Nom de la boutique"><input value={s.shop_name} onChange={txt('shop_name')} /></Field>
        <Field label="Numéro WhatsApp de la boutique"><input value={s.shop_whatsapp} onChange={txt('shop_whatsapp')} placeholder="2250700000000" /></Field>
        <Field label="Adresse publique de l'application"><input value={s.public_url} onChange={txt('public_url')} placeholder="https://gestion.maisonsouskan.ci" /></Field>
      </div>
      <h3>Prix</h3>
      <div className="row">
        <Field label="Coefficient prix de vente / coût"><input value={s.price_coefficient} onChange={num('price_coefficient')} /></Field>
        <Field label="Arrondi des prix proposés (FCFA)"><input value={s.price_rounding} onChange={num('price_rounding')} /></Field>
      </div>
      <h3>Alertes et segments</h3>
      <div className="row">
        <Field label="Alerte réservation après (jours)"><input value={s.reservation_alert_days} onChange={num('reservation_alert_days')} /></Field>
        <Field label="Article qui ne tourne pas après (jours)"><input value={s.slow_moving_days} onChange={num('slow_moving_days')} /></Field>
        <Field label="Client inactif après (jours)"><input value={s.inactive_client_days} onChange={num('inactive_client_days')} /></Field>
        <Field label="Client fidèle à partir de (commandes)"><input value={s.loyal_client_orders} onChange={num('loyal_client_orders')} /></Field>
        <Field label="Gros panier à partir de (FCFA)"><input value={s.big_basket_amount} onChange={num('big_basket_amount')} /></Field>
        <Field label="Nombre de clients VIP"><input value={s.vip_count} onChange={num('vip_count')} /></Field>
      </div>
      <button className="btn primary" onClick={() => run({ type: 'update_settings', settings: s }, 'Paramètres enregistrés')}>Enregistrer</button>
    </div>
  );
}

function Users() {
  const { state, run, user } = useShop();
  const [editing, setEditing] = useState<Profile | null>(null);
  const [inviting, setInviting] = useState(false);
  return (
    <div className="card table-wrap">
      <div className="page-head" style={{ marginBottom: 8 }}>
        <div className="muted small">Le gérant crée les comptes et choisit le rôle de chacun. Un vendeur ne voit ni les marges ni les coûts.</div>
        <button className="btn primary" onClick={() => setInviting(true)}>+ Inviter un collaborateur</button>
      </div>
      <table>
        <thead><tr><th>Nom</th><th>Téléphone</th><th>Rôle</th><th>Statut</th><th /></tr></thead>
        <tbody>
          {state.profiles.map((p) => (
            <tr key={p.id}>
              <td>{p.full_name}</td>
              <td>{p.phone}</td>
              <td>{ROLE_LABELS[p.role]}</td>
              <td>{p.active ? <span className="badge green">Actif</span> : <span className="badge orange">En attente</span>}</td>
              <td className="right">
                <div className="actions" style={{ justifyContent: 'flex-end' }}>
                  {!p.active && <button className="btn small primary" onClick={() => run({ type: 'upsert_profile', profile: { ...p, active: true } }, 'Compte activé')}>Activer</button>}
                  {p.active && p.id !== user!.id && <button className="btn small danger" onClick={() => run({ type: 'upsert_profile', profile: { ...p, active: false } }, 'Compte désactivé')}>Désactiver</button>}
                  <button className="btn small" onClick={() => setEditing(p)}>Modifier</button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {editing && <ProfileModal profile={editing} onClose={() => setEditing(null)} />}
      {inviting && <InviteModal onClose={() => setInviting(false)} />}
    </div>
  );
}

function ProfileModal({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const { run } = useShop();
  const [p, setP] = useState(profile);
  return (
    <Modal title="Modifier le collaborateur" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" onClick={async () => { if (await run({ type: 'upsert_profile', profile: p }, 'Enregistré')) onClose(); }}>Enregistrer</button></>}>
      <Field label="Nom"><input value={p.full_name} onChange={(e) => setP({ ...p, full_name: e.target.value })} /></Field>
      <Field label="Téléphone"><input value={p.phone ?? ''} onChange={(e) => setP({ ...p, phone: e.target.value })} /></Field>
      <Field label="Rôle">
        <select value={p.role} onChange={(e) => setP({ ...p, role: e.target.value as Role })}>
          {(Object.keys(ROLE_LABELS) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </select>
      </Field>
    </Modal>
  );
}

function InviteModal({ onClose }: { onClose: () => void }) {
  const { run, notify, store } = useShop();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Role>('vendeur');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      if (isDemo) {
        await run({ type: 'upsert_profile', profile: { id: newId(), full_name: name, phone, role, active: true } }, 'Collaborateur ajouté (démonstration)');
      } else {
        const { data, error } = await supabase!.functions.invoke('invite-user', { body: { email, full_name: name, phone, role, redirect_to: window.location.origin } });
        if (error || data?.error) throw new Error(data?.error ?? error?.message);
        await store.refresh();
        notify(`Invitation envoyée à ${email}`);
      }
      onClose();
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Inviter un collaborateur" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" disabled={busy || !name || (!isDemo && !email)} onClick={save}>Inviter</button></>}>
      <Field label="Nom"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      {!isDemo && <Field label="Adresse e-mail (l'invitation y sera envoyée)"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>}
      <Field label="Téléphone"><input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
      <Field label="Rôle">
        <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {(Object.keys(ROLE_LABELS) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </select>
      </Field>
    </Modal>
  );
}

function Zones() {
  const { state, run } = useShop();
  const [z, setZ] = useState<DeliveryZone | null>(null);
  return (
    <div className="card table-wrap">
      <div className="page-head" style={{ marginBottom: 8 }}>
        <div className="muted small">Grille des frais de livraison (proposés automatiquement dans les commandes).</div>
        <button className="btn primary" onClick={() => setZ({ id: newId(), name: '', area: 'abidjan', fee: 1500 })}>+ Zone</button>
      </div>
      <table>
        <thead><tr><th>Zone</th><th>Secteur</th><th className="right">Frais</th><th /></tr></thead>
        <tbody>
          {[...state.delivery_zones].sort((a, b) => a.area.localeCompare(b.area) || a.fee - b.fee).map((zone) => (
            <tr key={zone.id}><td>{zone.name}</td><td>{zone.area === 'abidjan' ? 'Abidjan' : 'Intérieur'}</td><td className="right"><Money value={zone.fee} /></td><td className="right"><button className="btn small" onClick={() => setZ(zone)}>Modifier</button></td></tr>
          ))}
        </tbody>
      </table>
      {z && (
        <Modal title="Zone de livraison" onClose={() => setZ(null)} footer={<><button className="btn" onClick={() => setZ(null)}>Annuler</button><button className="btn primary" onClick={async () => { if (await run({ type: 'upsert_zone', zone: z }, 'Zone enregistrée')) setZ(null); }}>Enregistrer</button></>}>
          <Field label="Nom"><input value={z.name} onChange={(e) => setZ({ ...z, name: e.target.value })} /></Field>
          <div className="row">
            <Field label="Secteur"><select value={z.area} onChange={(e) => setZ({ ...z, area: e.target.value as 'abidjan' })}><option value="abidjan">Abidjan</option><option value="interieur">Intérieur du pays</option></select></Field>
            <Field label={`Frais (${formatFCFA(z.fee)})`}><input inputMode="numeric" value={z.fee} onChange={(e) => setZ({ ...z, fee: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Locations() {
  const { state, run } = useShop();
  const [l, setL] = useState<Location | null>(null);
  const sellers = state.profiles.filter((p) => p.role === 'vendeur');
  return (
    <div className="card table-wrap">
      <div className="page-head" style={{ marginBottom: 8 }}>
        <div className="muted small">Lieux où se trouve le stock : dépôt, domicile, stock confié à un vendeur.</div>
        <button className="btn primary" onClick={() => setL({ id: newId(), name: '', kind: 'depot', seller_id: null })}>+ Emplacement</button>
      </div>
      <table>
        <tbody>
          {state.locations.map((loc) => (
            <tr key={loc.id}><td>{loc.name}</td><td>{loc.kind === 'vendeur' ? `Confié à ${state.profiles.find((p) => p.id === loc.seller_id)?.full_name ?? ''}` : loc.kind === 'depot' ? 'Dépôt' : 'Domicile'}</td><td className="right"><button className="btn small" onClick={() => setL(loc)}>Modifier</button></td></tr>
          ))}
        </tbody>
      </table>
      {l && (
        <Modal title="Emplacement" onClose={() => setL(null)} footer={<><button className="btn" onClick={() => setL(null)}>Annuler</button><button className="btn primary" onClick={async () => { if (await run({ type: 'upsert_location', location: l }, 'Emplacement enregistré')) setL(null); }}>Enregistrer</button></>}>
          <Field label="Nom"><input value={l.name} onChange={(e) => setL({ ...l, name: e.target.value })} /></Field>
          <Field label="Type">
            <select value={l.kind} onChange={(e) => setL({ ...l, kind: e.target.value as Location['kind'] })}>
              <option value="depot">Dépôt</option><option value="domicile">Domicile</option><option value="vendeur">Stock confié à un vendeur</option>
            </select>
          </Field>
          {l.kind === 'vendeur' && (
            <Field label="Vendeur"><select value={l.seller_id ?? ''} onChange={(e) => setL({ ...l, seller_id: e.target.value || null })}><option value="">Choisir</option>{sellers.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></Field>
          )}
        </Modal>
      )}
    </div>
  );
}

function Lots() {
  const { state, run, now } = useShop();
  const [code, setCode] = useState(`LOT-${now.slice(0, 4)}-${String(state.lots.length + 1).padStart(2, '0')}`);
  const [label, setLabel] = useState('');
  return (
    <div className="card">
      <p className="muted small">En V1, le lot sert à rattacher chaque article à son arrivage. Les sessions d'achat complètes (budget en euros, confrontation des fonds) arrivent en V2.</p>
      <table><tbody>{state.lots.map((l) => <tr key={l.id}><td>{l.code}</td><td>{l.label}</td><td className="small muted">{state.articles.filter((a) => a.lot_id === l.id).length} article(s)</td></tr>)}</tbody></table>
      <div className="row" style={{ alignItems: 'end', marginTop: 12 }}>
        <Field label="Code"><input value={code} onChange={(e) => setCode(e.target.value)} /></Field>
        <Field label="Description"><input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Ex. arrivage de janvier" /></Field>
        <button className="btn primary" style={{ marginBottom: 12 }} onClick={() => run({ type: 'upsert_lot', lot: { id: newId(), code, label, opened_at: new Date().toISOString() } }, 'Lot créé')}>Créer le lot</button>
      </div>
    </div>
  );
}

function Exports() {
  const { state } = useShop();
  return (
    <div className="card">
      <p className="muted">Fichiers CSV lisibles par Excel, à transmettre au comptable.</p>
      <div className="actions">
        <button className="btn" onClick={() => exportOrders(state)}>Commandes</button>
        <button className="btn" onClick={() => exportPayments(state)}>Encaissements</button>
        <button className="btn" onClick={() => exportClients(state)}>Clients</button>
      </div>
    </div>
  );
}
