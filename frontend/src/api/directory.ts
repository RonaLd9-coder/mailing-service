import { apiRequest } from './client';

export interface DirectoryUser {
  id: string;
  firstName: string;
  lastName: string;
  roles: string[];
  tags: Array<{ id: string; name: string }>;
}

export interface DirectoryGroup {
  id: string;
  name: string;
  description: string | null;
  roleCode: string;
  memberCount: number;
}

export interface RecipientTarget {
  userId?: string;
  tagId?: string;
}

export interface RecipientPreview {
  recipients: Array<{
    userId: string;
    firstName: string;
    lastName: string;
    type: 'TO' | 'CC' | 'BCC';
    viaTag: { id: string; name: string } | null;
  }>;
  groups: Array<{ tagId: string; name: string; count: number }>;
  total: number;
}

export function searchDirectoryUsers(q: string): Promise<{ users: DirectoryUser[] }> {
  const params = new URLSearchParams({ limit: '20' });
  if (q.trim()) params.set('q', q.trim());
  return apiRequest<{ users: DirectoryUser[] }>(`/directory/users?${params.toString()}`);
}

export function listDirectoryGroups(): Promise<{ groups: DirectoryGroup[] }> {
  return apiRequest<{ groups: DirectoryGroup[] }>('/directory/groups');
}

export function resolveRecipients(input: {
  to: RecipientTarget[];
  cc: RecipientTarget[];
  bcc: RecipientTarget[];
}): Promise<RecipientPreview> {
  return apiRequest<RecipientPreview>('/directory/resolve', { method: 'POST', json: input });
}
