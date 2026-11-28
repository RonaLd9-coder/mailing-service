import { apiRequest } from './client';
import type { ImportResult, Page, RoleCode, UserDto, UserStatus } from './types';

export interface ListUsersParams {
  q?: string;
  status?: UserStatus;
  role?: RoleCode;
  page: number;
  pageSize: number;
}

function toQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export function listUsers(params: ListUsersParams): Promise<Page<UserDto>> {
  return apiRequest<Page<UserDto>>(`/users${toQuery({ ...params })}`);
}

export async function getUser(id: string): Promise<UserDto> {
  return (await apiRequest<{ user: UserDto }>(`/users/${id}`)).user;
}

export interface CreateUserInput {
  email: string;
  firstName: string;
  lastName: string;
  roles: RoleCode[];
  sendInvitation: boolean;
}

export function createUser(input: CreateUserInput): Promise<{ user: UserDto; invitationQueued: boolean }> {
  return apiRequest('/users', { method: 'POST', json: input });
}

export function updateUser(
  id: string,
  changes: { email?: string; firstName?: string; lastName?: string },
): Promise<{ user: UserDto; invitationQueued: boolean }> {
  return apiRequest(`/users/${id}`, { method: 'PATCH', json: changes });
}

export async function disableUser(id: string): Promise<UserDto> {
  return (await apiRequest<{ user: UserDto }>(`/users/${id}/disable`, { method: 'POST' })).user;
}

export async function enableUser(id: string): Promise<UserDto> {
  return (await apiRequest<{ user: UserDto }>(`/users/${id}/enable`, { method: 'POST' })).user;
}

export function sendInvitation(id: string): Promise<{ invitationExpiresAt: string }> {
  return apiRequest(`/users/${id}/invitation`, { method: 'POST' });
}

export interface ImportOptions {
  file: File;
  dryRun: boolean;
  sendInvitations: boolean;
  defaultRole?: RoleCode;
}

export function importUsers(options: ImportOptions): Promise<ImportResult> {
  const form = new FormData();
  form.append('file', options.file);
  return apiRequest<ImportResult>(
    `/users/import${toQuery({
      dryRun: String(options.dryRun),
      sendInvitations: String(options.sendInvitations),
      defaultRole: options.defaultRole,
    })}`,
    { method: 'POST', form },
  );
}

export async function addUserRole(id: string, role: RoleCode): Promise<UserDto> {
  return (await apiRequest<{ user: UserDto }>(`/users/${id}/roles`, { method: 'POST', json: { role } })).user;
}

export async function removeUserRole(id: string, role: RoleCode): Promise<UserDto> {
  return (await apiRequest<{ user: UserDto }>(`/users/${id}/roles/${role}`, { method: 'DELETE' })).user;
}

export async function addUserTag(id: string, tagId: string): Promise<UserDto> {
  return (await apiRequest<{ user: UserDto }>(`/users/${id}/tags`, { method: 'POST', json: { tagId } })).user;
}

export async function removeUserTag(id: string, tagId: string): Promise<UserDto> {
  return (await apiRequest<{ user: UserDto }>(`/users/${id}/tags/${tagId}`, { method: 'DELETE' })).user;
}
