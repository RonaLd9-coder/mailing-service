# Modules backend 15 et 16

## Module 15 — Validation
- File ADMIN triée par ancienneté, décision individuelle et audit.
- Approbation : le message passe par la réservation de quota avant l'envoi.
- Rejet et demande de modification : motif/commentaire obligatoire.
- Correction par l'auteur, puis renvoi avec réexécution du filtre automatique.
- Expiration des demandes après 24 h, vérifiée par le scheduler du worker chaque minute.
- Notifications persistées dans Notification pour l'élève et les administrateurs.
- Téléchargement des pièces jointes d'une demande en attente autorisé à ADMIN via la route existante des pièces jointes.

## Module 16 — Quotas
- Plafonds journaliers par rôle, et dérogation individuelle prioritaire.
- Pour plusieurs rôles, le plafond le plus élevé est appliqué.
- Valeurs par défaut : ELEVE 10/20, PROFESSEUR 50/300, ADMINISTRATION 100/400, ADMIN 100/400.
- Comptage des destinataires après développement des étiquettes (les lignes MessageRecipient sont déjà développées).
- Réservation atomique avec verrous PostgreSQL ; un envoi ne part pas sans réservation.
- Attente PENDING_QUOTA et libération FIFO par le scheduler.
- Restitution des compteurs après échec définitif FAILED.
- Plafond global configurable par défaut à 450 destinataires/jour.
- Fuseau de calcul configurable par décalage UTC, défaut +180 minutes.

## Routes ajoutées
- GET /api/validations/pending
- POST /api/validations/:id/decision
- GET /api/validations/:id/correction
- PUT /api/validations/:id/correction
- POST /api/validations/:id/resubmit
- GET /api/quotas/roles
- PUT /api/quotas/roles/:role
- PUT /api/quotas/users/:userId
- DELETE /api/quotas/users/:userId
- GET /api/quotas/users/:userId/usage
- PUT /api/quotas/global

## Limites connues de cette livraison
Les notifications sont persistées dans la base. Le transport email des notifications et le push Socket.IO temps réel ne sont pas inclus dans ce patch : ils nécessitent le module notifications/temps réel prévu dans l'itération 3.
