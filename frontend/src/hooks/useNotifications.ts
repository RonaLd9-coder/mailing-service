import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { listNotifications, markAllNotificationsRead, markNotificationRead } from '../api/notifications';
export const notificationKey = ['notifications'] as const;
export function useNotifications() { return useQuery({ queryKey: notificationKey, queryFn: () => listNotifications(), refetchInterval: 30000 }); }
export function useMarkNotificationRead() { const client = useQueryClient(); return useMutation({ mutationFn: markNotificationRead, onSuccess: () => client.invalidateQueries({ queryKey: notificationKey }) }); }
export function useMarkAllNotificationsRead() { const client = useQueryClient(); return useMutation({ mutationFn: markAllNotificationsRead, onSuccess: () => client.invalidateQueries({ queryKey: notificationKey }) }); }
