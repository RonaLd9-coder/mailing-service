import { apiRequest } from './client';
import type { RoleCode, TagDto } from './types';

export async function listTags(role?: RoleCode): Promise<TagDto[]> {
  const query = role ? `?role=${role}` : '';
  return (await apiRequest<{ tags: TagDto[] }>(`/tags${query}`)).tags;
}

export async function createTag(input: {
  name: string;
  description: string | null;
  roleCode: RoleCode;
}): Promise<TagDto> {
  return (await apiRequest<{ tag: TagDto }>('/tags', { method: 'POST', json: input })).tag;
}

export async function updateTag(
  id: string,
  changes: { name?: string; description?: string | null },
): Promise<TagDto> {
  return (await apiRequest<{ tag: TagDto }>(`/tags/${id}`, { method: 'PATCH', json: changes })).tag;
}

export function deleteTag(id: string): Promise<{ removedMemberships: number }> {
  return apiRequest(`/tags/${id}`, { method: 'DELETE' });
}
