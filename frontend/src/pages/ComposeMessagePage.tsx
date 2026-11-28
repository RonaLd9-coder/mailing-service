import { useEffect, useRef, useState } from 'react';
import { ActionIcon, Alert, Button, Card, FileInput, Group, Loader, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { RichTextEditor } from '@mantine/tiptap';
import { useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import LinkExtension from '@tiptap/extension-link';
import Underline from '@tiptap/extension-underline';
import { IconArrowLeft, IconDeviceFloppy, IconPaperclip, IconSend, IconUpload, IconX } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { getMessage, removeMessageAttachment, type MessageAttachment } from '../api/messages';
import { resolveRecipients } from '../api/directory';
import { RecipientField, type SelectedRecipient } from '../components/messages/RecipientField';
import { PageHeader } from '../components/common/PageHeader';
import { useMyBan } from '../hooks/useBans';
import { useSession } from '../hooks/useSession';
import { errorMessage } from '../utils/errors';

interface DraftView {
  id: string;
  subject: string;
  bodyHtml: string;
  attachments?: MessageAttachment[];
}
interface DraftResponse { draft: DraftView }
interface SendResponse { message: { id: string }; recipientCount: number }
interface ReplySuggestion {
  subject: string;
  to: SelectedRecipient[];
  cc: SelectedRecipient[];
  bcc: SelectedRecipient[];
  skipped: Array<{ userId: string; name: string }>;
}
type Field = 'to' | 'cc' | 'bcc';
const targets = (items: SelectedRecipient[]) => items.map((item) => item.tagId ? { tagId: item.tagId } : { userId: item.userId! });

export function ComposeMessagePage() {
  const [searchParams] = useSearchParams();
  const replyToId = searchParams.get('replyTo');
  const replyMode = searchParams.get('mode') === 'all' ? 'all' : 'reply';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [draftId, setDraftId] = useState<string | null>(null);
  const [subject, setSubject] = useState('');
  const [bodyHtml, setBodyHtml] = useState('<p></p>');
  const [recipients, setRecipients] = useState<Record<Field, SelectedRecipient[]>>({ to: [], cc: [], bcc: [] });
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [attachments, setAttachments] = useState<MessageAttachment[]>([]);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const myBan = useMyBan();
  const { user } = useSession();
  const profileQuery = useQuery({ queryKey: ['me', 'profile'], queryFn: () => apiRequest<{ user: { signature: string | null } }>('/me/profile') });
  const signatureApplied = useRef(false);
  const initialized = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const editor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      LinkExtension.configure({ openOnClick: false, autolink: true, linkOnPaste: true }),
    ],
    content: '<p></p>',
    editorProps: {
      attributes: {
        'aria-label': 'Corps du message',
        class: 'mailing-message-editor',
      },
    },
    onUpdate: ({ editor: currentEditor }) => setBodyHtml(currentEditor.getHTML()),
  });

  useEffect(() => {
    if (replyToId || signatureApplied.current || !editor || !profileQuery.data) return;
    if (editor.getText().trim()) { signatureApplied.current = true; return; }
    const signature = profileQuery.data.user.signature?.trim();
    if (signature) { const safe = signature.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>'); editor.commands.setContent(`<p></p><p>--</p><p>${safe}</p>`); setBodyHtml(editor.getHTML()); }
    signatureApplied.current = true;
  }, [editor, profileQuery.data, replyToId]);

  const replySuggestionQuery = useQuery({
    queryKey: ['messages', 'reply-suggestion', replyToId, replyMode],
    queryFn: () => apiRequest<ReplySuggestion>(`/messages/${encodeURIComponent(replyToId as string)}/reply-suggestion?mode=${replyMode}`),
    enabled: Boolean(replyToId),
  });
  const parentQuery = useQuery({
    queryKey: ['messages', 'detail', replyToId],
    queryFn: () => getMessage(replyToId as string),
    enabled: Boolean(replyToId),
  });

  const createDraft = useMutation({
    mutationFn: () => apiRequest<DraftResponse>('/messages/drafts', {
      method: 'POST',
      json: {
        subject,
        bodyHtml,
        to: targets(recipients.to),
        cc: targets(recipients.cc),
        bcc: targets(recipients.bcc),
        ...(replyToId ? { replyToId } : {}),
      },
    }),
    onSuccess: (response) => {
      setDraftId(response.draft.id);
      setAttachments(response.draft.attachments ?? []);
    },
    onError: (error) => notifications.show({ title: 'Brouillon non créé', message: errorMessage(error), color: 'red' }),
  });

  const updateDraft = useMutation({
    mutationFn: (id: string) => apiRequest<DraftResponse>(`/messages/${encodeURIComponent(id)}`, {
      method: 'PUT',
      json: {
        subject,
        bodyHtml,
        to: targets(recipients.to),
        cc: targets(recipients.cc),
        bcc: targets(recipients.bcc),
      },
    }),
  });

  useEffect(() => {
    if (!replyToId || !replySuggestionQuery.data || initialized.current) return;
    const suggestion = replySuggestionQuery.data;
    setSubject(suggestion.subject);
    setRecipients({ to: suggestion.to, cc: suggestion.cc, bcc: suggestion.bcc });
    setShowCc(suggestion.cc.length > 0);
    setShowBcc(suggestion.bcc.length > 0);
    initialized.current = true;
  }, [replyToId, replySuggestionQuery.data]);

  useEffect(() => {
    if (replyToId && (replySuggestionQuery.isPending || replySuggestionQuery.isError)) return;
    if (!initialized.current && replyToId) return;
    if (!draftId) {
      if (createDraft.isPending || createDraft.isSuccess) return;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => createDraft.mutate(), 350);
      return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
    }
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      setSaving(true);
      updateDraft.mutate(draftId, {
        onSettled: () => setSaving(false),
      });
    }, 800);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [subject, bodyHtml, recipients, draftId, replyToId, replySuggestionQuery.isPending]);

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!draftId) throw new Error('Le brouillon doit être créé avant le téléversement.');
      const form = new FormData();
      files.forEach((file) => form.append('files', file));
      return apiRequest<{ attachments: MessageAttachment[] }>(`/messages/${encodeURIComponent(draftId)}/attachments`, { method: 'POST', form });
    },
    onSuccess: (response) => {
      setAttachments(response.attachments);
      setFiles([]);
      notifications.show({ title: 'Pièces jointes ajoutées', message: `${response.attachments.length} fichier(s) sont enregistrés dans le brouillon.`, color: 'green' });
    },
    onError: (error) => notifications.show({ title: 'Téléversement impossible', message: errorMessage(error), color: 'red' }),
  });

  const removeAttachment = useMutation({
    mutationFn: (attachmentId: string) => {
      if (!draftId) throw new Error('Aucun brouillon actif.');
      return removeMessageAttachment(draftId, attachmentId);
    },
    onSuccess: (_result, attachmentId) => {
      setAttachments((current) => current.filter((attachment) => attachment.id !== attachmentId));
      notifications.show({ title: 'Pièce jointe supprimée', message: 'Le fichier a été retiré du brouillon.', color: 'green' });
    },
    onError: (error) => notifications.show({ title: 'Suppression impossible', message: errorMessage(error), color: 'red' }),
  });

  const sendMessage = async () => {
    if (!draftId) {
      notifications.show({ title: 'Brouillon en cours de création', message: 'Attendez quelques instants puis réessayez.', color: 'yellow' });
      return;
    }
    if (recipients.to.length + recipients.cc.length + recipients.bcc.length === 0) {
      notifications.show({ title: 'Destinataire manquant', message: 'Ajoutez au moins un destinataire.', color: 'red' });
      return;
    }
    if (!editor || !editor.getText().trim()) {
      notifications.show({ title: 'Message vide', message: 'Rédigez votre message avant de l’envoyer.', color: 'red' });
      return;
    }
    setSending(true);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    try {
      if (files.length) {
        await uploadMutation.mutateAsync();
      }
      await updateDraft.mutateAsync(draftId);
      const payload = {
        subject,
        bodyHtml,
        to: targets(recipients.to),
        cc: targets(recipients.cc),
        bcc: targets(recipients.bcc),
        draftId,
      };
      const result = replyToId
        ? await apiRequest<SendResponse>(`/messages/${encodeURIComponent(replyToId)}/reply`, { method: 'POST', json: payload })
        : await apiRequest<SendResponse>('/messages', { method: 'POST', json: payload });
      await queryClient.invalidateQueries({ queryKey: ['messages'] });
      notifications.show({ title: 'Message enregistré', message: `Le message a été pris en compte pour ${result.recipientCount} destinataire(s).`, color: 'green' });
      navigate(`/messages/${result.message.id}`);
    } catch (error) {
      notifications.show({ title: 'Envoi impossible', message: errorMessage(error), color: 'red' });
    } finally {
      setSending(false);
    }
  };

  const addFiles = (selected: File[] | null) => {
    if (!selected) return;
    const total = [...files, ...selected].reduce((sum, file) => sum + file.size, 0) + attachments.reduce((sum, file) => sum + file.sizeBytes, 0);
    if (selected.some((file) => file.size > 10 * 1024 * 1024) || total > 20 * 1024 * 1024) {
      notifications.show({ title: 'Pièces jointes trop volumineuses', message: 'Chaque fichier doit faire 10 Mo maximum et le total 20 Mo maximum.', color: 'red' });
      return;
    }
    setFiles((current) => [...current, ...selected]);
  };

  const preview = useMutation({
    mutationFn: () => resolveRecipients({
      to: targets(recipients.to),
      cc: targets(recipients.cc),
      bcc: targets(recipients.bcc),
    }),
    onSuccess: (data) => notifications.show({ title: 'Destinataires vérifiés', message: `${data.total} destinataire(s) seront concernés.`, color: 'blue' }),
    onError: (error) => notifications.show({ title: 'Destinataires invalides', message: errorMessage(error), color: 'red' }),
  });

  const parentSubject = parentQuery.data?.message.subject;
  const pageTitle = replyToId ? 'Répondre au message' : 'Nouveau message';

  if (replyToId && replySuggestionQuery.isPending) return <Group><Loader size="sm"/><Text>Préparation de la réponse…</Text></Group>;
  if (replyToId && replySuggestionQuery.isError) return <Alert color="red" title="Impossible de préparer la réponse">{errorMessage(replySuggestionQuery.error)}</Alert>;

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="center">
        <Button component={Link} to={replyToId ? `/messages/${replyToId}` : '/messages'} variant="subtle" leftSection={<IconArrowLeft size={17} />}>Retour</Button>
        <Text size="sm" c="dimmed">{saving || createDraft.isPending || updateDraft.isPending ? 'Enregistrement…' : draftId ? 'Brouillon enregistré automatiquement' : 'Initialisation du brouillon…'}</Text>
      </Group>
      <PageHeader title={pageTitle} description={parentSubject ? `Conversation : ${parentSubject}` : 'Écrivez aux membres autorisés de votre université.'} />
      {replySuggestionQuery.data?.skipped.length ? (
        <Alert color="yellow" title="Certains destinataires ne sont plus joignables">
          {replySuggestionQuery.data.skipped.map((item) => item.name).join(', ')} ne seront pas ajoutés à la réponse.
        </Alert>
      ) : null}
      <Card withBorder>
        <Stack gap="md">
          <RecipientField label="À" value={recipients.to} onChange={(value) => setRecipients((current) => ({ ...current, to: value }))} allowGroups={Boolean(user?.roles.some((role) => ['ADMIN', 'ADMINISTRATION', 'PROFESSEUR'].includes(role)))} />
          {showCc && <RecipientField label="Cc" value={recipients.cc} onChange={(value) => setRecipients((current) => ({ ...current, cc: value }))} />}
          {showBcc && <RecipientField label="Cci" value={recipients.bcc} onChange={(value) => setRecipients((current) => ({ ...current, bcc: value }))} />}
          <Group gap="xs">
            {!showCc && <Button size="xs" variant="subtle" onClick={() => setShowCc(true)}>Ajouter Cc</Button>}
            {!showBcc && <Button size="xs" variant="subtle" onClick={() => setShowBcc(true)}>Ajouter Cci</Button>}
          </Group>
          <TextInput label="Objet" placeholder="Objet du message" maxLength={200} value={subject} onChange={(event) => setSubject(event.currentTarget.value)} />
          <Stack gap={6}>
            <Text size="sm" fw={500}>Message</Text>
            <RichTextEditor editor={editor} variant="default">
              <RichTextEditor.Toolbar sticky stickyOffset={64}>
                <RichTextEditor.ControlsGroup>
                  <RichTextEditor.Bold />
                  <RichTextEditor.Italic />
                  <RichTextEditor.Underline />
                  <RichTextEditor.Strikethrough />
                </RichTextEditor.ControlsGroup>
                <RichTextEditor.ControlsGroup>
                  <RichTextEditor.H1 />
                  <RichTextEditor.H2 />
                  <RichTextEditor.Blockquote />
                </RichTextEditor.ControlsGroup>
                <RichTextEditor.ControlsGroup>
                  <RichTextEditor.BulletList />
                  <RichTextEditor.OrderedList />
                </RichTextEditor.ControlsGroup>
                <RichTextEditor.ControlsGroup>
                  <RichTextEditor.Link />
                  <RichTextEditor.Unlink />
                </RichTextEditor.ControlsGroup>
                <RichTextEditor.ControlsGroup>
                  <RichTextEditor.Undo />
                  <RichTextEditor.Redo />
                </RichTextEditor.ControlsGroup>
              </RichTextEditor.Toolbar>
              <RichTextEditor.Content />
            </RichTextEditor>
            <Text size="xs" c="dimmed">La mise en forme est conservée dans le brouillon. Les éléments HTML non autorisés sont retirés par le serveur.</Text>
          </Stack>
          <FileInput label="Pièces jointes" placeholder="Choisir un ou plusieurs fichiers" leftSection={<IconPaperclip size={16} />} multiple clearable value={[]} onChange={addFiles} />
          {files.length > 0 && (
            <Stack gap={4}>
              <Text size="sm" fw={600}>Fichiers en attente de téléversement</Text>
              {files.map((file, index) => (
                <Group key={`${file.name}-${index}`} justify="space-between" wrap="nowrap">
                  <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{file.name} — {(file.size / 1024 / 1024).toFixed(2)} Mo</Text>
                  <Tooltip label="Retirer de la sélection">
                    <ActionIcon aria-label={`Retirer ${file.name}`} variant="subtle" color="red" onClick={() => setFiles((current) => current.filter((_item, itemIndex) => itemIndex !== index))}><IconX size={16} /></ActionIcon>
                  </Tooltip>
                </Group>
              ))}
              <Button size="sm" variant="light" leftSection={<IconUpload size={16} />} loading={uploadMutation.isPending} disabled={!draftId || sending} onClick={() => uploadMutation.mutate()}>Téléverser les fichiers</Button>
            </Stack>
          )}
          {attachments.length > 0 && (
            <Stack gap={4}>
              <Text size="sm" fw={600}>Pièces jointes enregistrées</Text>
              {attachments.map((file) => (
                <Group key={file.id} justify="space-between" wrap="nowrap">
                  <Text size="sm" style={{ overflowWrap: 'anywhere' }}>{file.fileName} — {(file.sizeBytes / 1024 / 1024).toFixed(2)} Mo</Text>
                  <Tooltip label="Supprimer la pièce jointe">
                    <ActionIcon aria-label={`Supprimer ${file.fileName}`} variant="subtle" color="red" loading={removeAttachment.isPending && removeAttachment.variables === file.id} disabled={sending} onClick={() => removeAttachment.mutate(file.id)}><IconX size={16} /></ActionIcon>
                  </Tooltip>
                </Group>
              ))}
            </Stack>
          )}
          <Group justify="space-between" wrap="wrap">
            <Button variant="light" leftSection={<IconDeviceFloppy size={16} />} loading={saving || createDraft.isPending || updateDraft.isPending} disabled={!draftId} onClick={() => { if (draftId) updateDraft.mutate(draftId); }}>Enregistrer le brouillon</Button>
            <Group>
              <Button variant="default" onClick={() => preview.mutate()} loading={preview.isPending}>Vérifier les destinataires</Button>
              <Button leftSection={<IconSend size={16} />} onClick={() => void sendMessage()} loading={sending} disabled={!draftId || Boolean(myBan.data)}>Envoyer</Button>
            </Group>
          </Group>
          <Text size="xs" c="dimmed">Les règles d’envoi, les droits et les limites de destinataires sont contrôlés par le serveur au moment de l’envoi. La copie Cci reste masquée aux autres destinataires.</Text>
        </Stack>
      </Card>
    </Stack>
  );
}
