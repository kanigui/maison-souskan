import { useEffect, type ReactNode } from 'react';
import {
  DELIVERY_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  formatFCFA,
  type DeliveryStatus,
  type Id,
  type OrderStatus,
  type PaymentStatus,
  type ShopState,
} from '@maison-souskan/core';

export function Money({ value }: { value: number | null | undefined }) {
  return <span className="num">{value == null ? '—' : formatFCFA(value)}</span>;
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={title}>
        <div className="modal-head">
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button className="btn small" onClick={onClose} aria-label="Fermer">✕</button>
        </div>
        {children}
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="kpi">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

const ORDER_COLORS: Record<OrderStatus, string> = {
  brouillon: '',
  confirmee: 'blue',
  preparee: 'accent',
  en_livraison: 'orange',
  livree: 'green',
  retournee: 'red',
  annulee: 'red',
};

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`badge ${ORDER_COLORS[status]}`}>{ORDER_STATUS_LABELS[status]}</span>;
}

export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const c = status === 'paye' ? 'green' : status === 'partiel' ? 'orange' : 'red';
  return <span className={`badge ${c}`}>{PAYMENT_STATUS_LABELS[status]}</span>;
}

const DELIVERY_COLORS: Record<DeliveryStatus, string> = {
  a_planifier: '',
  planifiee: 'blue',
  en_route: 'orange',
  livree: 'green',
  echec: 'red',
  annulee: 'red',
};

export function DeliveryBadge({ status }: { status: DeliveryStatus }) {
  return <span className={`badge ${DELIVERY_COLORS[status]}`}>{DELIVERY_STATUS_LABELS[status]}</span>;
}

/* Libellés lisibles ------------------------------------------------------ */

export function variantName(state: ShopState, variantId: Id): string {
  const v = state.variants.find((x) => x.id === variantId);
  const a = v && state.articles.find((x) => x.id === v.article_id);
  if (!a) return 'Article inconnu';
  return v?.label ? `${a.name} (${v.label})` : a.name;
}

export function clientName(state: ShopState, clientId: Id): string {
  return state.clients.find((c) => c.id === clientId)?.name ?? 'Client';
}

export function userName(state: ShopState, userId: Id | null | undefined): string {
  if (!userId) return '—';
  return state.profiles.find((p) => p.id === userId)?.full_name ?? 'Utilisateur';
}

export function locationName(state: ShopState, id: Id): string {
  return state.locations.find((l) => l.id === id)?.name ?? '';
}

export function openWhatsApp(link: string) {
  window.open(link, '_blank', 'noopener');
}
