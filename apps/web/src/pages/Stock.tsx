import { useMemo, useState } from 'react';
import {
  MOVEMENT_KIND_LABELS,
  articleCost,
  articleShareText,
  articleStock,
  can,
  formatDateTime,
  newId,
  stockLevels,
  suggestedSalePrice,
  variantPrice,
  whatsappShareLink,
  type Article,
  type MovementKind,
  type Variant,
} from '@maison-souskan/core';
import { useShop } from '../shop';
import { Empty, Field, Modal, Money, locationName, openWhatsApp, userName, variantName } from '../ui';
import { uploadPhoto } from '../photos';
import { ReserveModal } from './Reservations';

export function StockPage() {
  const { state, user } = useShop();
  const [tab, setTab] = useState<'articles' | 'niveaux' | 'mouvements'>('articles');
  const [q, setQ] = useState('');
  const [lot, setLot] = useState('');
  const [cat, setCat] = useState('');
  const [status, setStatus] = useState('');
  const [view, setView] = useState<'grille' | 'liste'>('grille');
  const [editing, setEditing] = useState<Article | 'new' | null>(null);
  const [moving, setMoving] = useState(false);
  const [detail, setDetail] = useState<Article | null>(null);
  const role = user!.role;

  const categories = [...new Set(state.articles.map((a) => a.category).filter(Boolean))].sort();
  const articles = useMemo(
    () =>
      state.articles
        .filter((a) => !q || `${a.name} ${a.code}`.toLowerCase().includes(q.toLowerCase()))
        .filter((a) => !lot || a.lot_id === lot)
        .filter((a) => !cat || a.category === cat)
        .map((a) => ({ a, s: articleStock(state, a.id) }))
        .filter(({ s }) => !status || s.status === status)
        .sort((x, y) => x.a.name.localeCompare(y.a.name)),
    [state, q, lot, cat, status],
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Stock</h1>
          <div className="muted">{state.articles.length} articles</div>
        </div>
        <div className="actions">
          {can(role, 'mouvements_stock') && <button className="btn" onClick={() => setMoving(true)}>Mouvement de stock</button>}
          {can(role, 'gerer_articles') && <button className="btn primary" onClick={() => setEditing('new')}>+ Article</button>}
        </div>
      </div>

      <div className="tabs">
        <button className={tab === 'articles' ? 'active' : ''} onClick={() => setTab('articles')}>Articles</button>
        <button className={tab === 'niveaux' ? 'active' : ''} onClick={() => setTab('niveaux')}>Quantités par taille et emplacement</button>
        {can(role, 'mouvements_stock') && <button className={tab === 'mouvements' ? 'active' : ''} onClick={() => setTab('mouvements')}>Historique des mouvements</button>}
      </div>

      {tab === 'articles' && (
        <>
          <div className="filters">
            <input placeholder="Rechercher un article" value={q} onChange={(e) => setQ(e.target.value)} />
            <select value={lot} onChange={(e) => setLot(e.target.value)}>
              <option value="">Tous les lots</option>
              {state.lots.map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}
            </select>
            <select value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">Toutes catégories</option>
              {categories.map((c) => <option key={c}>{c}</option>)}
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Tous statuts</option>
              <option value="disponible">Disponible</option>
              <option value="reserve">Réservé / vendu en attente</option>
              <option value="epuise">Épuisé</option>
            </select>
            <button className="btn" onClick={() => setView(view === 'grille' ? 'liste' : 'grille')}>{view === 'grille' ? 'Liste' : 'Grille'}</button>
          </div>
          {articles.length === 0 && <Empty>Aucun article.</Empty>}
          {view === 'grille' ? (
            <div className="tiles">
              {articles.map(({ a, s }) => (
                <div key={a.id} className="tile" onClick={() => setDetail(a)}>
                  <div className="photo">{a.photos[0] ? <img src={a.photos[0]} alt={a.name} loading="lazy" /> : '👗'}</div>
                  <div className="body">
                    <strong>{a.name}</strong>
                    <div className="small muted">{a.code} · {a.category}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
                      <Money value={a.sale_price} />
                      <StockBadge available={s.available} below={s.below_threshold} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="card table-wrap">
              <table>
                <thead>
                  <tr><th>Article</th><th>Catégorie</th><th>Lot</th><th className="right">Prix</th>{can(role, 'voir_marges') && <th className="right">Coût</th>}<th className="right">En stock</th><th className="right">Disponible</th></tr>
                </thead>
                <tbody>
                  {articles.map(({ a, s }) => (
                    <tr key={a.id} className="clickable" onClick={() => setDetail(a)}>
                      <td><strong>{a.name}</strong><div className="small muted">{a.code}</div></td>
                      <td>{a.category}</td>
                      <td>{state.lots.find((l) => l.id === a.lot_id)?.code}</td>
                      <td className="right"><Money value={a.sale_price} /></td>
                      {can(role, 'voir_marges') && <td className="right"><Money value={articleCost(state, a.id)} /></td>}
                      <td className="right">{s.on_hand}</td>
                      <td className="right"><StockBadge available={s.available} below={s.below_threshold} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'niveaux' && <LevelsTable />}
      {tab === 'mouvements' && <MovementsTable />}

      {editing && <ArticleModal article={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {moving && <MovementModal onClose={() => setMoving(false)} />}
      {detail && (
        <ArticleDetail
          article={detail}
          onClose={() => setDetail(null)}
          onEdit={() => {
            setEditing(detail);
            setDetail(null);
          }}
        />
      )}
    </>
  );
}

function StockBadge({ available, below }: { available: number; below: boolean }) {
  if (available <= 0) return <span className="badge red">Épuisé</span>;
  return <span className={`badge ${below ? 'orange' : 'green'}`}>{available} dispo.</span>;
}

function LevelsTable() {
  const { state } = useShop();
  const levels = stockLevels(state).filter((l) => l.on_hand !== 0 || l.reserved || l.committed);
  return (
    <div className="card table-wrap">
      <table>
        <thead>
          <tr><th>Article et taille</th><th>Emplacement</th><th className="right">En stock</th><th className="right">Réservé</th><th className="right">Commandé</th><th className="right">Disponible</th></tr>
        </thead>
        <tbody>
          {levels.map((l) => (
            <tr key={`${l.variant_id}${l.location_id}`}>
              <td>{variantName(state, l.variant_id)}</td>
              <td>{locationName(state, l.location_id)}</td>
              <td className="right">{l.on_hand}</td>
              <td className="right">{l.reserved}</td>
              <td className="right">{l.committed}</td>
              <td className="right"><strong>{l.available}</strong></td>
            </tr>
          ))}
        </tbody>
      </table>
      {levels.length === 0 && <Empty>Aucun stock.</Empty>}
    </div>
  );
}

function MovementsTable() {
  const { state } = useShop();
  const list = [...state.stock_movements].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 300);
  return (
    <div className="card table-wrap">
      <table>
        <thead>
          <tr><th>Date</th><th>Article</th><th>Mouvement</th><th className="right">Qté</th><th>Emplacement</th><th>Par</th><th>Note</th></tr>
        </thead>
        <tbody>
          {list.map((m) => (
            <tr key={m.id}>
              <td className="small">{formatDateTime(m.created_at)}</td>
              <td>{variantName(state, m.variant_id)}</td>
              <td>{MOVEMENT_KIND_LABELS[m.kind]}</td>
              <td className="right num" style={{ color: m.qty < 0 ? 'var(--red)' : 'var(--green)' }}>{m.qty > 0 ? `+${m.qty}` : m.qty}</td>
              <td>{locationName(state, m.location_id)}</td>
              <td className="small">{userName(state, m.created_by)}</td>
              <td className="small muted">{m.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ArticleDetail({ article, onClose, onEdit }: { article: Article; onClose: () => void; onEdit: () => void }) {
  const { state, user } = useShop();
  const [reserving, setReserving] = useState<Variant | null>(null);
  const variants = state.variants.filter((v) => v.article_id === article.id);
  const levels = stockLevels(state);
  const cost = articleCost(state, article.id);
  const role = user!.role;
  return (
    <Modal
      title={article.name}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={() => openWhatsApp(whatsappShareLink(articleShareText(state, article.id)))}>Partager sur WhatsApp</button>
          {can(role, 'gerer_articles') && <button className="btn primary" onClick={onEdit}>Modifier</button>}
        </>
      }
    >
      {article.photos.length > 0 && (
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', marginBottom: 12 }}>
          {article.photos.map((p) => <img key={p} src={p} alt="" style={{ height: 140, borderRadius: 8 }} />)}
        </div>
      )}
      <dl className="info">
        <dt>Code</dt><dd>{article.code}</dd>
        <dt>Catégorie</dt><dd>{article.category}</dd>
        <dt>Lot</dt><dd>{state.lots.find((l) => l.id === article.lot_id)?.code ?? '—'}</dd>
        <dt>Prix de vente</dt><dd><Money value={article.sale_price} /></dd>
        {can(role, 'voir_marges') && <><dt>Coût de revient</dt><dd><Money value={cost} />{cost != null && article.sale_price > 0 && <span className="muted small"> · marge {Math.round(((article.sale_price - cost) / article.sale_price) * 100)} %</span>}</dd></>}
        <dt>Seuil d'alerte</dt><dd>{article.alert_threshold}</dd>
      </dl>
      {article.description && <p>{article.description}</p>}
      <h3 style={{ marginTop: 16 }}>Tailles et couleurs</h3>
      <table>
        <thead><tr><th>Variante</th><th className="right">Prix</th><th className="right">Disponible</th><th /></tr></thead>
        <tbody>
          {variants.map((v) => {
            const avail = levels.filter((l) => l.variant_id === v.id).reduce((s, l) => s + l.available, 0);
            return (
              <tr key={v.id}>
                <td>{v.label || 'Unique'}<div className="small muted">{v.sku}</div></td>
                <td className="right"><Money value={variantPrice(state, v)} /></td>
                <td className="right">{avail}</td>
                <td className="right">{can(role, 'reserver') && avail > 0 && <button className="btn small" onClick={() => setReserving(v)}>Réserver</button>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {reserving && <ReserveModal variantId={reserving.id} onClose={() => setReserving(null)} />}
    </Modal>
  );
}

interface VariantDraft { id: string; label: string; size: string; color: string; sku: string; price: string }

function ArticleModal({ article, onClose }: { article: Article | null; onClose: () => void }) {
  const { state, run, notify } = useShop();
  const [name, setName] = useState(article?.name ?? '');
  const [code, setCode] = useState(article?.code ?? '');
  const [category, setCategory] = useState(article?.category ?? '');
  const [description, setDescription] = useState(article?.description ?? '');
  const [lotId, setLotId] = useState(article?.lot_id ?? state.lots.at(-1)?.id ?? '');
  const [cost, setCost] = useState(article ? String(articleCost(state, article.id) ?? '') : '');
  const [price, setPrice] = useState(article ? String(article.sale_price) : '');
  const [threshold, setThreshold] = useState(String(article?.alert_threshold ?? 1));
  const [published, setPublished] = useState(article?.published ?? true);
  const [photos, setPhotos] = useState<string[]>(article?.photos ?? []);
  const [uploading, setUploading] = useState(false);
  const [variants, setVariants] = useState<VariantDraft[]>(() => {
    const vs = article ? state.variants.filter((v) => v.article_id === article.id) : [];
    return vs.length
      ? vs.map((v) => ({ id: v.id, label: v.label, size: v.size ?? '', color: v.color ?? '', sku: v.sku, price: v.sale_price == null ? '' : String(v.sale_price) }))
      : [{ id: newId(), label: '', size: '', color: '', sku: '', price: '' }];
  });

  const suggested = cost ? suggestedSalePrice(Number(cost), state.settings) : null;

  const save = async () => {
    const id = article?.id ?? newId();
    const finalCode = code.trim() || `ART-${Date.now().toString().slice(-6)}`;
    const ok = await run(
      {
        type: 'upsert_article',
        article: { id, code: finalCode, name: name.trim(), category: category.trim(), description, lot_id: lotId || null, sale_price: Number(price) || 0, alert_threshold: Number(threshold) || 0, photos, published },
        cost_price: cost === '' ? null : Number(cost),
        variants: variants.map((v, i) => {
          const label = v.label.trim() || [v.size, v.color].filter(Boolean).join(' / ');
          return { id: v.id, article_id: id, label, size: v.size || null, color: v.color || null, sku: v.sku.trim() || `${finalCode}-${v.size || i + 1}`, sale_price: v.price === '' ? null : Number(v.price) };
        }),
      },
      'Article enregistré',
    );
    if (ok) onClose();
  };

  const addPhoto = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      const urls = await Promise.all([...files].map((f) => uploadPhoto(f, 'articles')));
      setPhotos((p) => [...p, ...urls]);
    } catch (e) {
      notify((e as Error).message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const setV = (i: number, patch: Partial<VariantDraft>) => setVariants((vs) => vs.map((v, k) => (k === i ? { ...v, ...patch } : v)));

  return (
    <Modal title={article ? "Modifier l'article" : 'Nouvel article'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" onClick={save} disabled={!name.trim() || uploading}>Enregistrer</button></>}>
      <div className="row">
        <Field label="Nom"><input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        <Field label="Code interne"><input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Généré si vide" /></Field>
      </div>
      <div className="row">
        <Field label="Catégorie">
          <input list="categories" value={category} onChange={(e) => setCategory(e.target.value)} />
          <datalist id="categories">{['Prêt-à-porter', 'Chaussures', 'Sacs', 'Accessoires', ...new Set(state.articles.map((a) => a.category))].map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        <Field label="Lot d'origine">
          <select value={lotId} onChange={(e) => setLotId(e.target.value)}>
            <option value="">Aucun</option>
            {state.lots.map((l) => <option key={l.id} value={l.id}>{l.code} — {l.label}</option>)}
          </select>
        </Field>
      </div>
      <div className="row">
        <Field label="Coût de revient (FCFA)"><input inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Prix de vente (FCFA)">
          <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} />
          {suggested != null && (
            <button type="button" className="btn small" style={{ marginTop: 4 }} onClick={() => setPrice(String(suggested))}>
              Proposer {suggested.toLocaleString('fr-FR')} (coût × {state.settings.price_coefficient})
            </button>
          )}
        </Field>
        <Field label="Seuil d'alerte"><input inputMode="numeric" value={threshold} onChange={(e) => setThreshold(e.target.value.replace(/\D/g, ''))} /></Field>
      </div>
      <Field label="Description"><textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <Field label="Photos">
        <input type="file" accept="image/*" multiple capture="environment" onChange={(e) => void addPhoto(e.target.files)} />
      </Field>
      {photos.length > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          {photos.map((p) => (
            <div key={p} style={{ position: 'relative' }}>
              <img src={p} alt="" style={{ height: 70, borderRadius: 6 }} />
              <button className="btn small" style={{ position: 'absolute', top: 2, right: 2, minHeight: 0, padding: '0 6px' }} onClick={() => setPhotos(photos.filter((x) => x !== p))}>✕</button>
            </div>
          ))}
        </div>
      )}
      <label className="actions" style={{ marginBottom: 12 }}>
        <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} /> Visible dans le catalogue public
      </label>
      <h3>Tailles, pointures, couleurs</h3>
      {variants.map((v, i) => (
        <div key={v.id} className="row" style={{ alignItems: 'end' }}>
          <Field label="Taille"><input value={v.size} onChange={(e) => setV(i, { size: e.target.value })} /></Field>
          <Field label="Couleur"><input value={v.color} onChange={(e) => setV(i, { color: e.target.value })} /></Field>
          <Field label="Prix spécifique"><input inputMode="numeric" placeholder="Prix de l'article" value={v.price} onChange={(e) => setV(i, { price: e.target.value.replace(/\D/g, '') })} /></Field>
          {!state.variants.some((x) => x.id === v.id) && variants.length > 1 ? (
            <button className="btn small danger" style={{ marginBottom: 12 }} onClick={() => setVariants(variants.filter((_, k) => k !== i))}>Retirer</button>
          ) : <span />}
        </div>
      ))}
      <button className="btn small" onClick={() => setVariants([...variants, { id: newId(), label: '', size: '', color: variants.at(-1)?.color ?? '', sku: '', price: '' }])}>+ Variante</button>
    </Modal>
  );
}

const MOVE_KINDS: MovementKind[] = ['entree', 'ajustement', 'perte', 'casse', 'don', 'retour'];

function MovementModal({ onClose }: { onClose: () => void }) {
  const { state, run } = useShop();
  const [variantId, setVariantId] = useState(state.variants[0]?.id ?? '');
  const [locationId, setLocationId] = useState(state.locations[0]?.id ?? '');
  const [toLocation, setToLocation] = useState('');
  const [kind, setKind] = useState<MovementKind | 'transfert'>('entree');
  const [qty, setQty] = useState('1');
  const [note, setNote] = useState('');

  const save = async () => {
    const n = Number(qty);
    let ok: boolean;
    if (kind === 'transfert') {
      ok = await run({ type: 'transfer_stock', id: newId(), variant_id: variantId, from_location_id: locationId, to_location_id: toLocation, qty: n, note }, 'Transfert enregistré');
    } else {
      const signed = ['perte', 'casse', 'don'].includes(kind) ? -Math.abs(n) : ['entree', 'retour'].includes(kind) ? Math.abs(n) : n;
      ok = await run({ type: 'stock_move', id: newId(), variant_id: variantId, location_id: locationId, qty: signed, kind, note }, 'Mouvement enregistré');
    }
    if (ok) onClose();
  };

  return (
    <Modal title="Mouvement de stock" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Annuler</button><button className="btn primary" onClick={save}>Enregistrer</button></>}>
      <Field label="Type de mouvement">
        <select value={kind} onChange={(e) => setKind(e.target.value as MovementKind)}>
          {MOVE_KINDS.map((k) => <option key={k} value={k}>{MOVEMENT_KIND_LABELS[k]}</option>)}
          <option value="transfert">Transfert entre emplacements</option>
        </select>
      </Field>
      <Field label="Article">
        <select value={variantId} onChange={(e) => setVariantId(e.target.value)}>
          {state.variants.map((v) => <option key={v.id} value={v.id}>{variantName(state, v.id)}</option>)}
        </select>
      </Field>
      <div className="row">
        <Field label={kind === 'transfert' ? 'Depuis' : 'Emplacement'}>
          <select value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            {state.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </Field>
        {kind === 'transfert' && (
          <Field label="Vers">
            <select value={toLocation} onChange={(e) => setToLocation(e.target.value)}>
              <option value="">Choisir</option>
              {state.locations.filter((l) => l.id !== locationId).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </Field>
        )}
        <Field label={kind === 'ajustement' ? 'Écart (+ ou −)' : 'Quantité'}>
          <input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d-]/g, ''))} />
        </Field>
      </div>
      <Field label={kind === 'ajustement' ? "Justification de l'écart (obligatoire)" : 'Note'}>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={kind === 'entree' ? 'Ex. réception LOT-2026-04' : ''} />
      </Field>
    </Modal>
  );
}
