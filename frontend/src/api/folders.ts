import { apiRequest } from './client';
import type { MailboxResponse } from './messages';

export interface FolderDto {
  id: string;
  name: string;
  messageCount: number;
}

export interface FolderMessagesParams {
  folderId: string;
  page: number;
  pageSize: number;
}

export async function listFolders(): Promise<FolderDto[]> {
  return (await apiRequest<{ folders: FolderDto[] }>('/folders')).folders;
}

export async function createFolder(name: string): Promise<FolderDto> {
  return (await apiRequest<{ folder: FolderDto }>('/folders', {
    method: 'POST',
    json: { name },
  })).folder;
}

export async function renameFolder(id: string, name: string): Promise<FolderDto> {
  return (await apiRequest<{ folder: FolderDto }>(`/folders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    json: { name },
  })).folder;
}

export async function deleteFolder(id: string): Promise<void> {
  await apiRequest<void>(`/folders/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function listFolderMessages(params: FolderMessagesParams): Promise<MailboxResponse> {
  const query = new URLSearchParams({ page: String(params.page), pageSize: String(params.pageSize) });
  return apiRequest<MailboxResponse>(`/folders/${encodeURIComponent(params.folderId)}/messages?${query.toString()}`);
}

export function moveMessageToFolder(messageId: string, folderId: string | null): Promise<void> {
  return apiRequest<void>(`/folders/messages/${encodeURIComponent(messageId)}/folder`, {
    method: 'PATCH',
    json: { folderId },
  });
}
