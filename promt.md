# BRIEF DE PROJET : Service d'e-mailing universitaire

> Ce fichier décrit entièrement le projet (besoins, règles, modèle de données, architecture, API, plan de développement).
> Il est destiné à une nouvelle conversation avec Claude pour **installer et coder le projet depuis le début**.
> Langue de travail : français (interface, commentaires, messages d'erreur utilisateur). Identifiants de code en anglais.

## 0. Instructions pour Claude (à lire en premier)

1. Tu dois construire ce projet **itération par itération** (section 13). Ne code pas tout d'un coup : termine l'itération 1, fais-la fonctionner et tester, puis passe à la suivante.
2. Commence par initialiser le dépôt, le `docker-compose.yml`, le backend, le schéma Prisma et le seed, puis vérifie que `docker compose up` démarre.
3. Respecte strictement les **règles de gestion** (section 4) : ce sont elles qui définissent le comportement attendu. Écris des tests pour les règles critiques (quota, bannissement, validation, résolution des destinataires).
4. N'utilise **que des outils gratuits**. Frontend : **pas de TailwindCSS** (utiliser Mantine).
5. Si une information manque ou semble contradictoire, regarde la section 15 (hypothèses) avant de poser une question. Pose les questions restantes avant de coder la partie concernée.
6. À la fin de chaque itération, donne un résumé court : ce qui marche, comment le lancer, ce qui reste.

## 1. Contexte et objectif

Projet étudiant : un **service d'e-mailing interne pour une université**. Il fonctionne comme une **seconde boîte mail** qui ne contient que les messages envoyés et reçus **via le service**.

- Chaque utilisateur se connecte avec son **email personnel** (ex. Gmail) comme identifiant, et un mot de passe du service.
- Quand un message est envoyé dans le service, le destinataire le voit **dans l'application** et en reçoit aussi une **copie dans sa boîte Gmail personnelle**.
- Si le destinataire répond **depuis le service**, la réponse est enregistrée dans le même fil et envoyée aussi à la boîte Gmail de l'autre personne. Si il répond **depuis Gmail**, la réponse n'est **pas** enregistrée dans le service (choix assumé).
- Un système de **validation des messages des élèves** (filtre automatique puis validation manuelle par l'admin), des **quotas réglables** et un **bannissement** empêchent les abus.

Mode de conception : UML, méthode 2TUP. Déploiement : **local avec Docker** pour l'instant.

## 2. Contraintes techniques

| Couche | Technologie |
| --- | --- |
| Backend | Node.js (LTS) + Express |
| Base de données | PostgreSQL + **Prisma** (ORM, migrations) |
| Frontend | React + Vite, UI **Mantine** (éditeur de texte riche Tiptap via `@mantine/tiptap`), TanStack Query, React Router. **Pas de Tailwind.** |
| Conteneurs | Docker + docker-compose |
| Envoi d'emails | Nodemailer, SMTP **Gmail** (mot de passe d'application) ; en dev : Mailpit |
| File d'attente et tâches planifiées | BullMQ + Redis (conteneur) |
| Temps réel | Socket.IO |
| Authentification | JWT (jeton d'accès 15 min + jeton de rafraîchissement 7 jours en cookie httpOnly), bcrypt |
| Validation / sécurité | Zod, helmet, express-rate-limit, sanitize-html, multer |
| Import CSV | csv-parse |
| Tests | Jest + Supertest (API) ; Vitest + Testing Library (React) |
| CI | GitHub Actions |
| Documentation API | OpenAPI + Swagger UI |

Choix retenus : code en **TypeScript** (backend et frontend), ESLint + Prettier, interface **en français uniquement**, responsive.

Limite Gmail : un compte Gmail gratuit permet environ **500 destinataires par jour** (à vérifier). Un plafond global réglable (`globalEmailCap`, défaut 450) protège le compte.

## 3. Acteurs et rôles

| Rôle (code) | Description | Messages soumis à validation |
| --- | --- | --- |
| `ADMIN` | Admin du service : gère comptes, rôles, étiquettes, quotas, bans, validation, paramètres ; peut **lire tous les messages** (chaque lecture est journalisée) | Non |
| `ADMINISTRATION` | Administration de l'école : écrit à tous, groupes via étiquettes, annonces officielles, crée/importe des comptes ELEVE et PROFESSEUR, voit les statistiques | Non |
| `PROFESSEUR` | Écrit à tous, groupes via étiquettes | Non |
| `ELEVE` | Écrit aux élèves, professeurs et à l'administration ; **jamais à un groupe** ; max 5 destinataires individuels par message | **Oui** |

- Un utilisateur peut **cumuler plusieurs rôles**. La validation n'est exigée que si **tous** ses rôles l'exigent. Le quota applicable est le **plus élevé** de ses rôles, sauf dérogation individuelle.
- Chaque rôle a des **étiquettes** (sous-catégories) créées par l'admin :
  - Élève : *Première année*, *Filière ASR*, *Groupe 2*…
  - Professeur : *Titulaire*, *Docteur*…
  - Administration : *Service notes*, *Service inscription*…
- Les étiquettes servent aussi de **groupes de diffusion** : un professeur, l'administration ou l'admin peut écrire à une étiquette (elle est développée en destinataires individuels à l'envoi).
- Acteurs système : planificateur (tâches périodiques), Gmail SMTP (externe).

## 4. Règles de gestion

### Comptes et accès
- **RG01** Un compte = une adresse email personnelle valide et unique.
- **RG02** Seuls l'admin et l'administration créent des comptes (saisie, import CSV, invitation). L'administration ne crée que ELEVE et PROFESSEUR. Pas d'auto-inscription.
- **RG03** Compte créé = `INVITED`. Un lien d'invitation par email (valable 7 jours) permet de choisir un mot de passe, ce qui vérifie l'email et active le compte.
- **RG04** Connexion email + mot de passe. JWT d'accès 15 min ; refresh token 7 jours en cookie httpOnly (SameSite=Strict).
- **RG05** Pas de réinitialisation en libre-service, pas de 2FA, pas de « déconnexion de tous les appareils ». Mot de passe oublié → l'admin/l'administration renvoie une invitation.
- **RG06** Un compte `DISABLED` ne peut plus se connecter.
- **RG07** Multi-rôles : voir section 3.
- **RG08** Les étiquettes sont créées par l'admin et rattachées à un rôle. Un utilisateur ne porte que des étiquettes des rôles qu'il possède.

### Envoi et destinataires
- **RG09** Tous les destinataires sont des utilisateurs actifs du service. **Aucune adresse externe.**
- **RG10** Matrice d'envoi : ELEVE → ELEVE, PROFESSEUR, ADMINISTRATION. PROFESSEUR, ADMINISTRATION, ADMIN → tous les rôles.
- **RG11** Envoi à une étiquette (groupe) réservé à PROFESSEUR, ADMINISTRATION, ADMIN. Développé en destinataires individuels à l'envoi (les ajouts ultérieurs ne reçoivent rien).
- **RG12** Un élève ne peut pas écrire à une étiquette et a au plus 5 destinataires individuels par message (paramètre `studentMaxRecipients`).
- **RG13** Un message : objet (≤ 200 caractères), corps en texte riche dont le **HTML est assaini côté serveur**.
- **RG14** Pièces jointes : 10 Mo/fichier, 20 Mo/message ; types PDF, PNG, JPEG, Office, ZIP, texte (vérifier taille, MIME, extension).
- **RG15** Un message envoyé est copié par email vers la boîte personnelle de chaque destinataire via **un seul compte Gmail technique**. Expéditeur affiché : « Prénom Nom (via le service) » ; en-tête `Reply-To` = email personnel de l'expéditeur réel.
- **RG16** Une réponse dans le service rejoint le même fil et part aussi par email. Une réponse faite dans Gmail n'est pas enregistrée.
- **RG17** Les destinataires en copie cachée (BCC) ne sont visibles que de l'expéditeur, d'eux-mêmes et de l'admin.

### Validation des messages d'élèves
- **RG18** Tout message d'un expéditeur soumis à validation passe d'abord par le **filtre automatique**.
- **RG19** Le filtre refuse : mots/motifs interdits (table `FilterRule`), plus de 3 liens (`filterMaxLinks`), texte en majuscules excessif, message identique renvoyé plusieurs fois en 1 h. Échec → `REJECTED` avec motifs. Réussite → `PENDING_VALIDATION`.
- **RG20** Seul l'**admin du service** valide manuellement : approuver, rejeter (motif obligatoire), demander une modification (commentaire obligatoire).
- **RG21** Validation **message par message** (pas de traitement en lot).
- **RG22** Message approuvé → envoi **immédiat**, sous réserve du quota.
- **RG23** Après « modification demandée », l'élève corrige et renvoie : filtre et validation sont rejoués.
- **RG24** Demande sans décision après **24 h** → `EXPIRED` ; l'élève est notifié et peut renvoyer. L'admin est notifié de chaque nouvelle demande (temps réel + email).
- **RG25** Un message rejeté ou expiré n'est jamais envoyé et **ne compte pas** dans le quota.

### Quotas
- **RG26** Deux plafonds **par jour** : nombre de **messages** et nombre de **destinataires**. Fixés par rôle, avec **dérogation individuelle**. Réglables par l'admin.
- **RG27** Un envoi à une étiquette compte pour le nombre d'utilisateurs développés.
- **RG28** Seuls les messages qui partent en envoi (`SENDING` puis `SENT`) consomment du quota ; il est **restitué** si l'envoi échoue définitivement (`FAILED`). Compteurs remis à zéro à minuit (fuseau configurable, UTC+3 par défaut).
- **RG29** Quota atteint → le message passe `PENDING_QUOTA` (**mise en attente**), l'expéditeur est notifié, et le message est libéré automatiquement dans l'ordre d'arrivée dès que le quota le permet.
- **RG30** Un message dont les destinataires dépassent à eux seuls le plafond journalier est **refusé à la rédaction** (422), pas mis en attente.

### Bannissement
- **RG31** Seul l'admin bannit manuellement. Ban **temporaire** : date de fin obligatoire, **motif optionnel**.
- **RG32** Un banni **ne peut ni envoyer ni répondre** ; il peut **toujours lire**, ranger et supprimer.
- **RG33** **Ban automatique** : 3 messages rejetés en 24 h → ban de 24 h (3 valeurs réglables : `autoBanThreshold`, `autoBanWindowHours`, `autoBanDurationHours`).
- **RG34** Le ban prend fin à sa date ou par levée anticipée de l'admin. Pendant le ban, les messages déjà en attente ne partent pas.

### Boîte, confidentialité, traçabilité
- **RG35** Supprimer = corbeille. Supprimer de la corbeille = **suppression définitive de la copie de cet utilisateur seulement**. Le message est purgé quand plus aucune copie n'existe.
- **RG36** L'admin peut lire tous les messages ; chaque lecture d'un message qui n'est pas le sien est inscrite au journal d'audit.
- **RG37** Accusé de lecture = première ouverture dans le service (`readAt`), visible de l'expéditeur. L'ouverture dans Gmail n'est pas suivie.
- **RG38** Brouillons enregistrés automatiquement, visibles de leur seul auteur.
- **RG39** Recherche plein texte (objet, corps, expéditeur) dans les seuls messages de l'utilisateur (PostgreSQL `tsvector` + index GIN).
- **RG40** Chaque événement important crée une **notification dans l'application (temps réel)** et un **email de notification**, sauf la réception d'un message (la copie email est le message lui-même).
- **RG41** Journal d'audit : création de compte, import, changement de rôle/étiquette, quota, ban, décision de validation, lecture de message tiers par l'admin.

## 5. Fonctionnalités de messagerie attendues

Fils de conversation, CC/BCC, pièces jointes, brouillons, corbeille, messages étoilés, dossiers personnels, recherche, signature, accusés de lecture, répondre / répondre à tous, annonces officielles (administration).

## 6. Cas d'utilisation (25) et priorités

| CU | Nom | Acteur(s) | Priorité | Itération |
| --- | --- | --- | --- | --- |
| UC01 | S'authentifier | tous | Must | 1 |
| UC02 | Activer son compte (invitation) | tous | Must | 1 |
| UC03 | Gérer les comptes (créer, importer CSV, inviter, désactiver) | Admin, Administration | Must | 1 |
| UC04 | Gérer rôles et étiquettes | Admin | Must | 1 |
| UC05 | Composer et envoyer un message | tous | Must | 2 |
| UC25 | Acheminer les copies par email (Gmail) | Système | Must | 2 |
| UC06 | Répondre à un message | tous | Must | 2 |
| UC07 | Consulter ses messages (boîte, fils, recherche, accusés) | tous | Must | 2 |
| UC08 | Organiser ses messages (étoile, dossiers, corbeille, suppression) | tous | Should | 2 |
| UC09 | Gérer ses brouillons | tous | Should | 2 |
| UC12 | Filtrer automatiquement un message | Système | Must | 3 |
| UC13 | Valider un message d'élève | Admin | Must | 3 |
| UC14 | Corriger et renvoyer un message | Élève | Must | 3 |
| UC15 | Gérer les quotas | Admin | Must | 3 |
| UC16 | Gérer les bannissements | Admin | Must | 3 |
| UC17 | Bannir automatiquement | Système | Should | 3 |
| UC22 | Consulter ses notifications (temps réel) | tous | Should | 3 |
| UC23 | Exécuter les tâches planifiées | Système | Must | 3 |
| UC10 | Envoyer à un groupe (étiquettes) | Prof, Administration, Admin | Should | 4 |
| UC11 | Publier une annonce officielle | Administration | Should | 4 |
| UC18 | Lire les messages de tous | Admin | Should | 4 |
| UC19 | Consulter le journal d'audit | Admin | Should | 4 |
| UC21 | Régler filtre et paramètres | Admin | Should | 4 |
| UC20 | Consulter les statistiques | Admin, Administration | Could | 4 |
| UC24 | Gérer son profil et sa signature | tous | Could | 4 |

Hors version 1 (Won't) : adresses externes, réception de mails externes, réinitialisation de mot de passe en libre-service, 2FA, déploiement hors local.

## 7. Cycle de vie d'un message (états)

`MessageStatus` : `DRAFT`, `PENDING_VALIDATION`, `CHANGES_REQUESTED`, `REJECTED`, `EXPIRED`, `PENDING_QUOTA`, `SENDING`, `SENT`, `FAILED`.

Transitions :
- `[*] → DRAFT` (création)
- `DRAFT → REJECTED` (envoi d'un élève, filtre échoué) ; `DRAFT → PENDING_VALIDATION` (élève, filtre réussi) ; `DRAFT → PENDING_QUOTA` (quota atteint) ; `DRAFT → SENDING` (autorisé)
- `PENDING_VALIDATION → SENDING` (approuvé, quota OK) ; `→ PENDING_QUOTA` (approuvé, quota atteint) ; `→ REJECTED` (rejeté) ; `→ CHANGES_REQUESTED` (modification demandée) ; `→ EXPIRED` (24 h)
- `CHANGES_REQUESTED → DRAFT` (l'élève corrige) ; `EXPIRED → DRAFT` (l'élève renvoie)
- `PENDING_QUOTA → SENDING` (quota libéré)
- `SENDING → SENT` (copies acheminées) ; `SENDING → FAILED` (échec après tentatives) ; `FAILED → SENDING` (relance)

## 8. Architecture

**n-tiers (3 tiers logiques)**, backend en couches de type MVC élargi :

`routes + middlewares → controllers → services (règles de gestion) → repositories (Prisma) → PostgreSQL`

- Les **contrôleurs** ne touchent jamais la base. Les **services** ne dépendent pas d'Express. Seuls les **repositories** importent le client Prisma.
- Envoi d'emails **toujours asynchrone** via BullMQ : le message est disponible dans l'application avant l'arrivée de la copie Gmail.
- Création d'un message + destinataires + entrées de boîte dans **une transaction Prisma**.
- Quota atomique : incrément + contrôle du plafond en **une seule requête SQL** (`UPDATE ... WHERE compteur + n <= plafond`, avec upsert).
- Injection de dépendances par constructeurs, assemblée dans `container.ts` (pas de bibliothèque).
- Dépendance mutuelle assumée `MessageService` ↔ `ValidationService` (au besoin, extraire `release()` dans un `MessageReleaseService`).
- `nginx` sert la SPA et relaie `/api` et `/socket.io` vers l'API : **une seule origine** (pas de CORS, cookie `SameSite=Strict`).

### Organisation du dépôt

```text
mailing-service/
├─ docker-compose.yml
├─ .env.example
├─ backend/
│  ├─ prisma/            schema.prisma, migrations, seed.ts
│  └─ src/
│     ├─ config/         env, smtp, redis, logger
│     ├─ middlewares/    auth, requireRole, validate, rateLimit, errorHandler
│     ├─ routes/         auth, users, tags, messages, validations, quotas, bans, admin
│     ├─ controllers/
│     ├─ services/
│     ├─ repositories/
│     ├─ jobs/           emailQueue, emailWorker, schedulerWorker
│     ├─ realtime/       socketGateway
│     ├─ utils/          sanitize, errors, pagination
│     ├─ container.ts
│     ├─ server.ts       (processus API + Socket.IO)
│     └─ worker.ts       (processus EmailWorker + SchedulerWorker)
└─ frontend/
   └─ src/
      ├─ api/            client HTTP, hooks TanStack Query
      ├─ components/     éditeur, liste de messages, formulaires
      ├─ pages/          Login, Activate, Inbox, Compose, Message, Validation, Admin…
      ├─ routes/         routes protégées par rôle
      ├─ store/          session, socket, notifications
      └─ theme/          thème Mantine
```

### Classes principales (backend)

- **Middlewares** : `AuthMiddleware` (authenticate, requireRole), `ValidateMiddleware` (Zod), `RateLimitMiddleware`, `ErrorHandler`.
- **Contrôleurs** : `AuthController`, `UserController`, `TagController`, `MessageController`, `MailboxController`, `FolderController`, `ValidationController`, `QuotaController`, `BanController`, `AdminMessageController`, `AuditController`, `StatsController`, `SettingsController`, `FilterRuleController`, `NotificationController`.
- **Services** : `AuthService`, `TokenService`, `InvitationService`, `UserService`, `TagService`, `MessageService` (send, reply, saveDraft, updateDraft, resubmit, release, setStatus), `RecipientResolver`, `AttachmentService`, `MailboxService`, `AutoFilterService`, `FilterRuleService`, `ValidationService` (createRequest, decide, expireOverdue), `QuotaService` (getEffectiveQuota, tryConsume, refund, setRolePolicy, setUserPolicy, clearUserPolicy, getUsage), `BanService` (ban, lift, isBanned, assertNotBanned, evaluateAutoBan, liftExpired), `NotificationService`, `AuditService`, `SettingsService`, `StatsService`, `AdminMessageService`.
- **Repositories** (un par agrégat) : User, Role, Tag, SendRule, Invitation, RefreshToken, Message, Mailbox, Folder, Validation, FilterRule, Quota, Ban, Notification, Audit, Settings.
- **Infrastructure** : `EmailQueue` (enqueueMessage, enqueueNotification, enqueueInvitation), `EmailWorker`, `SchedulerWorker` (job répétable chaque minute), `MailDispatcher` (sendCopy, sendSystemMail), `RealtimeGateway` (Socket.IO).

### Flux principaux

**Envoi (`MessageService.send`)** : assertNotBanned → `RecipientResolver.resolve` (RG09–RG12, développe les étiquettes, vérifie la matrice d'envoi, limite élèves) → `AttachmentService.validateAndStore` → créer le message (DRAFT) avec ses destinataires → si expéditeur soumis à validation : `AutoFilterService.evaluate` ; échec → `REJECTED` + `BanService.evaluateAutoBan` + notification ; réussite → `ValidationService.createRequest` → `PENDING_VALIDATION` + notifier les admins ; sinon `release(message)`.

**`release(message)`** : `QuotaService.tryConsume` ; refus → `PENDING_QUOTA` + notification `QUOTA_REACHED` ; accepté → `SENDING` + créer les `MailboxEntry` (expéditeur SENT, destinataires INBOX) + `EmailQueue.enqueueMessage` + notifier les destinataires (temps réel).

**`EmailWorker`** : charge le message et ses destinataires ; pour chaque destinataire `PENDING` : `MailDispatcher.sendCopy` (From technique, Reply-To expéditeur) → `emailStatus SENT/FAILED` ; tous SENT → `SENT` ; échec définitif après 3 tentatives (délai croissant) → `FAILED` + `QuotaService.refund` + notification `SEND_FAILED`.

**Validation (`ValidationService.decide`)** : ADMIN seulement ; verrou sur la demande `PENDING` (sinon 409) ; `APPROVED` → `release` ; `REJECTED` (motif obligatoire) → `REJECTED` + `evaluateAutoBan` ; `CHANGES_REQUESTED` (commentaire obligatoire) → statut correspondant ; notifier l'élève ; journal d'audit.

**Planificateur (chaque minute)** : `ValidationService.expireOverdue()` (> 24 h → EXPIRED + notifier) ; libérer les `PENDING_QUOTA` du plus ancien au plus récent (`release`) ; `BanService.liftExpired()` (+ notification UNBANNED).

**Ban auto (`evaluateAutoBan`)** : compter les messages rejetés de l'utilisateur dans la fenêtre ; si ≥ seuil et aucun ban actif → créer un ban `AUTO`, notifier, auditer.

**Lecture (`MailboxService.open`)** : si l'entrée n'est pas lue → `readAt = now` + événement temps réel `message:read` à l'expéditeur.

**Lecture admin d'un message tiers** : `AdminMessageService.open` → journal `MESSAGE_LU_PAR_ADMIN`.

## 9. Schéma Prisma

Notes : trois éléments passent par une **migration SQL manuelle** : la contrainte `CHECK ((roleId IS NULL) <> (userId IS NULL))` de `QuotaPolicy`, la colonne `searchVector tsvector` de `Message` avec son index GIN, et éventuellement l'upsert atomique du quota. Selon la version de Prisma installée, l'URL de connexion se déclare dans `datasource` ou dans `prisma.config.ts` : adapter.

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum RoleCode { ADMIN ADMINISTRATION PROFESSEUR ELEVE }
enum UserStatus { INVITED ACTIVE DISABLED }
enum MessageStatus { DRAFT PENDING_VALIDATION CHANGES_REQUESTED REJECTED EXPIRED PENDING_QUOTA SENDING SENT FAILED }
enum ValidationStatus { PENDING APPROVED REJECTED CHANGES_REQUESTED EXPIRED }
enum RecipientType { TO CC BCC }
enum EmailStatus { PENDING SENT FAILED }
enum Box { INBOX SENT DRAFTS }
enum BanKind { MANUAL AUTO }
enum FilterKind { WORD REGEX }
enum NotificationType {
  MESSAGE_RECEIVED MESSAGE_APPROVED MESSAGE_REJECTED CHANGES_REQUESTED MESSAGE_EXPIRED
  QUOTA_REACHED MESSAGE_RELEASED SEND_FAILED BANNED UNBANNED VALIDATION_TO_REVIEW
}

model User {
  id              String     @id @default(uuid()) @db.Uuid
  email           String     @unique
  passwordHash    String?
  firstName       String
  lastName        String
  status          UserStatus @default(INVITED)
  emailVerifiedAt DateTime?
  signature       String?
  lastLoginAt     DateTime?
  createdAt       DateTime   @default(now())
  updatedAt       DateTime   @updatedAt

  roles               UserRole[]
  tags                UserTag[]
  invitations         Invitation[]
  refreshTokens       RefreshToken[]
  sentMessages        Message[]           @relation("MessageSender")
  receivedMessages    MessageRecipient[]
  mailboxEntries      MailboxEntry[]
  folders             Folder[]
  reviewedValidations ValidationRequest[] @relation("ValidationReviewer")
  quotaPolicy         QuotaPolicy?
  quotaUsages         QuotaUsage[]
  bans                Ban[]
  notifications       Notification[]
  auditLogs           AuditLog[]

  @@index([status])
}

model Role {
  id                 String   @id @default(uuid()) @db.Uuid
  code               RoleCode @unique
  label              String
  requiresValidation Boolean  @default(false)
  canSendToGroups    Boolean  @default(false)

  users       UserRole[]
  tags        Tag[]
  sendFrom    SendRule[]   @relation("SendFrom")
  sendTo      SendRule[]   @relation("SendTo")
  quotaPolicy QuotaPolicy?
}

model UserRole {
  userId String @db.Uuid
  roleId String @db.Uuid
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)
  role   Role   @relation(fields: [roleId], references: [id])

  @@id([userId, roleId])
}

model SendRule {
  fromRoleId String @db.Uuid
  toRoleId   String @db.Uuid
  fromRole   Role   @relation("SendFrom", fields: [fromRoleId], references: [id])
  toRole     Role   @relation("SendTo", fields: [toRoleId], references: [id])

  @@id([fromRoleId, toRoleId])
}

model Tag {
  id          String   @id @default(uuid()) @db.Uuid
  name        String
  description String?
  roleId      String   @db.Uuid
  createdById String?  @db.Uuid // référence logique, sans clé étrangère
  createdAt   DateTime @default(now())

  role       Role               @relation(fields: [roleId], references: [id])
  users      UserTag[]
  recipients MessageRecipient[]

  @@unique([roleId, name])
}

model UserTag {
  userId String @db.Uuid
  tagId  String @db.Uuid
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)
  tag    Tag    @relation(fields: [tagId], references: [id], onDelete: Cascade)

  @@id([userId, tagId])
}

model Invitation {
  id          String    @id @default(uuid()) @db.Uuid
  userId      String    @db.Uuid
  tokenHash   String    @unique
  expiresAt   DateTime
  usedAt      DateTime?
  createdById String?   @db.Uuid
  createdAt   DateTime  @default(now())
  user        User      @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model RefreshToken {
  id        String    @id @default(uuid()) @db.Uuid
  userId    String    @db.Uuid
  tokenHash String    @unique
  expiresAt DateTime
  revokedAt DateTime?
  userAgent String?
  createdAt DateTime  @default(now())
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
}

model Conversation {
  id        String    @id @default(uuid()) @db.Uuid
  subject   String
  createdAt DateTime  @default(now())
  messages  Message[]
}

model Message {
  id              String        @id @default(uuid()) @db.Uuid
  conversationId  String        @db.Uuid
  senderId        String        @db.Uuid
  parentMessageId String?       @db.Uuid
  subject         String
  bodyHtml        String        @db.Text
  bodyText        String        @db.Text
  contentHash     String? // empreinte pour détecter les doublons (RG19)
  status          MessageStatus @default(DRAFT)
  isAnnouncement  Boolean       @default(false)
  expiresAt       DateTime?
  sentAt          DateTime?
  createdAt       DateTime      @default(now())
  updatedAt       DateTime      @updatedAt
  // colonne searchVector tsvector + index GIN : migration SQL manuelle

  conversation   Conversation        @relation(fields: [conversationId], references: [id])
  sender         User                @relation("MessageSender", fields: [senderId], references: [id])
  parent         Message?            @relation("MessageReplies", fields: [parentMessageId], references: [id])
  replies        Message[]           @relation("MessageReplies")
  recipients     MessageRecipient[]
  attachments    Attachment[]
  validations    ValidationRequest[]
  mailboxEntries MailboxEntry[]

  @@index([senderId, status])
  @@index([status, createdAt])
  @@index([conversationId])
  @@index([senderId, contentHash, createdAt])
}

model MessageRecipient {
  id          String        @id @default(uuid()) @db.Uuid
  messageId   String        @db.Uuid
  recipientId String        @db.Uuid
  type        RecipientType @default(TO)
  viaTagId    String?       @db.Uuid
  emailStatus EmailStatus   @default(PENDING)
  emailSentAt DateTime?
  attempts    Int           @default(0)
  lastError   String?

  message   Message @relation(fields: [messageId], references: [id], onDelete: Cascade)
  recipient User    @relation(fields: [recipientId], references: [id])
  viaTag    Tag?    @relation(fields: [viaTagId], references: [id])

  @@unique([messageId, recipientId])
  @@index([recipientId])
}

model MailboxEntry {
  id        String    @id @default(uuid()) @db.Uuid
  userId    String    @db.Uuid
  messageId String    @db.Uuid
  box       Box
  folderId  String?   @db.Uuid
  isStarred Boolean   @default(false)
  readAt    DateTime?
  trashedAt DateTime?
  createdAt DateTime  @default(now())

  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  message Message @relation(fields: [messageId], references: [id], onDelete: Cascade)
  folder  Folder? @relation(fields: [folderId], references: [id], onDelete: SetNull)

  @@unique([userId, messageId])
  @@index([userId, box, trashedAt, createdAt])
}

model Folder {
  id      String         @id @default(uuid()) @db.Uuid
  userId  String         @db.Uuid
  name    String
  user    User           @relation(fields: [userId], references: [id], onDelete: Cascade)
  entries MailboxEntry[]

  @@unique([userId, name])
}

model Attachment {
  id          String   @id @default(uuid()) @db.Uuid
  messageId   String   @db.Uuid
  fileName    String
  mimeType    String
  sizeBytes   Int
  storagePath String
  createdAt   DateTime @default(now())
  message     Message  @relation(fields: [messageId], references: [id], onDelete: Cascade)
}

model ValidationRequest {
  id                String           @id @default(uuid()) @db.Uuid
  messageId         String           @db.Uuid
  status            ValidationStatus @default(PENDING)
  autoFilterPassed  Boolean
  autoFilterReasons Json?
  reviewerId        String?          @db.Uuid
  decisionReason    String?
  requestedAt       DateTime         @default(now())
  decidedAt         DateTime?
  expiresAt         DateTime

  message  Message @relation(fields: [messageId], references: [id], onDelete: Cascade)
  reviewer User?   @relation("ValidationReviewer", fields: [reviewerId], references: [id])

  @@index([status, expiresAt])
}

model FilterRule {
  id          String     @id @default(uuid()) @db.Uuid
  pattern     String
  kind        FilterKind
  isActive    Boolean    @default(true)
  createdById String?    @db.Uuid
  createdAt   DateTime   @default(now())
}

model QuotaPolicy {
  id                  String  @id @default(uuid()) @db.Uuid
  roleId              String? @unique @db.Uuid
  userId              String? @unique @db.Uuid
  maxMessagesPerDay   Int
  maxRecipientsPerDay Int
  // CHECK ((roleId IS NULL) <> (userId IS NULL)) : migration SQL manuelle

  role Role? @relation(fields: [roleId], references: [id])
  user User? @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model QuotaUsage {
  id             String   @id @default(uuid()) @db.Uuid
  userId         String   @db.Uuid
  day            DateTime @db.Date
  messageCount   Int      @default(0)
  recipientCount Int      @default(0)
  user           User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, day])
}

model Ban {
  id          String    @id @default(uuid()) @db.Uuid
  userId      String    @db.Uuid
  kind        BanKind
  reason      String?
  startsAt    DateTime  @default(now())
  endsAt      DateTime
  liftedAt    DateTime?
  createdById String?   @db.Uuid
  liftedById  String?   @db.Uuid
  user        User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, endsAt])
}

model Notification {
  id          String           @id @default(uuid()) @db.Uuid
  userId      String           @db.Uuid
  type        NotificationType
  title       String
  body        String?
  data        Json?
  readAt      DateTime?
  emailSentAt DateTime?
  createdAt   DateTime         @default(now())
  user        User             @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, readAt, createdAt])
}

model AuditLog {
  id         String   @id @default(uuid()) @db.Uuid
  actorId    String?  @db.Uuid
  action     String
  entityType String
  entityId   String?
  metadata   Json?
  ip         String?
  createdAt  DateTime @default(now())
  actor      User?    @relation(fields: [actorId], references: [id], onDelete: SetNull)

  @@index([actorId, createdAt])
  @@index([action, createdAt])
}

model SystemSetting {
  key       String   @id
  value     Json
  updatedAt DateTime @updatedAt
}
```

### Données initiales (seed)

| Élément | Valeur de départ |
| --- | --- |
| Rôles | ADMIN, ADMINISTRATION, PROFESSEUR, ELEVE ; `requiresValidation` vrai seulement pour ELEVE ; `canSendToGroups` vrai sauf pour ELEVE |
| Règles d'envoi | ELEVE → ELEVE, PROFESSEUR, ADMINISTRATION ; les trois autres rôles → tous les rôles |
| Quotas par rôle (messages/jour, destinataires/jour) | ELEVE 10 et 20 ; PROFESSEUR 50 et 300 ; ADMINISTRATION 100 et 400 ; ADMIN 100 et 400 |
| Paramètres | `validationExpiryHours`=24 ; `autoBanThreshold`=3 ; `autoBanWindowHours`=24 ; `autoBanDurationHours`=24 ; `studentMaxRecipients`=5 ; `filterMaxLinks`=3 ; `globalEmailCap`=450 |
| Premier compte | Un ADMIN créé par le seed (email et mot de passe lus dans `.env`) |
| Exemples (dev) | Quelques étiquettes et utilisateurs de test pour chaque rôle |

## 10. API REST

Préfixe `/api`, JSON, `Authorization: Bearer <jeton>` sauf « public ». Erreurs : `{ "code", "message", "details" }`. Listes paginées `?page=1&pageSize=50`.

Codes HTTP : 400 validation Zod · 401 non authentifié · 403 rôle insuffisant ou banni (`code: BANNED`) · 404 inconnu · 409 conflit d'état · 410 invitation expirée/utilisée · 413 pièce jointe trop lourde · 422 règle de gestion violée · 429 limitation de débit.

| Domaine | Méthode et route | Accès | CU |
| --- | --- | --- | --- |
| Auth | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout` | public / cookie / connecté | UC01 |
| Auth | `GET /auth/invitations/{token}`, `POST /auth/activate` | public | UC02 |
| Profil | `GET, PATCH /me`, `POST /me/password`, `GET /me/quota` | connecté | UC24 |
| Utilisateurs | `GET /users`, `POST /users`, `POST /users/import` (CSV), `PATCH /users/{id}`, `POST /users/{id}/disable`, `/enable`, `/invitation` | ADMIN, ADMINISTRATION (ELEVE et PROFESSEUR seulement pour ADMINISTRATION) | UC03 |
| Rôles/étiquettes | `POST, DELETE /users/{id}/roles[/{roleCode}]`, `POST, DELETE /users/{id}/tags[/{tagId}]` | ADMIN | UC04 |
| Étiquettes | `GET /tags` (connecté), `POST, PATCH, DELETE /tags[/{id}]` (ADMIN) | | UC04, UC10 |
| Annuaire | `GET /directory/users?q=` (seulement destinataires autorisés RG10), `GET /directory/groups` (PROFESSEUR, ADMINISTRATION, ADMIN) | connecté | UC05, UC10 |
| Messages | `POST /messages` (multipart si fichiers ; `isAnnouncement` réservé à ADMINISTRATION) | connecté | UC05, UC10, UC11 |
| Messages | `POST /messages/drafts`, `PUT /messages/{id}` (brouillon ou à corriger), `POST /messages/{id}/resubmit`, `DELETE /messages/{id}` (brouillon) | auteur | UC09, UC14 |
| Messages | `POST /messages/{id}/reply`, `GET /messages/{id}`, `GET /messages/{id}/attachments/{attachmentId}` | participant | UC06, UC07 |
| Boîte | `GET /mailbox/{box}` (inbox, sent, drafts, starred, trash ; filtres `folderId`, `status`), `GET /mailbox/search?q=` | connecté | UC07 |
| Boîte | `PATCH /mailbox/{messageId}` (`isStarred`, `folderId`, `trashed`), `DELETE /mailbox/{messageId}` (depuis la corbeille) | propriétaire de la copie | UC08 |
| Dossiers | `GET, POST /folders`, `PATCH, DELETE /folders/{id}` | connecté | UC08 |
| Validation | `GET /validations?status=PENDING`, `GET /validations/{id}`, `POST /validations/{id}/decision` | ADMIN | UC13 |
| Quotas | `GET /quotas`, `PUT /quotas/roles/{roleId}`, `PUT, DELETE /quotas/users/{userId}`, `GET /quotas/users/{userId}/usage` | ADMIN | UC15 |
| Bans | `GET /bans`, `POST /bans`, `POST /bans/{id}/lift` | ADMIN | UC16 |
| Admin | `GET /admin/messages`, `GET /admin/messages/{id}` | ADMIN | UC18 |
| Audit | `GET /audit` | ADMIN | UC19 |
| Stats | `GET /stats` | ADMIN, ADMINISTRATION | UC20 |
| Paramètres | `GET /settings`, `PUT /settings/{key}`, `GET, POST /filter-rules`, `PATCH /filter-rules/{id}` | ADMIN | UC21 |
| Notifications | `GET /notifications`, `PATCH /notifications/{id}/read`, `POST /notifications/read-all` | connecté | UC22 |
| Santé | `GET /health` | public | Docker |

La vue « à corriger » d'un élève : `GET /mailbox/sent?status=CHANGES_REQUESTED` (ou `EXPIRED`).

### Événements Socket.IO (serveur → client)

Connexion authentifiée par `auth: { token }` ; chaque utilisateur rejoint la salle `user:{id}`, les ADMIN rejoignent aussi `admins`.

| Événement | Destinataire | Déclencheur |
| --- | --- | --- |
| `notification:new` | un utilisateur | création d'une notification |
| `message:new` | destinataires | message passé en SENDING |
| `message:status` | expéditeur | changement de statut (validation, quota, envoi) |
| `message:read` | expéditeur | première lecture par un destinataire |
| `validation:new` | salle `admins` | nouvelle demande de validation |

## 11. Docker

Conteneurs : `web` (nginx, port 8080, sert la SPA et proxy `/api` et `/socket.io`), `api` (Node, port interne 3000), `worker` (même image que `api`, commande `node dist/worker.js`), `migrate` (même image, `npx prisma migrate deploy`, exécution unique), `db` (postgres:16), `redis` (redis:7), `mailpit` (profil `dev`, interface sur 8025, SMTP 1025). Volumes : `pgdata`, `uploads`. Postgres et Redis ne sont pas exposés à l'hôte.

Squelette `docker-compose.yml` :

```yaml
services:
  db:
    image: postgres:16
    environment:
      POSTGRES_USER: mailing
      POSTGRES_PASSWORD: ${DB_PASSWORD}
      POSTGRES_DB: mailing
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U mailing"]
      interval: 5s
      retries: 10

  redis:
    image: redis:7
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      retries: 10

  migrate:
    build: ./backend
    command: npx prisma migrate deploy
    env_file: .env
    depends_on:
      db:
        condition: service_healthy
    restart: "no"

  api:
    build: ./backend
    command: node dist/server.js
    env_file: .env
    volumes:
      - uploads:/app/uploads
    depends_on:
      migrate:
        condition: service_completed_successfully
      redis:
        condition: service_healthy

  worker:
    build: ./backend
    command: node dist/worker.js
    env_file: .env
    volumes:
      - uploads:/app/uploads
    depends_on:
      migrate:
        condition: service_completed_successfully
      redis:
        condition: service_healthy

  web:
    build: ./frontend
    ports:
      - "8080:80"
    depends_on:
      - api

  mailpit:
    image: axllent/mailpit
    profiles: ["dev"]
    ports:
      - "8025:8025"

volumes:
  pgdata:
  uploads:
```

Variables d'environnement (`.env.example`) :

| Variable | Exemple | Usage |
| --- | --- | --- |
| `DB_PASSWORD` | mot de passe fort | Postgres |
| `DATABASE_URL` | `postgresql://mailing:***@db:5432/mailing` | Prisma |
| `REDIS_URL` | `redis://redis:6379` | BullMQ |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | chaînes aléatoires longues | jetons |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | `smtp.gmail.com`, `465`, compte technique, mot de passe d'application (dev : `mailpit`, `1025`) | envoi |
| `MAIL_FROM_NAME` | `Université (via le service)` | nom affiché |
| `APP_URL` | `http://localhost:8080` | liens d'invitation |
| `UPLOAD_DIR` | `/app/uploads` | pièces jointes |
| `GLOBAL_EMAIL_CAP` | `450` | plafond global quotidien |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | à définir | premier compte ADMIN (seed) |

Le compte Gmail technique doit avoir la validation en 2 étapes pour créer un mot de passe d'application. Le secret reste dans `.env` (jamais versionné ; `.env.example` fourni).

## 12. Sécurité et non-fonctionnel

- Mots de passe hachés (bcrypt) ; refresh tokens hachés en base ; cookie httpOnly + SameSite=Strict ; helmet ; limitation de débit sur connexion et envoi ; validation Zod partout ; HTML assaini (sanitize-html) ; pièces jointes contrôlées (taille, MIME, extension).
- Lecture de messages de tiers réservée à l'admin et journalisée (RG36). Avertissement RGPD sur la page de connexion.
- Performance : ouverture d'une boîte de 50 messages < 1 s ; recherche plein texte indexée.
- Fiabilité : envoi par file BullMQ avec tentatives (3) et statut par destinataire ; un échec SMTP ne perd jamais un message.
- Temps réel : notifications en < 2 s (repli par rafraîchissement manuel).
- Portabilité : tout démarre avec `docker compose up` (ajouter `--profile dev` pour Mailpit).

## 13. Plan de développement (itérations)

**Itération 1 : socle** (UC01–UC04)
- Dépôt, Docker, backend TS, Prisma (schéma complet), migration SQL manuelle (CHECK, tsvector), seed (rôles, règles d'envoi, quotas, paramètres, admin).
- Auth (login, refresh, logout, middleware JWT, requireRole), invitations + activation, gestion des comptes (création, import CSV, désactivation, renvoi d'invitation), rôles et étiquettes.
- Frontend : Login, Activation, layout par rôle, pages admin comptes/étiquettes.
- Tests : auth, invitation, droits.

**Itération 2 : messagerie** (UC05–UC09, UC25)
- `RecipientResolver`, `MessageService.send/reply`, pièces jointes, boîte (inbox/sent/drafts/starred/trash), dossiers, recherche plein texte, brouillons auto-enregistrés, accusés de lecture.
- BullMQ : `EmailQueue`, `EmailWorker`, `MailDispatcher` (Gmail ou Mailpit), statuts par destinataire.
- Frontend : boîte, lecture en fil, composition (Tiptap), pièces jointes, dossiers, recherche.
- (Pour cette itération, les règles de validation et quota peuvent être des « no-op » prêts à brancher.)

**Itération 3 : contrôle des abus et temps réel** (UC12–UC17, UC22, UC23)
- `AutoFilterService`, `ValidationService` + file de validation admin, correction/renvoi par l'élève, `QuotaService` (atomique), `BanService` (manuel + auto), `NotificationService`, Socket.IO, `SchedulerWorker` (expiration 24 h, libération des `PENDING_QUOTA`, fin des bans).
- Frontend : file de validation, quotas, bans, notifications en direct, badges de statut.
- Tests : règles de quota, ban automatique, validation, expiration, états du message.

**Itération 4 : administration et finitions** (UC10, UC11, UC18, UC19, UC20, UC21, UC24)
- Envoi à des étiquettes, annonces, lecture admin des messages (+audit), journal d'audit, statistiques, paramètres et règles de filtre, profil/signature.
- Swagger UI, GitHub Actions (lint + tests), README (installation, `docker compose up`, comptes de test).

## 14. Conventions de code

- TypeScript strict, ESLint + Prettier, noms de classes comme en section 8.
- Une classe par fichier pour contrôleurs, services et repositories.
- Erreurs métier typées (`AuthError`, `ConflictError`, `RecipientError`, …) transformées en codes HTTP par `ErrorHandler`.
- DTO validés par Zod à l'entrée ; ne jamais renvoyer `passwordHash`.
- Hooks TanStack Query côté frontend (`useInbox`, `useSendMessage`, `useValidations`…) ; les pages n'appellent pas l'API directement ; session, socket et compteur de notifications dans `store`.
- Commits petits et fréquents, un par fonctionnalité.

## 15. Hypothèses retenues (à confirmer si besoin)

| N° | Hypothèse | Impact si elle change |
| --- | --- | --- |
| H1 | Aucun rôle n'envoie à une adresse externe | `RecipientResolver`, RG09 |
| H2 | Un élève n'écrit pas à l'admin du service | une ligne de seed (`SendRule`) |
| H3 | Élève : 5 destinataires individuels max ; filtre : 3 liens max | paramètres `studentMaxRecipients`, `filterMaxLinks` |
| H4 | Les réponses d'un élève sont aussi soumises à validation | RG18, UC06 |
| H5 | Quotas de départ : élève 10/20, professeur 50/300, administration et admin 100/400 | données de seed |
| H6 | Plafond global d'envoi 450/jour (limite Gmail ≈ 500, à vérifier) | `globalEmailCap` |
| H7 | Suppression définitive = copie de l'utilisateur ; message purgé quand plus personne ne le garde (l'admin ne peut plus le relire ensuite) | RG35, RG36 : sinon passer en suppression logique |
| H8 | Plusieurs comptes ADMIN possibles ; la 1re décision de validation l'emporte (409 pour la 2e) | UC13 |
| H9 | Mot de passe oublié : nouvelle invitation envoyée par l'admin/l'administration | UC03, RG05 |
| H10 | Fuseau des quotas : UTC+3, réglable | RG28 |
| H11 | Code en TypeScript | aucun impact sur la conception |
| H12 | Mantine à la place de Tailwind | aucun impact sur la conception |
| H13 | `PENDING_QUOTA` n'expire jamais ; seule la validation expire (24 h) | RG24, RG29 |

## 16. Premier message à envoyer dans la nouvelle conversation

> Voici le brief complet de mon projet (fichier joint). Lis-le entièrement, puis commence l'**itération 1** : initialise le dépôt `mailing-service` (backend TypeScript, Prisma, Docker), crée le schéma Prisma et le seed, fais démarrer `docker compose up`, puis implémente l'authentification et la gestion des comptes. Explique-moi comment lancer et tester à la fin de l'itération.