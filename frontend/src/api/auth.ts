import { apiRequest } from './client';
import type { InvitationInfo, SessionResponse } from './types';

export function login(email: string, password: string): Promise<SessionResponse> {
  return apiRequest<SessionResponse>('/auth/login', { method: 'POST', json: { email, password }, auth: false });
}

export function logout(): Promise<void> {
  return apiRequest<void>('/auth/logout', { method: 'POST', auth: false });
}

export async function fetchInvitation(token: string): Promise<InvitationInfo> {
  const response = await apiRequest<{ invitation: InvitationInfo }>(`/auth/invitations/${encodeURIComponent(token)}`, {
    auth: false,
  });
  return response.invitation;
}

export function activateAccount(token: string, password: string): Promise<SessionResponse> {
  return apiRequest<SessionResponse>('/auth/activate', { method: 'POST', json: { token, password }, auth: false });
}
