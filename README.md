# DEVIA 2.0 — devis artisan (phase 1)

Application statique (HTML, CSS, JavaScript sans dépendance) pour créer des devis, les enregistrer
sur l'appareil et les imprimer en PDF A4.

## Fonctionnalités (phase 1)
- Accueil avec résumé, derniers devis et bouton « Nouveau devis ».
- Devis : client, objet, description (dictée navigateur ou clavier), prestations, conditions.
- Prestations : désignation, détail, quantité, unité, prix HT, remise, TVA par ligne (20 / 10 / 5,5 / 0 % ou non applicable).
- Calculs : total brut, remises, HT, TVA par taux, TTC, acompte (% ou €) et solde.
- Numérotation automatique `DEV-AAAA-0001`.
- Mes devis : recherche, filtre par statut, tri, modification, duplication, suppression, statuts (en préparation, envoyé, accepté, refusé, archivé), mention « Expiré » automatique.
- Mon entreprise : profil, régime de TVA, mentions et coordonnées bancaires facultatives, export JSON de sauvegarde.
- Aperçu A4 : plein écran sur iPhone, colonne à côté du formulaire sur ordinateur. « Imprimer / PDF » passe par la boîte d'impression du navigateur.

## Mise en page
- Mobile (iPhone en priorité) : en-tête opaque, navigation fixe en bas, zones de sécurité `env(safe-area-inset-*)`, saisie en 16 px minimum.
- Ordinateur (à partir de 960 px) : navigation en haut, formulaire et aperçu côte à côte. Ce n'est pas un agrandissement du mobile.

## Données
Tout est stocké dans le navigateur (localStorage). Les données ne sont pas synchronisées.
Utilisez « Mon entreprise › Exporter la sauvegarde » régulièrement. Un ancien prototype (`devia2_quotes_v1`)
est migré à la lecture ; cette clé n'est jamais supprimée.

## Tester
- Tests des calculs : `npm test` (Node 18+, aucune dépendance).
- Vérification manuelle : ouvrir `index.html` ou lancer `python3 -m http.server 8000`.

## Hors périmètre de la phase 1
Comptes et base distante, contrôle d'accès (clé), synchronisation, logo, signature électronique,
IA et commandes vocales avancées, réponse vocale, factures et acomptes encaissés, catalogue de prestations.
Les mentions légales (TVA non applicable, pénalités, indemnité de recouvrement) doivent être
validées avant tout envoi à un client : le prototype n'en impose aucune.
