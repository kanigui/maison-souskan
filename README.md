# Maison Souskan

Application de gestion de la boutique en ligne Maison Souskan (Côte d'Ivoire, FCFA) : stock, réservations, commandes, paiements échelonnés, clients, livraisons, encaissements Mobile Money et espèces, notifications et tableau de bord.

Ce dépôt contient la **version 1** décrite dans le cahier des charges (« Version 1 : cœur de l'activité »).

| Partie | Pour qui | Dossier |
| --- | --- | --- |
| Application web installable (PWA) | Gérant, associés, gestionnaire de stock (bureau) | `apps/web` |
| Application mobile Expo (Android, iOS) | Vendeurs, livreurs, gestionnaire de stock (terrain), avec mode hors connexion | `apps/mobile` |
| Règles métier communes | Partagées par les deux applications | `packages/core` |
| Base de données Supabase (Postgres) | Tables, droits par rôle, fonctions d'écriture, sauvegardes | `supabase` |

## Essayer tout de suite (mode démonstration)

Sans aucun compte ni serveur, avec des données fictives :

```bash
npm install
npm run dev:web          # http://localhost:5173
cd apps/mobile && npx expo start   # puis scanner le QR code avec Expo Go
```

Un bandeau permet de voir l'application en tant que gérant, associé, gestionnaire de stock, vendeur ou livreur.

## Vérifier

```bash
npm test            # règles métier (vitest) + base de données réelle (PGlite)
npm run typecheck   # types du cœur et de l'application web
npm run build:web   # build de production de la PWA
```

## Mettre en production

Voir [docs/MISE-EN-PRODUCTION.md](docs/MISE-EN-PRODUCTION.md) : Supabase, Vercel, Expo EAS, secrets GitHub, sauvegardes, premier compte gérant.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) : organisation du code, flux des données, sécurité.
- [docs/PERIMETRE-V1.md](docs/PERIMETRE-V1.md) : exigences du cahier des charges couvertes par la V1, et ce qui reste pour la V2 et la V3.
