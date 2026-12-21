import type { Settings } from './types';

/** Arrondit à l'unité supérieure de `step` FCFA (ex. 12 340 -> 12 400 pour step=100). */
export function roundUp(amount: number, step: number): number {
  if (step <= 1) return Math.round(amount);
  return Math.ceil(amount / step) * step;
}

/** Prix de vente proposé par défaut : coût de revient × coefficient (ACH-01). */
export function suggestedSalePrice(costPrice: number, settings: Pick<Settings, 'price_coefficient' | 'price_rounding'>, coefficient?: number): number {
  return roundUp(costPrice * (coefficient ?? settings.price_coefficient), settings.price_rounding);
}

export function marginRate(salePrice: number, costPrice: number): number {
  if (salePrice <= 0) return 0;
  return (salePrice - costPrice) / salePrice;
}
