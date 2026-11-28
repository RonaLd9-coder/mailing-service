import {
  ActionIcon, Anchor, Badge, Button, Card, Center, Group, Menu, Modal, Pagination,
  SegmentedControl, Stack, Table, Text, TextInput, Tooltip,
} from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import {
  IconArchive, IconFolder, IconFolderPlus, IconInbox, IconPencil, IconRefresh,
  IconSearch, IconSend, IconStar, IconStarFilled, IconTrash, IconFileText,
  IconDotsVertical,
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { MailboxBox, MessageStatus, MessageSummary } from '../api/messages';
import type { FolderDto } from '../api/folders';
import { ErrorState } from '../components/common/ErrorState';
import { FullPageLoader } from '../components/common/FullPageLoader';
import { PageHeader } from '../components/common/PageHeader';
import {
  useCreateFolder, useDeleteFolder, useFolderMessages, useFolders,
  useMoveMessageToFolder, useRenameFolder,
} from '../hooks/useFolders';
import {
  useMailbox, useMoveMessageToTrash, usePermanentlyDeleteMessage, useRestoreMessage, useSetMessageStarred,
} from '../hooks/useMessages';
import { useSession } from '../hooks/useSession';
import { errorMessage } from '../utils/errors';
import { formatDateTime, fullName } from '../utils/format';

const PAGE_SIZE = 20;
const BOXES: { value: MailboxBox; label: string }[] = [
  { value: 'INBOX', label: 'Réception' },
  { value: 'SENT', label: 'Envoyés' },
  { value: 'DRAFTS', label: 'Brouillons' },
  { value: 'STARRED', label: 'Favoris' },
  { value: 'TRASH', label: 'Corbeille' },
];
const STATUS_LABELS: Record<MessageStatus, string> = {
  DRAFT: 'Brouillon', PENDING_VALIDATION: 'En validation',
  CHANGES_REQUESTED: 'Modification demandée', REJECTED: 'Rejeté',
  EXPIRED: 'Expiré', PENDING_QUOTA: 'En attente de quota',
  SENDING: 'En cours d’envoi', SENT: 'Envoyé', FAILED: 'Échec',
};

function correspondent(message: MessageSummary, box: MailboxBox, actorId?: string, isFolder = false): string {
  if (box === 'SENT' || box === 'DRAFTS' || (box === 'STARRED' && message.sender.id === actorId) || (isFolder && message.sender.id === actorId)) {
    if (message.recipients.length === 0) return 'Aucun destinataire';
    return message.recipients.map((r) => `${r.firstName} ${r.lastName}`).join(', ');
  }
  return fullName(message.sender);
}

function Status({ status }: { status: MessageStatus }) {
  const color = status === 'SENT' ? 'green' : status === 'FAILED' || status === 'REJECTED' ? 'red' : status === 'SENDING' ? 'blue' : 'gray';
  return <Badge color={color} variant="light">{STATUS_LABELS[status]}</Badge>;
}

export function MailboxPage() {
  const session = useSession();
  const [box, setBox] = useState<MailboxBox>('INBOX');
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch] = useDebouncedValue(search.trim(), 300);
  const [page, setPage] = useState(1);
  const [createOpened, setCreateOpened] = useState(false);
  const [renameOpened, setRenameOpened] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [editingFolder, setEditingFolder] = useState<FolderDto | null>(null);
  const [messageToDelete, setMessageToDelete] = useState<MessageSummary | null>(null);

  const folders = useFolders();
  const mailbox = useMailbox({ box, q: debouncedSearch || undefined, page, pageSize: PAGE_SIZE });
  const folderMessages = useFolderMessages({ folderId: selectedFolderId ?? '', page, pageSize: PAGE_SIZE }, Boolean(selectedFolderId));
  const activeQuery = selectedFolderId ? folderMessages : mailbox;
  const star = useSetMessageStarred();
  const trash = useMoveMessageToTrash();
  const restore = useRestoreMessage();
  const permanentlyDelete = usePermanentlyDeleteMessage();
  const createFolder = useCreateFolder();
  const renameFolder = useRenameFolder(editingFolder?.id ?? '');
  const deleteFolder = useDeleteFolder();
  const moveFolder = useMoveMessageToFolder();

  const fail = (error: unknown) => notifications.show({
    title: 'Opération impossible', message: errorMessage(error), color: 'red',
  });

  const selectBox = (value: string) => {
    setBox(value as MailboxBox);
    setSelectedFolderId(null);
    setPage(1);
  };

  const selectFolder = (folderId: string) => {
    setSelectedFolderId(folderId);
    setSearch('');
    setPage(1);
  };

  const submitCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = folderName.trim();
    if (!name) return;
    createFolder.mutate(name, {
      onSuccess: () => {
        setFolderName('');
        setCreateOpened(false);
        notifications.show({ title: 'Dossier créé', message: `Le dossier « ${name} » est prêt.`, color: 'green' });
      },
      onError: fail,
    });
  };

  const openRename = (folder: FolderDto) => {
    setEditingFolder(folder);
    setFolderName(folder.name);
    setRenameOpened(true);
  };

  const submitRename = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = folderName.trim();
    if (!name || !editingFolder) return;
    renameFolder.mutate(name, {
      onSuccess: () => {
        setRenameOpened(false);
        setEditingFolder(null);
        setFolderName('');
        notifications.show({ title: 'Dossier renommé', message: `Nouveau nom : ${name}.`, color: 'green' });
      },
      onError: fail,
    });
  };

  const removeFolder = (folder: FolderDto) => {
    deleteFolder.mutate(folder.id, {
      onSuccess: () => {
        if (selectedFolderId === folder.id) setSelectedFolderId(null);
        notifications.show({ title: 'Dossier supprimé', message: `« ${folder.name} » a été supprimé.`, color: 'green' });
      },
      onError: fail,
    });
  };

  const currentBoxForDisplay: MailboxBox = selectedFolderId ? 'INBOX' : box;
  const currentFolder = folders.data?.find((folder) => folder.id === selectedFolderId);

  return (
    <Stack gap="lg">
      <PageHeader title="Messagerie" description="Vos échanges au sein de l’université." actions={<Button component={Link} to="/messages/nouveau" leftSection={<IconSend size={16} />}>Nouveau message</Button>} />
      <Card withBorder>
        <Stack gap="md">
          <Group justify="space-between" align="center" wrap="wrap">
            <SegmentedControl value={selectedFolderId ? '' : box} onChange={selectBox} data={BOXES} />
            <Tooltip label="Actualiser">
              <ActionIcon variant="light" size="lg" aria-label="Actualiser les messages" onClick={() => void activeQuery.refetch()}>
                <IconRefresh size={18} />
              </ActionIcon>
            </Tooltip>
          </Group>

          <Stack gap="xs">
            <Group justify="space-between" align="center">
              <Text size="sm" fw={600}>Mes dossiers</Text>
              <Button size="xs" variant="light" leftSection={<IconFolderPlus size={15} />} onClick={() => { setFolderName(''); setCreateOpened(true); }}>
                Créer un dossier
              </Button>
            </Group>
            {folders.isPending && <Text size="xs" c="dimmed">Chargement des dossiers…</Text>}
            {folders.isError && <ErrorState error={folders.error} onRetry={() => void folders.refetch()} />}
            {folders.data && folders.data.length === 0 && <Text size="xs" c="dimmed">Aucun dossier personnel pour le moment.</Text>}
            {folders.data && folders.data.length > 0 && (
              <Group gap="xs" wrap="wrap">
                {folders.data.map((folder) => (
                  <Group key={folder.id} gap={4} wrap="nowrap">
                    <Button
                      size="xs"
                      variant={selectedFolderId === folder.id ? 'filled' : 'default'}
                      color={selectedFolderId === folder.id ? 'blue' : 'gray'}
                      leftSection={<IconFolder size={14} />}
                      onClick={() => selectFolder(folder.id)}
                    >
                      {folder.name} ({folder.messageCount})
                    </Button>
                    <Menu position="bottom-end" withinPortal>
                      <Menu.Target>
                        <ActionIcon size="sm" variant="subtle" aria-label={`Gérer le dossier ${folder.name}`}>
                          <IconDotsVertical size={15} />
                        </ActionIcon>
                      </Menu.Target>
                      <Menu.Dropdown>
                        <Menu.Item leftSection={<IconPencil size={14} />} onClick={() => openRename(folder)}>Renommer</Menu.Item>
                        <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={() => removeFolder(folder)}>Supprimer</Menu.Item>
                      </Menu.Dropdown>
                    </Menu>
                  </Group>
                ))}
              </Group>
            )}
          </Stack>

          <TextInput
            placeholder={selectedFolderId ? 'La recherche est disponible dans les boîtes principales.' : 'Rechercher dans vos messages…'}
            leftSection={<IconSearch size={17} />}
            value={search}
            onChange={(event) => { setSearch(event.currentTarget.value); setPage(1); }}
            maxLength={100}
            disabled={Boolean(selectedFolderId)}
          />

          {activeQuery.isPending && <FullPageLoader label="Chargement des messages…" />}
          {activeQuery.isError && <ErrorState error={activeQuery.error} onRetry={() => void activeQuery.refetch()} />}
          {activeQuery.data && activeQuery.data.items.length === 0 && (
            <Center py="xl">
              <Stack align="center" gap="xs">
                {selectedFolderId ? <IconFolder size={38} color="gray" /> : box === 'INBOX' ? <IconInbox size={38} color="gray" /> : box === 'SENT' ? <IconSend size={38} color="gray" /> : box === 'DRAFTS' ? <IconFileText size={38} color="gray" /> : box === 'STARRED' ? <IconStar size={38} color="gray" /> : <IconTrash size={38} color="gray" />}
                <Text fw={600}>Aucun message</Text>
                <Text size="sm" c="dimmed">{search ? 'Aucun résultat pour cette recherche.' : selectedFolderId ? 'Ce dossier ne contient aucun message.' : 'Cette boîte est vide.'}</Text>
              </Stack>
            </Center>
          )}
          {activeQuery.data && activeQuery.data.items.length > 0 && (
            <Table.ScrollContainer minWidth={720}>
              <Table highlightOnHover verticalSpacing="sm">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th w={48}>Favori</Table.Th>
                    <Table.Th>Correspondant</Table.Th>
                    <Table.Th>Objet / aperçu</Table.Th>
                    <Table.Th>Statut</Table.Th>
                    <Table.Th>Date</Table.Th>
                    <Table.Th w={90}>Action</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {activeQuery.data.items.map((message) => (
                    <Table.Tr key={message.id}>
                      <Table.Td>
                        {currentBoxForDisplay !== 'TRASH' && (
                          <Tooltip label={message.isStarred ? 'Retirer des favoris' : 'Ajouter aux favoris'}>
                            <ActionIcon
                              variant="subtle" color={message.isStarred ? 'yellow' : 'gray'}
                              aria-label={message.isStarred ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                              loading={star.isPending && star.variables?.id === message.id}
                              onClick={() => star.mutate({ id: message.id, isStarred: !message.isStarred }, { onError: fail })}
                            >
                              {message.isStarred ? <IconStarFilled size={18} /> : <IconStar size={18} />}
                            </ActionIcon>
                          </Tooltip>
                        )}
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" fw={(currentBoxForDisplay === 'INBOX' || currentBoxForDisplay === 'STARRED') && !message.readAt ? 700 : 400} lineClamp={1}>
                          {correspondent(message, currentBoxForDisplay, session.user?.id, Boolean(selectedFolderId))}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Stack gap={2}>
                          <Anchor component={Link} to={`/messages/${message.id}`} c="dark" underline="never" size="sm" fw={(currentBoxForDisplay === 'INBOX' || currentBoxForDisplay === 'STARRED') && !message.readAt ? 700 : 400}>
                            {message.subject || '(Sans objet)'}
                          </Anchor>
                          <Text size="xs" c="dimmed" lineClamp={1}>{message.bodyPreview}</Text>
                        </Stack>
                      </Table.Td>
                      <Table.Td><Status status={message.status} /></Table.Td>
                      <Table.Td><Text size="xs" c="dimmed">{formatDateTime(message.sentAt ?? message.createdAt)}</Text></Table.Td>
                      <Table.Td>
                        {currentBoxForDisplay === 'TRASH' ? (
                          <Group gap={4} wrap="nowrap">
                            <Tooltip label="Restaurer">
                              <ActionIcon color="green" variant="light" aria-label="Restaurer le message" loading={restore.isPending && restore.variables === message.id} onClick={() => restore.mutate(message.id, { onError: fail })}>
                                <IconRefresh size={17} />
                              </ActionIcon>
                            </Tooltip>
                            <Tooltip label="Supprimer définitivement">
                              <ActionIcon color="red" variant="light" aria-label="Supprimer définitivement le message" onClick={() => setMessageToDelete(message)}>
                                <IconTrash size={17} />
                              </ActionIcon>
                            </Tooltip>
                          </Group>
                        ) : currentBoxForDisplay !== 'DRAFTS' && (
                          <Group gap={2} wrap="nowrap">
                            <Menu position="bottom-end" withinPortal>
                              <Menu.Target>
                                <ActionIcon variant="subtle" color="blue" aria-label="Déplacer vers un dossier" loading={moveFolder.isPending && moveFolder.variables?.messageId === message.id}>
                                  <IconArchive size={17} />
                                </ActionIcon>
                              </Menu.Target>
                              <Menu.Dropdown>
                                <Menu.Label>Déplacer vers</Menu.Label>
                                {folders.data?.map((folder) => (
                                  <Menu.Item key={folder.id} leftSection={<IconFolder size={14} />} onClick={() => moveFolder.mutate({ messageId: message.id, folderId: folder.id }, { onError: fail })}>
                                    {folder.name}
                                  </Menu.Item>
                                ))}
                                {selectedFolderId && <Menu.Item leftSection={<IconFolder size={14} />} onClick={() => moveFolder.mutate({ messageId: message.id, folderId: null }, { onError: fail })}>Retirer de ce dossier</Menu.Item>}
                                {(!folders.data || folders.data.length === 0) && !selectedFolderId && <Menu.Item disabled>Créez d’abord un dossier</Menu.Item>}
                              </Menu.Dropdown>
                            </Menu>
                            <Tooltip label="Mettre à la corbeille">
                              <ActionIcon color="red" variant="subtle" aria-label="Mettre à la corbeille" loading={trash.isPending && trash.variables === message.id} onClick={() => trash.mutate(message.id, { onError: fail })}>
                                <IconTrash size={17} />
                              </ActionIcon>
                            </Tooltip>
                          </Group>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
          {activeQuery.data && activeQuery.data.total > 0 && (
            <Group justify="space-between">
              <Text size="sm" c="dimmed">{activeQuery.data.total} message(s){currentFolder ? ` dans « ${currentFolder.name} »` : ''}</Text>
              <Pagination value={page} onChange={setPage} total={Math.max(1, Math.ceil(activeQuery.data.total / PAGE_SIZE))} />
            </Group>
          )}
        </Stack>
      </Card>

      <Modal opened={Boolean(messageToDelete)} onClose={() => setMessageToDelete(null)} title="Suppression définitive" centered>
        <Stack gap="md">
          <Text size="sm">
            Voulez-vous supprimer définitivement « {messageToDelete?.subject ?? ''} » de votre boîte ? Cette action est irréversible.
            Les autres participants conserveront leur propre copie.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setMessageToDelete(null)}>Annuler</Button>
            <Button
              color="red"
              loading={permanentlyDelete.isPending}
              onClick={() => {
                if (!messageToDelete) return;
                permanentlyDelete.mutate(messageToDelete.id, {
                  onSuccess: () => {
                    notifications.show({ title: 'Copie supprimée', message: 'Votre copie a été supprimée définitivement.', color: 'green' });
                    setMessageToDelete(null);
                  },
                  onError: fail,
                });
              }}
            >
              Supprimer définitivement
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal opened={createOpened} onClose={() => setCreateOpened(false)} title="Créer un dossier" centered>
        <form onSubmit={submitCreate}>
          <Stack>
            <TextInput label="Nom du dossier" placeholder="Ex. Projets" value={folderName} onChange={(event) => setFolderName(event.currentTarget.value)} maxLength={60} required autoFocus />
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setCreateOpened(false)}>Annuler</Button>
              <Button type="submit" loading={createFolder.isPending} disabled={!folderName.trim()}>Créer</Button>
            </Group>
          </Stack>
        </form>
      </Modal>

      <Modal opened={renameOpened} onClose={() => setRenameOpened(false)} title="Renommer le dossier" centered>
        <form onSubmit={submitRename}>
          <Stack>
            <TextInput label="Nouveau nom" value={folderName} onChange={(event) => setFolderName(event.currentTarget.value)} maxLength={60} required autoFocus />
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setRenameOpened(false)}>Annuler</Button>
              <Button type="submit" loading={renameFolder.isPending} disabled={!folderName.trim()}>Enregistrer</Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </Stack>
  );
}
