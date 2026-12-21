# Périmètre de la version 1

Référence : cahier des charges, section « Découpage en versions ». Version 1 = stock et réservations, catalogue et commandes, paiement échelonné, clientèle, livraisons, encaissements Mobile Money et espèces, notifications, tableau de bord simple.

✓ fait · ◐ fait en partie · → reporté

## Stock (STK)

| Exigence | État | Remarque |
| --- | --- | --- |
| STK-01 Fiche article avec variantes | ✓ | Tailles, couleurs, code, photos, prix d'achat et de vente. |
| STK-02 Traçabilité des mouvements | ✓ | Entrée, sortie, retour, perte, casse, don, ajustement, transfert. Non modifiables. |
| STK-03 Plusieurs emplacements | ✓ | Dépôt, domicile, stock confié à un vendeur ; transferts. |
| STK-04 Réservations avec alerte à 7 jours | ✓ | Conversion en commande, désistement avec motif, historique. |
| STK-05 Inventaire, écarts justifiés, valeur du stock | ◐ | Ajustement justifié et valeur au coût. Pas encore d'écran de comptage complet. |
| STK-06 Articles qui ne tournent pas | ✓ | Délai paramétrable (60 jours). |
| STK-07 Lot d'origine, statuts, grille ou liste, filtres | ✓ | |
| VEN-08 Taux de désistement par vendeur | ✓ | Avancé de la V2 : seuil « à surveiller » à 25 %. |
| APP-04 Articles sous le seuil | ◐ | Signalés (notifications, écran stock). La proposition de commande fournisseur viendra avec les achats (V2). |

## Catalogue et commandes (CMD)

| Exigence | État | Remarque |
| --- | --- | --- |
| CMD-01 Catalogue en ligne avec lien par article | ✓ | `/catalogue` et `/catalogue/<article>`, bouton « Commander sur WhatsApp ». |
| CMD-02 Saisie rapide par un vendeur | ✓ | Sur mobile et web, création de client à la volée. |
| CMD-03 Statuts de commande | ✓ | « Payée » est suivi à part (non payée, partielle, payée), car une commande peut être livrée avant d'être soldée. |
| CMD-04 Mobile Money, espèces, reçu | ✓ | Saisie manuelle avec référence de transaction ; reçu envoyé par WhatsApp. |
| CMD-05 Retours et échanges | ✓ | Remise en stock ou perte ; échange = retour + nouvelle commande. |
| CMD-06 Paiement échelonné | ✓ | Échéancier, retards, relance WhatsApp en un clic, total des créances. |
| CMD-07 Catalogues PDF ou image, 2 ou 3 colonnes | → V2 | Le catalogue web public sert de lien de partage en attendant. |

## Clientèle (CLI)

| Exigence | État | Remarque |
| --- | --- | --- |
| CLI-01 Fiche client | ✓ | |
| CLI-02 Historique complet | ◐ | Commandes, paiements, réservations. Conversations et promotions avec la V3. |
| CLI-03 Segments automatiques | ✓ | Nouveau, fidèle, inactif, gros panier, paiement échelonné en cours. |
| CLI-04 Fidélité | → V3 | |
| CLI-05 Consentement daté | ✓ | Et effacement des données sur demande (loi n° 2013-450). |
| CLI-06 Meilleurs clients, VIP | ✓ | |

## Livraisons (LIV)

| Exigence | État | Remarque |
| --- | --- | --- |
| LIV-01 Livraison depuis une commande | ✓ | Livreur interne ou société. |
| LIV-02 Frais par zone | ✓ | 13 communes d'Abidjan et 6 villes de l'intérieur, modifiables. |
| LIV-03 Tournées par livreur et par jour | ✓ | |
| LIV-04 Confirmation par code ou photo, montant encaissé | ✓ | Code à 4 chiffres envoyé au client. |
| LIV-05 Message WhatsApp à chaque étape | ◐ | Message prêt à envoyer en un clic. Envoi automatique avec l'API WhatsApp Business (V3). |
| LIV-06 Rapprochement des espèces du soir | ✓ | Écart par livreur, remise enregistrée par le gérant. |

## Notifications et pilotage

| Exigence | État | Remarque |
| --- | --- | --- |
| NOT-01 à NOT-03 Centre de notifications par rôle | ✓ | Urgent, à traiter, information ; lu, traité. |
| NOT-04 Notifications sur le téléphone | → V2 | Nécessite les comptes Expo Push et Firebase. |
| PIL-01 Tableau de bord du gérant | ✓ | Ventes, marge, encaissements par moyen, stock valorisé, créances, commandes en attente. |
| PIL-03 Export pour le comptable | ✓ | CSV lisible par Excel (commandes, encaissements, clients, journal). |
| PIL-04 Journal des actions sensibles | ✓ | Prix, remises, annulations, paiements, rôles, paramètres, effacements. |

## Exigences non fonctionnelles

| Exigence | État |
| --- | --- |
| Téléphone d'abord, saisie en moins d'une minute | ✓ Application mobile dédiée au terrain, PWA utilisable sur téléphone. |
| Hors connexion pour vendeurs et livreurs | ✓ File d'attente sur le mobile, envoi au retour du réseau. |
| Droits par rôle | ✓ RLS testée (vendeur sans marges ni coûts). |
| Traçabilité, écritures inverses | ✓ |
| Sauvegarde quotidienne, restauration testée | ✓ Tâche GitHub quotidienne avec restauration de contrôle. |
| Français, FCFA sans décimales, dates jj/mm/aaaa | ✓ |

## Hors V1 (rappel du cahier)

V2 : financement et caisses annexes, sessions d'achat et confrontation des fonds, approvisionnements, vendeurs et commissions, partage des revenus (clé et investisseurs paramétrables), états de gestion.
V3 : boîte de réception Facebook et WhatsApp, messages groupés, promotions avancées, fidélité, analyses de rentabilité.
