# Architecture

## Vue d'ensemble

```
apps/web (PWA, Vite + React)      apps/mobile (Expo / React Native)
            \                                 /
             \--- packages/core (TypeScript) --/
                  règles métier, calculs, accès aux données
                               |
                  Supabase : Postgres + Auth + Storage
                  supabase/migrations (tables, RLS, fonctions cmd_*)
```

## Principes

1. **Une seule source de règles.** Les règles (disponibilité du stock, transitions de commande, échéanciers, encaissements, retours, livraisons) sont écrites en TypeScript dans `packages/core/src/commands.ts` et réécrites à l'identique en SQL dans `supabase/migrations/20261221000003_commands.sql`. Les deux sont testées avec les mêmes scénarios.
2. **Lecture libre selon le rôle, écriture contrôlée.** Les applications lisent les tables directement ; la sécurité ligne par ligne (RLS) filtre ce que chaque rôle voit. Aucune application n'écrit directement dans une table : toute écriture passe par une fonction `cmd_<type>(p jsonb)` qui vérifie les droits et les règles.
3. **Rien ne s'efface.** Mouvements de stock, paiements, commandes et journal ne peuvent être ni modifiés ni supprimés (déclencheurs `forbid_change`). Une correction crée une écriture inverse (paiement négatif, mouvement de retour).
4. **Identifiants générés par le client.** Chaque action porte un UUID créé sur l'appareil ; la rejouer ne crée pas de doublon. C'est ce qui permet le mode hors connexion du mobile.

## Accès aux données (`packages/core/src/store.ts`)

| Classe | Usage |
| --- | --- |
| `MemoryStore` | Mode démonstration et tests : tout en local (navigateur ou téléphone). |
| `SupabaseStore` | Production : charge les tables visibles, envoie les commandes aux fonctions SQL. |
| `OfflineStore` | Mobile : applique l'action tout de suite sur la copie locale, la met en file, l'envoie au retour du réseau. Une action refusée par le serveur (ex. dernier article vendu entre-temps) est signalée à l'utilisateur. |

Les vendeurs et livreurs ne voient pas les mouvements des autres : la disponibilité leur est fournie par la fonction `stock_levels()`, calculée côté serveur.

## Droits par rôle

| Rôle | Voit | Peut faire |
| --- | --- | --- |
| Gérant | Tout | Tout, y compris utilisateurs, paramètres, annulation de paiement, effacement des données d'un client |
| Associé | Tout (lecture seule) | Rien (choix V1 à confirmer : question ouverte du cahier) |
| Gestionnaire de stock | Articles, coûts, stock, commandes, livraisons | Articles, mouvements de stock, préparation, organisation des livraisons |
| Vendeur | Catalogue sans coûts, disponibilités, ses clients, ses réservations et commandes | Réserver, commander, encaisser sur ses commandes, gérer ses clients |
| Livreur | Ses livraisons, les commandes et clients concernés | Démarrer, confirmer (code ou photo) avec encaissement, signaler un échec |

Le même tableau est codé dans `packages/core/src/roles.ts` (affichage) et dans la fonction SQL `can()` (contrôle).

## Fichiers clés

- `packages/core/src/types.ts` : modèle de données.
- `packages/core/src/queries.ts` : calculs (stock, totaux, échéances, segments clients, tableau de bord, notifications, rapprochement des espèces).
- `packages/core/src/messages.ts` : reçus, relances et messages de livraison WhatsApp (liens `wa.me`).
- `supabase/migrations/` : schéma, sécurité, fonctions, données de référence (zones d'Abidjan et de l'intérieur).
- `supabase/functions/invite-user` : invitation d'un collaborateur par le gérant (seul endroit qui utilise la clé `service_role`).
- `supabase/tests/run.mjs` : tests de la base sur un vrai Postgres (PGlite).
