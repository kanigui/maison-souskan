import { Linking } from 'react-native';
import type { Id, ShopState } from '@maison-souskan/core';

export function variantName(state: ShopState, variantId: Id): string {
  const v = state.variants.find((x) => x.id === variantId);
  const a = v && state.articles.find((x) => x.id === v.article_id);
  if (!a) return 'Article';
  return v?.label ? `${a.name} (${v.label})` : a.name;
}

export function clientName(state: ShopState, id: Id): string {
  return state.clients.find((c) => c.id === id)?.name ?? 'Client';
}

export function userName(state: ShopState, id: Id | null | undefined): string {
  return state.profiles.find((p) => p.id === id)?.full_name ?? '—';
}

export function open(link: string) {
  void Linking.openURL(link);
}
