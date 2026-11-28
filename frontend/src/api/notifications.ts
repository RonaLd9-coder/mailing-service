import { apiRequest } from './client';
export interface NotificationDto { id: string; type: string; title: string; body: string | null; data: unknown; readAt: string | null; createdAt: string; }
export interface NotificationPage { items: NotificationDto[]; total: number; unread: number; }
export function listNotifications(page = 1): Promise<NotificationPage> { return apiRequest(`/notifications?page=${page}&pageSize=20`); }
export function markNotificationRead(id: string): Promise<void> { return apiRequest(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }); }
export function markAllNotificationsRead(): Promise<{ updated: number }> { return apiRequest('/notifications/read-all', { method: 'POST' }); }
