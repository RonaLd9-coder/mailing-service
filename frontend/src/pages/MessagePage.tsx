import { ActionIcon, Badge, Button, Card, Divider, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { IconArrowLeft, IconDownload, IconStar, IconStarFilled } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { Link, useParams } from 'react-router-dom';
import { ErrorState } from '../components/common/ErrorState';
import { FullPageLoader } from '../components/common/FullPageLoader';
import { useMessage, useSetMessageStarred } from '../hooks/useMessages';
import { downloadMessageAttachment } from '../api/messages';
import { errorMessage } from '../utils/errors';
import { formatDateTime, fullName } from '../utils/format';
import type { MessageStatus } from '../api/messages';

const LABELS: Record<MessageStatus, string> = {
  DRAFT: 'Brouillon', PENDING_VALIDATION: 'En attente de validation',
  CHANGES_REQUESTED: 'Modification demandée', REJECTED: 'Rejeté', EXPIRED: 'Expiré',
  PENDING_QUOTA: 'En attente de quota', SENDING: 'En cours d’envoi', SENT: 'Envoyé', FAILED: 'Échec',
};

export function MessagePage() {
  const { id = '' } = useParams();
  const query = useMessage(id);
  const star = useSetMessageStarred();

  if (query.isPending) return <FullPageLoader label="Chargement de la conversation…" />;
  if (query.isError) return <ErrorState error={query.error} title="Impossible de charger le message" onRetry={() => void query.refetch()} />;
  if (!query.data) return null;

  const { message, thread } = query.data;
  const downloadAttachment = async (messageId: string, attachmentId: string, fileName: string) => {
    try {
      const blob = await downloadMessageAttachment(messageId, attachmentId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      notifications.show({ title: 'Téléchargement impossible', message: errorMessage(error), color: 'red' });
    }
  };

  const toggleStar = (messageId: string, isStarred: boolean) => {
    star.mutate({ id: messageId, isStarred: !isStarred }, {
      onError: (error) => notifications.show({ title: 'Erreur', message: errorMessage(error), color: 'red' }),
    });
  };

  return (
    <Stack gap="lg">
      <Group justify="space-between" wrap="wrap">
        <Button component={Link} to="/messages" variant="subtle" leftSection={<IconArrowLeft size={17} />}>Retour à la messagerie</Button>
        <Group gap="xs">
          <Badge variant="light" color="blue">{thread.length} message(s) dans ce fil</Badge>
          <Button component={Link} to={`/messages/nouveau?replyTo=${encodeURIComponent(message.id)}`} size="sm">Répondre</Button>
          <Button component={Link} to={`/messages/nouveau?replyTo=${encodeURIComponent(message.id)}&mode=all`} size="sm" variant="light">Répondre à tous</Button>
        </Group>
      </Group>
      <Card withBorder>
        <Title order={3}>{message.subject || '(Sans objet)'}</Title>
      </Card>
      {thread.map((item) => (
        <Paper key={item.id} withBorder radius="md" p="lg">
          <Stack gap="md">
            <Group justify="space-between" align="flex-start">
              <Stack gap={3}>
                <Text fw={700}>{fullName(item.sender)}</Text>
                <Text size="xs" c="dimmed">{formatDateTime(item.sentAt ?? item.createdAt)}</Text>
              </Stack>
              <Group gap="xs">
                <Badge color={item.status === 'SENT' ? 'green' : item.status === 'FAILED' || item.status === 'REJECTED' ? 'red' : 'gray'} variant="light">{LABELS[item.status]}</Badge>
                <ActionIcon variant="subtle" color={item.isStarred ? 'yellow' : 'gray'} aria-label={item.isStarred ? 'Retirer des favoris' : 'Ajouter aux favoris'} loading={star.isPending && star.variables?.id === item.id} onClick={() => toggleStar(item.id, item.isStarred)}>
                  {item.isStarred ? <IconStarFilled size={18} /> : <IconStar size={18} />}
                </ActionIcon>
              </Group>
            </Group>
            <Divider />
            <Stack gap={4}>
              <Text size="xs" c="dimmed" fw={700}>DESTINATAIRES VISIBLES</Text>
              {item.recipients.length ? item.recipients.map((recipient) => (
                <Text size="sm" key={`${recipient.userId}-${recipient.type}`}>
                  {recipient.type} : {recipient.firstName} {recipient.lastName}
                  {recipient.readAt !== undefined && (
                    <Text span size="xs" c={recipient.readAt ? 'teal' : 'dimmed'} ml={8}>
                      {recipient.readAt ? `Lu le ${formatDateTime(recipient.readAt)}` : 'Pas encore lu'}
                    </Text>
                  )}
                </Text>
              )) : <Text size="sm" c="dimmed">Aucun destinataire visible.</Text>}
            </Stack>
            <Divider />
            <Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.7 }}>{item.bodyText}</Text>
            {item.attachments.length > 0 && (
              <>
                <Divider />
                <Stack gap="xs">
                  <Text size="sm" fw={700}>Pièces jointes</Text>
                  {item.attachments.map((attachment) => (
                    <Group key={attachment.id} justify="space-between" wrap="nowrap">
                      <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{attachment.fileName} — {(attachment.sizeBytes / 1024 / 1024).toFixed(2)} Mo</Text>
                      <Button size="xs" variant="light" leftSection={<IconDownload size={15} />} onClick={() => void downloadAttachment(item.id, attachment.id, attachment.fileName)}>Télécharger</Button>
                    </Group>
                  ))}
                </Stack>
              </>
            )}
          </Stack>
        </Paper>
      ))}
    </Stack>
  );
}
