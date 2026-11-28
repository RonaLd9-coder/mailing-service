import { useEffect } from 'react';
import { ActionIcon, Badge, Button, Group, Menu, ScrollArea, Stack, Text, Tooltip } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconBell } from '@tabler/icons-react';
import { io, type Socket } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';
import { useNotifications, useMarkAllNotificationsRead, useMarkNotificationRead, notificationKey } from '../../hooks/useNotifications';
import { useSession } from '../../hooks/useSession';

export function NotificationBell() {
  const query = useNotifications();
  const readOne = useMarkNotificationRead();
  const readAll = useMarkAllNotificationsRead();
  const client = useQueryClient();
  const { accessToken } = useSession();
  const unread = query.data?.unread ?? 0;

  useEffect(() => {
    if (!accessToken) return;
    const socket: Socket = io({ path: '/socket.io', auth: { token: accessToken }, transports: ['websocket', 'polling'] });
    socket.on('notification:new', (item: { title?: string; body?: string }) => {
      void client.invalidateQueries({ queryKey: notificationKey });
      notifications.show({ title: item.title ?? 'Nouvelle notification', message: item.body ?? '', autoClose: 5000 });
    });
    return () => { socket.disconnect(); };
  }, [client, accessToken]);

  return (
    <Menu position="bottom-end" width={340} shadow="md" withinPortal>
      <Menu.Target>
        <Tooltip label="Notifications">
          <ActionIcon variant="subtle" size="lg" aria-label="Ouvrir les notifications" style={{ position: 'relative' }}>
            <IconBell size={20} />
            {unread > 0 && <Badge size="xs" circle color="red" style={{ position: 'absolute', top: 0, right: 0 }}>{unread > 9 ? '9+' : unread}</Badge>}
          </ActionIcon>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown>
        <Group justify="space-between" px="xs" py={4}>
          <Text fw={600}>Notifications</Text>
          <Button size="xs" variant="subtle" disabled={!unread || readAll.isPending} onClick={() => readAll.mutate()}>Tout marquer comme lu</Button>
        </Group>
        <Menu.Divider />
        <ScrollArea.Autosize mah={360}>
          <Stack gap={0}>
            {(query.data?.items ?? []).map((item) => (
              <Menu.Item key={item.id} onClick={() => { if (!item.readAt) readOne.mutate(item.id); }}>
                <Stack gap={2}>
                  <Group justify="space-between" wrap="nowrap">
                    <Text size="sm" fw={item.readAt ? 400 : 700}>{item.title}</Text>
                    {!item.readAt && <Badge size="xs" color="blue">Nouveau</Badge>}
                  </Group>
                  {item.body && <Text size="xs" c="dimmed" lineClamp={2}>{item.body}</Text>}
                  <Text size="xs" c="dimmed">{new Date(item.createdAt).toLocaleString('fr-FR')}</Text>
                </Stack>
              </Menu.Item>
            ))}
            {!query.isPending && !query.data?.items.length && <Text size="sm" c="dimmed" p="md">Aucune notification.</Text>}
          </Stack>
        </ScrollArea.Autosize>
      </Menu.Dropdown>
    </Menu>
  );
}
