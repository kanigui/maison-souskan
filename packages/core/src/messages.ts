/**
 * Messages WhatsApp prêts à envoyer (reçu, relance, étapes de livraison, partage d'article).
 * En V1 ils s'ouvrent dans WhatsApp via un lien wa.me : le vendeur n'a plus qu'à appuyer sur Envoyer.
 * L'envoi automatique par l'API WhatsApp Business est prévu en V3 (COM-01, COM-05).
 */
import { formatDate, formatFCFA, PAYMENT_METHOD_LABELS } from './format';
import { installmentStatuses, orderTotals, variantPrice } from './queries';
import type { Day, Delivery, Id, ShopState } from './types';

/** Normalise un numéro ivoirien : "07 07 12 34 56" -> "2250707123456" */
export function normalizePhone(raw: string, countryCode = '225'): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith(countryCode) && digits.length > 10) return digits;
  return countryCode + digits;
}

export function whatsappLink(phone: string, text: string): string {
  const n = normalizePhone(phone);
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

/** Lien de partage WhatsApp sans destinataire : l'utilisateur choisit le contact ou le groupe. */
export function whatsappShareLink(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function receiptText(state: ShopState, orderId: Id): string {
  const o = state.orders.find((x) => x.id === orderId);
  if (!o) return '';
  const c = state.clients.find((x) => x.id === o.client_id);
  const t = orderTotals(state, orderId);
  const lines = state.order_items
    .filter((i) => i.order_id === orderId)
    .map((i) => {
      const v = state.variants.find((x) => x.id === i.variant_id);
      const a = v && state.articles.find((x) => x.id === v.article_id);
      const qty = i.qty - i.returned_qty;
      return `• ${a?.name ?? 'Article'}${v?.label ? ` (${v.label})` : ''} × ${qty} : ${formatFCFA(i.unit_price * qty)}`;
    });
  const payments = state.payments
    .filter((p) => p.order_id === orderId)
    .map((p) => `  ${formatDate(p.paid_at)} ${PAYMENT_METHOD_LABELS[p.method]} : ${formatFCFA(p.amount)}`);
  return [
    `*${state.settings.shop_name}* — Reçu ${o.number}`,
    `Client : ${c?.name ?? ''}`,
    `Date : ${formatDate(o.created_at)}`,
    '',
    ...lines,
    t.discount ? `Remise : -${formatFCFA(t.discount)}` : '',
    t.delivery_fee ? `Livraison : ${formatFCFA(t.delivery_fee)}` : '',
    `*Total : ${formatFCFA(t.total)}*`,
    payments.length ? 'Paiements :' : '',
    ...payments,
    t.balance > 0 ? `*Reste à payer : ${formatFCFA(t.balance)}*` : 'Commande entièrement payée. Merci !',
  ]
    .filter((l) => l !== '')
    .join('\n');
}

export function reminderText(state: ShopState, orderId: Id, today: Day): string {
  const o = state.orders.find((x) => x.id === orderId);
  if (!o) return '';
  const c = state.clients.find((x) => x.id === o.client_id);
  const late = installmentStatuses(state, orderId, today).filter((i) => i.remaining > 0 && i.due_date <= today);
  const due = late.reduce((s, i) => s + i.remaining, 0);
  const next = installmentStatuses(state, orderId, today).find((i) => i.remaining > 0);
  const amount = due || next?.remaining || orderTotals(state, orderId).balance;
  return `Bonjour ${c?.name ?? ''}, c'est ${state.settings.shop_name}. Petit rappel pour votre commande ${o.number} : ${formatFCFA(amount)} ${due ? 'restent à régler' : `sont attendus le ${formatDate(next?.due_date)}`}. Vous pouvez payer par Orange Money, MTN MoMo, Moov Money, Wave ou en espèces. Merci !`;
}

export function deliveryStepText(state: ShopState, delivery: Delivery, step: 'planifiee' | 'en_route' | 'livree'): string {
  const o = state.orders.find((x) => x.id === delivery.order_id);
  const c = o && state.clients.find((x) => x.id === o.client_id);
  const balance = o ? orderTotals(state, o.id).balance : 0;
  const shop = state.settings.shop_name;
  switch (step) {
    case 'planifiee':
      return `Bonjour ${c?.name ?? ''}, votre commande ${o?.number ?? ''} chez ${shop} est expédiée${delivery.scheduled_date ? ` et sera livrée le ${formatDate(delivery.scheduled_date)}` : ''}. Code de remise à donner au livreur : ${delivery.confirm_code}.${balance > 0 ? ` Montant à régler : ${formatFCFA(balance)}.` : ''}`;
    case 'en_route':
      return `Bonjour ${c?.name ?? ''}, le livreur de ${shop} est en route avec votre commande ${o?.number ?? ''}. Code de remise : ${delivery.confirm_code}.`;
    case 'livree':
      return `Merci ${c?.name ?? ''} ! Votre commande ${o?.number ?? ''} a bien été livrée. À bientôt chez ${shop}.`;
  }
}

export function articleShareText(state: ShopState, articleId: Id): string {
  const a = state.articles.find((x) => x.id === articleId);
  if (!a) return '';
  const v = state.variants.find((x) => x.article_id === a.id);
  const price = v ? variantPrice(state, v) : a.sale_price;
  const url = state.settings.public_url ? `${state.settings.public_url.replace(/\/$/, '')}/catalogue/${a.id}` : '';
  return `${a.name} — ${formatFCFA(price)}${url ? `\n${url}` : ''}\nÉcrivez-nous pour commander.`;
}

/** Code de remise à 4 chiffres donné au client (LIV-04) */
export function newConfirmCode(random: () => number = Math.random): string {
  return String(Math.floor(random() * 10000)).padStart(4, '0');
}
