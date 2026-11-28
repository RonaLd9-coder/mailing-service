import { apiRequest, apiRequestBlob } from './client';

export type MailboxBox = 'INBOX' | 'SENT' | 'DRAFTS' | 'STARRED' | 'TRASH';
export type MessageStatus =
  | 'DRAFT'
  | 'PENDING_VALIDATION'
  | 'CHANGES_REQUESTED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'PENDING_QUOTA'
  | 'SENDING'
  | 'SENT'
  | 'FAILED';
export type RecipientType = 'TO' | 'CC' | 'BCC';

export interface MessageRecipient {
  userId: string;
  firstName: string;
  lastName: string;
  type: RecipientType;
  /** Accusé de lecture (RG37) : présent seulement pour l'expéditeur ; null = pas encore ouvert. */
  readAt?: string | null;
}

export interface MessageSender {
  id: string;
  firstName: string;
  lastName: string;
}

export interface MessageSummary {
  id: string;
  conversationId: string;
  parentMessageId: string | null;
  subject: string;
  bodyPreview: string;
  status: MessageStatus;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  readAt: string | null;
  isStarred: boolean;
  sender: MessageSender;
  recipients: MessageRecipient[];
  targets: {
    to: Array<{ userId: string }>;
    cc: Array<{ userId: string }>;
    bcc: Array<{ userId: string }>;
  } | null;
}

export interface MailboxResponse {
  items: MessageSummary[];
  page: number;
  pageSize: number;
  total: number;
}

export interface MailboxParams {
  box: MailboxBox;
  q?: string;
  page: number;
  pageSize: number;
}

export interface MessageAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface MessageThreadItem {
  id: string;
  conversationId: string;
  parentMessageId: string | null;
  subject: string;
  bodyHtml: string;
  bodyText: string;
  status: MessageStatus;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  targets: null;
  recipients: MessageRecipient[];
  attachments: MessageAttachment[];
  sender: MessageSender;
  readAt: string | null;
  isStarred: boolean;
}

export interface MessageDetailResponse {
  message: MessageThreadItem;
  thread: MessageThreadItem[];
}

function queryString(params: MailboxParams): string {
  const query = new URLSearchParams({
    box: params.box,
    page: String(params.page),
    pageSize: String(params.pageSize),
  });
  if (params.q?.trim()) query.set('q', params.q.trim());
  return `?${query.toString()}`;
}

export function listMailbox(params: MailboxParams): Promise<MailboxResponse> {
  return apiRequest<MailboxResponse>(`/messages${queryString(params)}`);
}

export function getMessage(id: string): Promise<MessageDetailResponse> {
  return apiRequest<MessageDetailResponse>(`/messages/${encodeURIComponent(id)}`);
}

export function setMessageStarred(id: string, isStarred: boolean): Promise<void> {
  return apiRequest<void>(`/messages/${encodeURIComponent(id)}/star`, {
    method: 'PATCH',
    json: { isStarred },
  });
}

export function moveMessageToTrash(id: string): Promise<void> {
  return apiRequest<void>(`/messages/${encodeURIComponent(id)}/trash`, { method: 'POST' });
}

export function restoreMessage(id: string): Promise<void> {
  return apiRequest<void>(`/messages/${encodeURIComponent(id)}/restore`, { method: 'POST' });
}

/** Supprime définitivement la copie personnelle d'un message placé dans la corbeille. */
export function permanentlyDeleteMessage(id: string): Promise<void> {
  return apiRequest<void>(`/messages/${encodeURIComponent(id)}/trash`, { method: 'DELETE' });
}

/** Télécharge une pièce jointe accessible dans une conversation. */
export function downloadMessageAttachment(messageId: string, attachmentId: string): Promise<Blob> {
  return apiRequestBlob(`/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`);
}

/** Supprime une pièce jointe tant que le message est encore un brouillon. */
export function removeMessageAttachment(messageId: string, attachmentId: string): Promise<void> {
  return apiRequest<void>(`/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`, { method: 'DELETE' });
}
