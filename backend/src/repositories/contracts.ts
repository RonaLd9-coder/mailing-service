import type { Box, EmailStatus, MailboxBox, MessageStatus } from '../domain/messages';
import type { RecipientsInput } from '../domain/recipients';
import type { RoleCode, UserStatus } from '../domain/roles';
import type { RecipientType } from '../domain/visibility';

/** Utilisateur tel que lu par le module d'authentification (contient le hash : ne jamais l'exposer). */
export interface AuthUserRecord {
  id: string;
  email: string;
  passwordHash: string | null;
  firstName: string;
  lastName: string;
  status: UserStatus;
  roles: RoleCode[];
}

export interface UserAuthStore {
  findByEmail(email: string): Promise<AuthUserRecord | null>;
  findById(id: string): Promise<AuthUserRecord | null>;
  touchLastLogin(id: string, at: Date): Promise<void>;
}

export interface NewRefreshToken {
  tokenHash: string;
  expiresAt: Date;
  userAgent: string | null;
}

export interface RefreshTokenStore {
  create(data: NewRefreshToken & { userId: string }): Promise<void>;
  /** Un jeton révoqué ou expiré n'est jamais renvoyé. */
  findActiveByHash(tokenHash: string, now: Date): Promise<{ id: string; userId: string } | null>;
  /**
   * Révoque l'ancien jeton et crée le suivant en une seule opération atomique.
   * Renvoie false si l'ancien jeton n'était plus actif (par exemple, utilisé en parallèle).
   */
  rotate(args: { oldHash: string; now: Date; userId: string; next: NewRefreshToken }): Promise<boolean>;
  revokeByHash(tokenHash: string, now: Date): Promise<void>;
}

export interface InvitationWithUser {
  id: string;
  tokenHash: string;
  userId: string;
  expiresAt: Date;
  usedAt: Date | null;
  user: { id: string; email: string; firstName: string; lastName: string; status: UserStatus };
}

export interface InvitationStore {
  /**
   * Expire les invitations encore en attente de cet utilisateur, puis crée la nouvelle (une seule transaction) :
   * seul le dernier lien envoyé fonctionne.
   */
  replacePending(args: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    createdById: string | null;
    now: Date;
  }): Promise<{ id: string }>;
  findByTokenHash(tokenHash: string): Promise<InvitationWithUser | null>;
  findById(id: string): Promise<InvitationWithUser | null>;
  /**
   * Consomme l'invitation en une seule transaction : marque le lien utilisé, enregistre le mot de passe,
   * active le compte (INVITED vers ACTIVE), renseigne emailVerifiedAt et révoque les sessions existantes.
   * Renvoie null si l'invitation n'est plus utilisable (déjà utilisée, expirée, compte désactivé, utilisée en parallèle).
   */
  consume(args: { tokenHash: string; now: Date; passwordHash: string }): Promise<{ userId: string } | null>;
}

/** Vue d'un compte pour la gestion des comptes (jamais de hash de mot de passe). */
export interface UserRecord {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: UserStatus;
  roles: RoleCode[];
  tags: TagRef[];
  emailVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export interface NewUser {
  email: string;
  firstName: string;
  lastName: string;
  roles: RoleCode[];
}

export interface UserListFilter {
  q?: string;
  status?: UserStatus;
  role?: RoleCode;
  /** true : seulement les comptes que l'administration a le droit de gérer (ELEVE / PROFESSEUR). */
  manageableOnly: boolean;
  page: number;
  pageSize: number;
}

export interface UserDirectoryStore {
  list(filter: UserListFilter): Promise<{ items: UserRecord[]; total: number }>;
  getById(id: string): Promise<UserRecord | null>;
  /** Parmi ces adresses (en minuscules), celles qui ont déjà un compte. */
  findExistingEmails(emails: string[]): Promise<Set<string>>;
  /** Crée un compte INVITED. Lève ConflictError EMAIL_TAKEN si l'adresse existe déjà (même en cas de course). */
  create(data: NewUser): Promise<UserRecord>;
  /**
   * Modifie le profil. Si l'adresse change, les invitations en attente sont expirées dans la même
   * transaction (le lien envoyé à l'ancienne adresse ne doit plus fonctionner).
   */
  updateProfile(
    id: string,
    changes: { firstName?: string; lastName?: string; email?: string },
    now: Date,
  ): Promise<{ user: UserRecord; invalidatedInvitations: number } | null>;
  /** Passe le compte en DISABLED et révoque toutes ses sessions (une seule transaction). */
  disable(id: string, now: Date): Promise<UserRecord | null>;
  /** DISABLED vers ACTIVE (mot de passe déjà choisi) ou vers INVITED (jamais activé). */
  enable(id: string): Promise<UserRecord | null>;
}

export interface AuditEntry {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
  ip?: string | null;
}

export interface AuditStore {
  create(entry: AuditEntry): Promise<void>;
}

/** Étiquette telle qu'elle apparaît sur un compte. */
export interface TagRef {
  id: string;
  name: string;
  roleCode: RoleCode;
}

export interface TagRecord extends TagRef {
  description: string | null;
  memberCount: number;
  createdAt: Date;
}

export interface TagStore {
  list(filter: { roleCode?: RoleCode }): Promise<TagRecord[]>;
  getById(id: string): Promise<TagRecord | null>;
  /** Lève ConflictError TAG_EXISTS si le rôle a déjà une étiquette de ce nom (sans tenir compte de la casse). */
  create(data: { name: string; description: string | null; roleCode: RoleCode; createdById: string }): Promise<TagRecord>;
  /** Lève ConflictError TAG_EXISTS en cas de doublon. Le rôle d'une étiquette ne change jamais. */
  update(id: string, changes: { name?: string; description?: string | null }): Promise<TagRecord | null>;
  /** Supprime l'étiquette et ses rattachements ; renvoie le nombre de comptes qui la portaient. */
  delete(id: string): Promise<{ removedMemberships: number } | null>;
}

export interface UserAssignmentStore {
  /** Sans effet (changed = false) si le compte a déjà ce rôle. Null si le compte est inconnu. */
  addRole(userId: string, role: RoleCode): Promise<{ changed: boolean; user: UserRecord } | null>;
  /**
   * Retire le rôle ET les étiquettes de ce rôle (RG08), dans une seule transaction.
   * Lève ConflictError LAST_ROLE si le compte n'aurait plus aucun rôle (rien n'est modifié).
   */
  removeRole(
    userId: string,
    role: RoleCode,
  ): Promise<{ changed: boolean; removedTags: number; user: UserRecord } | null>;
  /** Lève UnprocessableError TAG_ROLE_MISMATCH si le compte n'a pas le rôle de l'étiquette (RG08). */
  addTag(userId: string, tagId: string): Promise<{ changed: boolean; user: UserRecord } | null>;
  removeTag(userId: string, tagId: string): Promise<{ changed: boolean; user: UserRecord } | null>;
}

/** Un utilisateur tel que vu par l'annuaire : jamais d'adresse e-mail ni de hash (confidentialité). */
export interface DirectoryUser {
  id: string;
  firstName: string;
  lastName: string;
  status: UserStatus;
  roles: RoleCode[];
  tags: Array<{ id: string; name: string }>;
}

export interface DirectoryGroup {
  id: string;
  name: string;
  description: string | null;
  roleCode: RoleCode;
  /** Nombre de membres ACTIFS (seuls ceux-là recevraient un message). */
  memberCount: number;
}

export interface SendRuleStore {
  listRules(): Promise<Array<{ from: RoleCode; to: RoleCode }>>;
}

export interface SettingsStore {
  /** Lit un paramètre numérique de SystemSetting ; valeur par défaut si absent ou invalide. */
  getNumber(key: string, fallback: number): Promise<number>;
}

export interface StoredFilterRule {
  id: string;
  pattern: string;
  kind: 'WORD' | 'REGEX';
}

export interface FilterRuleRecord extends StoredFilterRule {
  isActive: boolean;
  createdAt: Date;
}

export interface FilterRuleStore {
  findActive(): Promise<StoredFilterRule[]>;
}

export interface FilterRuleAdminStore extends FilterRuleStore {
  listAll(): Promise<FilterRuleRecord[]>;
  create(input: { pattern: string; kind: 'WORD' | 'REGEX'; isActive: boolean; createdById: string }): Promise<FilterRuleRecord>;
  update(id: string, input: { pattern?: string; kind?: 'WORD' | 'REGEX'; isActive?: boolean }): Promise<FilterRuleRecord | null>;
  delete(id: string): Promise<boolean>;
}

export interface RecipientDirectoryStore {
  /** Quel que soit le statut : c'est le service qui décide qui est joignable. */
  findUsersByIds(ids: string[]): Promise<DirectoryUser[]>;
  /** Comptes ACTIVE dont l'un des rôles est dans `roles`, dont le prénom/nom contient chaque mot de `q`. */
  searchActiveUsers(filter: {
    q?: string;
    roles: RoleCode[];
    excludeUserId: string;
    limit: number;
  }): Promise<DirectoryUser[]>;
  listGroups(): Promise<DirectoryGroup[]>;
  findGroupsByIds(ids: string[]): Promise<Array<{ id: string; name: string; roleCode: RoleCode }>>;
  /** Membres ACTIVE de ces étiquettes (un utilisateur apparaît une fois par étiquette). */
  listActiveGroupMembers(tagIds: string[]): Promise<Array<{ tagId: string; user: DirectoryUser }>>;
}

/** Message tel que stocké. `draftTargets` est le JSON brut des destinataires saisis (brouillon seulement). */
export interface MessageRecord {
  id: string;
  conversationId: string;
  senderId: string;
  parentMessageId: string | null;
  subject: string;
  bodyHtml: string;
  bodyText: string;
  status: MessageStatus;
  draftTargets: unknown;
  createdAt: Date;
  updatedAt: Date;
  sentAt: Date | null;
}

export interface StoredRecipient {
  userId: string;
  firstName: string;
  lastName: string;
  type: RecipientType;
  viaTagId: string | null;
}

export interface DraftContent {
  subject: string;
  bodyHtml: string;
  bodyText: string;
  targets: RecipientsInput;
}

export interface SendContent {
  subject: string;
  bodyHtml: string;
  bodyText: string;
  contentHash: string;
  recipients: Array<{ userId: string; type: RecipientType; viaTagId: string | null }>;
}


export interface MailboxItemRecord {
  message: MessageRecord;
  sender: { id: string; firstName: string; lastName: string };
  recipients: StoredRecipient[];
  readAt: Date | null;
  isStarred: boolean;
  /** Première ouverture par chaque destinataire (RG37). Renseigné par listConversation ; à ne montrer qu'à l'expéditeur. */
  receipts?: Array<{ userId: string; readAt: Date | null }>;
}

export interface MailboxListFilter {
  userId: string;
  box: MailboxBox;
  q?: string;
  skip: number;
  take: number;
}

export interface FolderRecord { id: string; name: string; messageCount: number; }
export interface FolderStore {
  list(userId: string): Promise<FolderRecord[]>;
  create(userId: string, name: string): Promise<FolderRecord>;
  rename(userId: string, id: string, name: string): Promise<FolderRecord | null>;
  deleteEmpty(userId: string, id: string): Promise<'deleted' | 'not_found' | 'not_empty'>;
  listMessages(userId: string, folderId: string, skip: number, take: number): Promise<{ items: MailboxItemRecord[]; total: number } | null>;
}

export interface MessageStore {
  /** Crée le brouillon, sa copie dans la boîte « Brouillons » de l'auteur et, sans parent, un nouveau fil. */
  createDraft(args: { senderId: string; parentMessageId: string | null; content: DraftContent }): Promise<MessageRecord>;
  getById(id: string): Promise<MessageRecord | null>;
  /** Null si ce n'est plus un brouillon de cet auteur (par exemple, envoyé entre-temps). */
  updateDraft(id: string, senderId: string, content: DraftContent): Promise<MessageRecord | null>;
  /** Supprime le brouillon (et le fil s'il devient vide). Faux si ce n'est pas un brouillon de cet auteur. */
  deleteDraft(id: string, senderId: string): Promise<boolean>;
  /**
   * Une seule transaction : message en SENDING, destinataires, copies de boîte (expéditeur SENT, destinataires INBOX).
   * Avec `draftId`, le brouillon devient le message envoyé ; lève ConflictError MESSAGE_NOT_EDITABLE s'il n'est plus
   * un brouillon (double envoi simultané).
   */
  send(args: {
    draftId: string | null;
    senderId: string;
    parentMessageId: string | null;
    content: SendContent;
    now: Date;
    initialStatus?: 'SENDING' | 'PENDING_VALIDATION' | 'REJECTED';
    autoFilterReasons?: unknown[];
    isAnnouncement?: boolean;
  }): Promise<MessageRecord>;
  listRecipients(messageId: string): Promise<StoredRecipient[]>;
  setStatus?(messageId: string, from: MessageStatus[], to: MessageStatus): Promise<boolean>;
  updateCorrection?(messageId: string, senderId: string, content: { subject: string; bodyHtml: string; bodyText: string; contentHash: string }): Promise<MessageRecord | null>;
  listMailbox(filter: MailboxListFilter): Promise<{ items: MailboxItemRecord[]; total: number }>;
  /**
   * Messages du même fil pour lesquels l'utilisateur possède une copie non supprimée.
   * `includeMessageId` ajoute aussi ce message même si sa copie est dans la corbeille (consultation depuis la corbeille).
   */
  listConversation(userId: string, conversationId: string, includeMessageId?: string): Promise<MailboxItemRecord[]>;
  /** Marque comme lu une copie INBOX ; conserve la première date de lecture. */
  markRead(userId: string, messageId: string, at: Date): Promise<Date | null>;
  /** La copie de ce message dans la boîte de cet utilisateur (INBOX ou SENT : un brouillon n'est pas un échange). */
  findCopy(userId: string, messageId: string): Promise<{ box: Box; trashedAt: Date | null } | null>;
  /** Modifie le favori de la copie personnelle, uniquement hors brouillon et hors corbeille. */
  setStarred(userId: string, messageId: string, isStarred: boolean): Promise<boolean>;
  /** Déplace la copie personnelle vers la corbeille ; false si absente, brouillon ou déjà supprimée. */
  moveToTrash(userId: string, messageId: string, at: Date): Promise<boolean>;
  /** Restaure la copie personnelle depuis la corbeille ; false si elle n'y est pas. */
  restoreFromTrash(userId: string, messageId: string): Promise<boolean>;
  /** Supprime définitivement une copie placée dans la corbeille ; purge le message si aucune autre copie n'existe. */
  permanentlyDeleteCopy(userId: string, messageId: string): Promise<{ deleted: boolean; purged: boolean }>;
  moveToFolder(userId: string, messageId: string, folderId: string | null): Promise<boolean>;
}

export interface AttachmentRecord {
  id: string;
  messageId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  createdAt: Date;
}

export interface NewAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
}

export interface AttachmentStore {
  /**
   * Rattache les fichiers à un brouillon de cet auteur, dans une transaction qui verrouille le message :
   * la limite de volume par message tient même avec des envois simultanés.
   * Null si ce n'est pas (ou plus) un brouillon de cet auteur ; lève une erreur 413 si la limite serait dépassée.
   */
  addToDraft(args: {
    messageId: string;
    senderId: string;
    files: NewAttachment[];
    maxTotalBytes: number;
  }): Promise<AttachmentRecord[] | null>;
  list(messageId: string): Promise<AttachmentRecord[]>;
  getById(messageId: string, attachmentId: string): Promise<AttachmentRecord | null>;
  /** Retire la pièce jointe d'un brouillon de cet auteur. Null si elle n'existe pas ou si le message n'est plus un brouillon. */
  removeFromDraft(args: { messageId: string; attachmentId: string; senderId: string }): Promise<AttachmentRecord | null>;
}

export interface DeliveryRecipient {
  /** Identifiant de la ligne MessageRecipient (suivi de l'envoi de CE destinataire). */
  rowId: string;
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  type: RecipientType;
  emailStatus: EmailStatus;
  attempts: number;
}

export interface DeliveryMessage {
  id: string;
  subject: string;
  bodyHtml: string;
  bodyText: string;
  status: MessageStatus;
  sender: { id: string; email: string; firstName: string; lastName: string };
  recipients: DeliveryRecipient[];
}

/** Ce dont le worker a besoin pour acheminer les copies e-mail d'un message (RG15, UC25). */
export interface DeliveryStore {
  loadForDelivery(messageId: string): Promise<DeliveryMessage | null>;
  /** Une tentative réussie : statut SENT, date d'envoi, une tentative de plus, dernière erreur effacée. */
  markRecipientSent(rowId: string, at: Date): Promise<void>;
  /** Une tentative échouée : le destinataire reste PENDING (nouvelle tentative possible), erreur conservée. */
  recordRecipientFailure(rowId: string, error: string): Promise<void>;
  /** SENDING vers SENT, seulement si tous les destinataires sont SENT. Renvoie vrai si le statut a changé. */
  completeIfAllSent(messageId: string): Promise<boolean>;
  /**
   * Échec définitif : SENDING vers FAILED et destinataires PENDING vers FAILED (les SENT le restent), en une transaction.
   * Renvoie faux si le message n'était plus en SENDING (rien n'est modifié).
   */
  failMessage(messageId: string): Promise<boolean>;
  /** Messages en SENDING depuis avant `olderThan` : leur envoi a pu se perdre (Redis vidé, panne). */
  findStuckMessageIds(olderThan: Date, limit: number): Promise<string[]>;
}

/** Bannissement tel que lu par le service (RG31 à RG34). */
export interface BanRecord {
  id: string;
  user: { id: string; email: string; firstName: string; lastName: string };
  kind: 'MANUAL' | 'AUTO';
  reason: string | null;
  startsAt: Date;
  endsAt: Date;
  liftedAt: Date | null;
  createdById: string | null;
  liftedById: string | null;
}

export interface NewBan {
  userId: string;
  kind: 'MANUAL' | 'AUTO';
  reason: string | null;
  startsAt: Date;
  endsAt: Date;
  createdById: string | null;
}

export interface BanListFilter {
  /** active : en cours ; history : terminés ou levés ; all : tous. */
  state: 'active' | 'history' | 'all';
  userId?: string | undefined;
  now: Date;
  page: number;
  pageSize: number;
}

export interface BanStore {
  /**
   * Crée le bannissement SEULEMENT si l'utilisateur n'en a pas déjà un en cours (vérification et insertion atomiques,
   * même si deux administrateurs agissent en même temps). Renvoie null si un bannissement est déjà en cours.
   */
  createIfNoActive(data: NewBan, now: Date): Promise<BanRecord | null>;
  /** Bannissement en cours (non levé, commencé, date de fin non atteinte), sinon null. */
  findActiveByUser(userId: string, now: Date): Promise<BanRecord | null>;
  getById(id: string): Promise<BanRecord | null>;
  list(filter: BanListFilter): Promise<{ items: BanRecord[]; total: number }>;
  /** Lève un bannissement en cours (RG34). Renvoie null s'il n'est plus en cours (déjà levé, terminé, ou levé en parallèle). */
  lift(id: string, liftedById: string, now: Date): Promise<BanRecord | null>;
  /** Début du bannissement le plus récent de l'utilisateur (tous types, levés ou non), sinon null. */
  lastStartedAt(userId: string): Promise<Date | null>;
  /** Messages de l'utilisateur rejetés (filtre automatique ou administrateur) depuis cette date (RG33). */
  countRejectedSince(userId: string, since: Date): Promise<number>;
}
