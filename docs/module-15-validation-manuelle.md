# Module 15A — File et décisions de validation manuelle

## Inclus dans ce patch

- Endpoint `GET /api/validations/pending` (ADMIN uniquement), tri FIFO par `requestedAt`.
- Endpoint `POST /api/validations/:id/decision` (ADMIN uniquement).
- Décisions `APPROVED`, `REJECTED` et `CHANGES_REQUESTED`.
- Motif obligatoire pour un rejet et commentaire obligatoire pour une demande de modification.
- Transition atomique du statut du message et de la demande de validation.
- À l'approbation, création des copies INBOX et mise en file BullMQ.
- Journalisation de la décision dans AuditLog.
- Évaluation du bannissement automatique après un rejet manuel.
- Écran React réservé à ADMIN, rafraîchi périodiquement.

Le schéma Prisma contient déjà `ValidationRequest` et les statuts requis : aucune migration supplémentaire n'est nécessaire pour ce patch.

## Limites explicites — non terminées

Ce patch livre la file de revue et les décisions manuelles, mais ne prétend pas terminer toute la RG18–RG25 :

- l'expiration automatique après 24 heures (RG24) doit être raccordée au SchedulerWorker ;
- les notifications applicatives et leurs e-mails (RG24, RG40) restent à raccorder au système de notifications ;
- l'écran affiche les pièces jointes par nom, mais ne fournit pas encore leur prévisualisation/téléchargement depuis la file ;
- la correction et le renvoi d'un message `CHANGES_REQUESTED` (RG23) restent un module séparé.

Ces points ne sont pas simulés et doivent être traités avant de déclarer le cycle de validation complet.

## API

- `GET /api/validations/pending?page=1&pageSize=20`
- `POST /api/validations/:id/decision` avec l'un des corps :
  - `{ "decision": "APPROVED" }`
  - `{ "decision": "REJECTED", "reason": "..." }`
  - `{ "decision": "CHANGES_REQUESTED", "reason": "..." }`
