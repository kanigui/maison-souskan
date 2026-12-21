# Mise en production

Tout le code et la configuration sont prêts. Les étapes ci-dessous demandent vos comptes (elles ne peuvent pas être faites à votre place) et prennent environ une heure la première fois.

## Comptes nécessaires

| Service | Rôle | Coût de départ |
| --- | --- | --- |
| [Supabase](https://supabase.com) | Base de données, connexion des utilisateurs, photos | Gratuit (offre Pro à 25 $/mois recommandée pour les sauvegardes Supabase et l'absence de mise en veille) |
| [Vercel](https://vercel.com) | Hébergement de l'application web | Gratuit |
| [Expo](https://expo.dev) | Construction de l'application mobile (EAS) | Gratuit (quota de builds mensuel) |
| Google Play Console | Publication Android | 25 $ une fois |
| Apple Developer (facultatif) | Publication iPhone | 99 $/an |

## 1. Base de données (Supabase)

1. Créer un projet, région la plus proche (ex. `eu-west` / Paris ou Francfort). Noter le mot de passe de la base.
2. **Project Settings > API** : relever l'URL du projet et la clé `anon` (publique). Ne jamais diffuser la clé `service_role`.
3. **Authentication > Providers > Email** : désactiver « Allow new users to sign up » (les comptes sont créés par invitation). **Authentication > URL Configuration** : mettre l'adresse Vercel (étape 2) dans « Site URL ».
4. Dans GitHub, **Settings > Secrets and variables > Actions**, créer un environnement `production` avec :
   - `SUPABASE_ACCESS_TOKEN` (supabase.com > Account > Access Tokens)
   - `SUPABASE_PROJECT_REF` (l'identifiant dans l'URL du projet)
   - `SUPABASE_DB_PASSWORD`
   - `SUPABASE_DB_URL` (Project Settings > Database > Connection string, mode « Session pooler », mot de passe inclus)
5. Lancer **Actions > Déployer la base de données > Run workflow**. Les migrations et la fonction d'invitation sont installées. Ensuite, chaque modification fusionnée dans `main` est déployée automatiquement.

Sans GitHub Actions : `npx supabase link --project-ref <ref>` puis `npx supabase db push` et `npx supabase functions deploy invite-user`.

## 2. Premier compte gérant

Dans Supabase, **Authentication > Users > Add user** : votre e-mail et un mot de passe d'au moins 10 caractères, « Auto confirm » coché. **Le premier compte créé devient automatiquement gérant.** Les suivants sont invités depuis l'application (Paramètres > Utilisateurs et rôles).

## 3. Application web (Vercel)

1. **Add New > Project**, importer le dépôt `maison-souskan`, **Root Directory : `apps/web`** (le reste est lu dans `apps/web/vercel.json`).
2. Variables d'environnement : `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`.
3. Déployer. Mettre l'adresse obtenue dans Supabase (étape 1.3) et dans l'application : Paramètres > Général > Adresse publique (pour les liens du catalogue). Renseigner aussi le numéro WhatsApp de la boutique.
4. Facultatif : un nom de domaine (ex. `gestion.maisonsouskan.ci`) dans Vercel > Domains.

Sur téléphone ou ordinateur, ouvrir l'adresse puis « Installer l'application » / « Ajouter à l'écran d'accueil ».

## 4. Application mobile (Expo EAS)

```bash
cd apps/mobile
npx eas-cli@latest login
npx eas-cli@latest init                       # relie le projet à votre compte Expo
npx eas-cli@latest env:create --name EXPO_PUBLIC_SUPABASE_URL --value <url> --environment preview --environment production
npx eas-cli@latest env:create --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <clé anon> --environment preview --environment production
npx eas-cli@latest build --profile preview --platform android    # fichier APK à installer sur les téléphones de l'équipe
npx eas-cli@latest build --profile production --platform android # fichier AAB pour le Play Store
npx eas-cli@latest submit --platform android                     # envoi au Play Store (piste de test interne)
```

Pour démarrer vite, le profil `preview` produit un APK à partager directement aux vendeurs et livreurs, sans passer par le Play Store.

## 5. Sauvegardes et restauration

- **Automatique** : la tâche « Sauvegarde quotidienne » (GitHub Actions) exporte les données chaque nuit et les **recharge dans une base vide pour vérifier qu'elles se restaurent**. Les fichiers sont conservés 30 jours (Actions > exécution > Artifacts).
- **Supabase Pro** ajoute ses propres sauvegardes quotidiennes (7 jours) restaurables depuis le tableau de bord.
- **Restaurer** une sauvegarde GitHub dans un projet neuf : appliquer les migrations (étape 1), vider les tables de référence, puis
  ```bash
  psql "$SUPABASE_DB_URL" -c "set session_replication_role = replica; truncate settings, locations, delivery_zones cascade;"
  pg_restore --data-only --disable-triggers --no-owner -d "$SUPABASE_DB_URL" maison-souskan-AAAA-MM-JJ.dump
  ```
  Les comptes utilisateurs (schéma `auth`) sont gérés par Supabase : en cas de restauration dans un autre projet, réinviter l'équipe.

## 6. Sécurité : liste de contrôle

- [ ] La clé `service_role` n'apparaît que dans Supabase (fonction d'invitation) et nulle part ailleurs.
- [ ] Inscription libre désactivée dans Supabase.
- [ ] Chaque collaborateur a son propre compte, avec le rôle le plus restreint possible.
- [ ] Un compte qui quitte l'équipe est désactivé (Paramètres > Utilisateurs).
- [ ] Les règles de branche GitHub exigent que l'intégration continue passe avant de fusionner dans `main`.
- [ ] Les en-têtes de sécurité (CSP, HSTS…) sont fournis par `apps/web/vercel.json`.
- [ ] Demandes d'effacement d'un client : fiche client > « Effacer ses données » (gérant).

## 7. Mise en route de l'équipe

1. Paramètres > Général : nom, numéro WhatsApp, adresse publique, coefficient de prix.
2. Paramètres > Zones de livraison : ajuster les frais.
3. Paramètres > Lots : créer le lot en cours ; Stock : créer les articles puis enregistrer les entrées.
4. Paramètres > Utilisateurs : inviter vendeurs, livreurs, gestionnaire de stock, associés.
5. Installer l'APK sur les téléphones des vendeurs et livreurs.
