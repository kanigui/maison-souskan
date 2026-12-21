import { CHANNEL_LABELS, ORDER_STATUS_LABELS, PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS, formatDate, orderTotals, paymentStatus, type ShopState } from '@maison-souskan/core';

/** Export CSV lisible par Excel (séparateur « ; », BOM UTF-8 pour les accents) — PIL-03 */
export function downloadCsv(filename: string, rows: Record<string, string | number>[]) {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]!);
  const esc = (v: string | number) => {
    const s = String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.join(';'), ...rows.map((r) => headers.map((h) => esc(r[h] ?? '')).join(';'))].join('\r\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function exportOrders(state: ShopState) {
  downloadCsv(
    'commandes.csv',
    state.orders.map((o) => {
      const t = orderTotals(state, o.id);
      return {
        numero: o.number,
        date: formatDate(o.created_at),
        client: state.clients.find((c) => c.id === o.client_id)?.name ?? '',
        vendeur: state.profiles.find((p) => p.id === o.seller_id)?.full_name ?? '',
        canal: CHANNEL_LABELS[o.channel],
        statut: ORDER_STATUS_LABELS[o.status],
        paiement: PAYMENT_STATUS_LABELS[paymentStatus(state, o.id)],
        articles: t.items,
        remise: t.discount,
        livraison: t.delivery_fee,
        total: t.total,
        paye: t.paid,
        reste: t.balance,
        cout: t.cost ?? '',
        marge: t.margin ?? '',
        livree_le: formatDate(o.delivered_at),
      };
    }),
  );
}

export function exportPayments(state: ShopState) {
  downloadCsv(
    'encaissements.csv',
    state.payments.map((p) => ({
      date: formatDate(p.paid_at),
      commande: state.orders.find((o) => o.id === p.order_id)?.number ?? '',
      montant: p.amount,
      moyen: PAYMENT_METHOD_LABELS[p.method],
      reference: p.reference,
      recu_par: state.profiles.find((u) => u.id === p.received_by)?.full_name ?? '',
      annulation: p.reverses_id ? 'oui' : '',
    })),
  );
}

export function exportClients(state: ShopState) {
  downloadCsv(
    'clients.csv',
    state.clients.map((c) => ({
      nom: c.name,
      whatsapp: c.whatsapp,
      facebook: c.facebook,
      commune: c.commune,
      adresse: c.address,
      consentement_promotions: c.marketing_consent ? 'oui' : 'non',
      client_depuis: formatDate(c.created_at),
    })),
  );
}
