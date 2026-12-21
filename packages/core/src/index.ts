export * from './types';
export * from './format';
export * from './roles';
export * from './pricing';
export * from './queries';
export * from './commands';
export * from './messages';
export * from './store';
export * from './seed';

/** Identifiant unique généré côté client (rend chaque commande rejouable sans doublon). */
export function newId(): string {
  return globalThis.crypto.randomUUID();
}
