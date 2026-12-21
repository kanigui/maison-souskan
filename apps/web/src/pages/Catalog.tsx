import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { availableQty, formatFCFA, variantPrice, whatsappLink } from '@maison-souskan/core';
import { supabase, useShop } from '../shop';

interface PublicArticle {
  id: string;
  code: string;
  name: string;
  category: string;
  description: string;
  photos: string[];
  price: number;
  variants: { id: string; label: string; price: number; available: boolean }[];
}

/** Catalogue public (CMD-01) : sans compte, un lien partageable par article. */
export function CatalogPage() {
  const { id } = useParams();
  const { state } = useShop();
  const [items, setItems] = useState<PublicArticle[] | null>(null);
  const [cat, setCat] = useState('');
  const [publicSettings, setPublicSettings] = useState<{ shop_name?: string; shop_whatsapp?: string }>({});

  useEffect(() => {
    if (supabase) {
      supabase.rpc('public_catalog').then(({ data }) => setItems((data as PublicArticle[]) ?? []));
      supabase.rpc('public_settings').then(({ data }) => setPublicSettings((data as typeof publicSettings) ?? {}));
    } else {
      setItems(
        state.articles.filter((a) => a.published).map((a) => ({
          id: a.id, code: a.code, name: a.name, category: a.category, description: a.description, photos: a.photos, price: a.sale_price,
          variants: state.variants.filter((v) => v.article_id === a.id).map((v) => ({ id: v.id, label: v.label, price: variantPrice(state, v), available: availableQty(state, v.id) > 0 })),
        })),
      );
    }
  }, [state]);

  const shopPhone = publicSettings.shop_whatsapp || state.settings.shop_whatsapp;
  const shopName = publicSettings.shop_name || state.settings.shop_name;
  const list = (items ?? []).filter((a) => !cat || a.category === cat);
  const categories = [...new Set((items ?? []).map((a) => a.category).filter(Boolean))];
  const article = id ? items?.find((a) => a.id === id) : null;
  const orderLink = (a: PublicArticle, label?: string) =>
    whatsappLink(shopPhone, `Bonjour ${shopName}, je suis intéressé(e) par « ${a.name}${label ? ` (${label})` : ''} » à ${formatFCFA(a.price)}. ${window.location.origin}/catalogue/${a.id}`);

  return (
    <div>
      <div className="catalog-head">
        <h1>{shopName}</h1>
        <div>Nos articles disponibles — commandez sur WhatsApp</div>
      </div>
      <div className="main" style={{ margin: '0 auto' }}>
        {items === null && <div className="empty">Chargement…</div>}
        {article ? (
          <div className="card">
            <Link to="/catalogue" className="small">← Tous les articles</Link>
            <div className="grid cols-2" style={{ marginTop: 12 }}>
              <div>{article.photos[0] ? <img src={article.photos[0]} alt={article.name} style={{ width: '100%', borderRadius: 10 }} /> : <div className="tile"><div className="photo">👗</div></div>}</div>
              <div>
                <h1>{article.name}</h1>
                <div className="muted">{article.category}</div>
                <p style={{ fontSize: '1.4rem', fontWeight: 650 }}>{formatFCFA(article.price)}</p>
                {article.description && <p>{article.description}</p>}
                <h3>Tailles disponibles</h3>
                <div className="actions" style={{ marginBottom: 16 }}>
                  {article.variants.map((v) => <span key={v.id} className={`badge ${v.available ? 'green' : ''}`} style={{ textDecoration: v.available ? 'none' : 'line-through' }}>{v.label || 'Taille unique'}</span>)}
                </div>
                {shopPhone && <a className="btn primary" href={orderLink(article)} target="_blank" rel="noopener">Commander sur WhatsApp</a>}
              </div>
            </div>
          </div>
        ) : (
          <>
            {categories.length > 1 && (
              <div className="filters">
                <button className={`btn small ${cat === '' ? 'primary' : ''}`} onClick={() => setCat('')}>Tout</button>
                {categories.map((c) => <button key={c} className={`btn small ${cat === c ? 'primary' : ''}`} onClick={() => setCat(c)}>{c}</button>)}
              </div>
            )}
            <div className="tiles">
              {list.map((a) => (
                <Link key={a.id} to={`/catalogue/${a.id}`} className="tile" style={{ color: 'inherit' }}>
                  <div className="photo">{a.photos[0] ? <img src={a.photos[0]} alt={a.name} loading="lazy" /> : '👗'}</div>
                  <div className="body">
                    <strong>{a.name}</strong>
                    <div className="num">{formatFCFA(a.price)}</div>
                    {!a.variants.some((v) => v.available) && <span className="badge">Épuisé</span>}
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
