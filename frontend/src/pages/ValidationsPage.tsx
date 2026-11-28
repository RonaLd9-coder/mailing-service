import { Badge, Button, Card, Center, Group, Pagination, Stack, Text, Textarea, Title } from '@mantine/core';
import { useState } from 'react';
import { ErrorState } from '../components/common/ErrorState';
import { FullPageLoader } from '../components/common/FullPageLoader';
import { PageHeader } from '../components/common/PageHeader';
import { useDecideValidation, usePendingValidations } from '../hooks/useValidations';
import { formatDateTime, fullName } from '../utils/format';
import { notifyError, notifySuccess } from '../utils/notify';

const PAGE_SIZE = 20;

export function ValidationsPage() {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const query = usePendingValidations(page);
  const decision = useDecideValidation();
  const submit = (id: string, action: 'REJECTED' | 'CHANGES_REQUESTED') => {
    if (!reason.trim()) return;
    decision.mutate({ id, input: { decision: action, reason: reason.trim() } }, {
      onSuccess: () => { notifySuccess(action === 'REJECTED' ? 'Message rejeté.' : 'Modification demandée.'); setSelected(null); setReason(''); },
      onError: notifyError,
    });
  };

  return (
    <Stack gap="lg">
      <PageHeader title="Validation des messages" description="Examinez les messages des élèves ayant passé le filtre automatique. Les demandes sont classées de la plus ancienne à la plus récente." />
      {query.isPending && <FullPageLoader label="Chargement de la file de validation…" />}
      {query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}
      {query.data && query.data.items.length === 0 && <Card><Text c="dimmed" ta="center">Aucun message en attente de validation.</Text></Card>}
      {query.data?.items.map((item) => (
        <Card key={item.id} withBorder>
          <Stack gap="sm">
            <Group justify="space-between" align="flex-start">
              <div><Title order={4}>{item.message.subject}</Title><Text size="sm" c="dimmed">De {fullName(item.message.sender)} · {item.message.sender.email}</Text></div>
              <Badge color="orange" variant="light">En attente</Badge>
            </Group>
            <Text size="xs" c="dimmed">Reçu le {formatDateTime(item.requestedAt)} · Expiration {formatDateTime(item.expiresAt)}</Text>
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{item.message.bodyText}</Text>
            <Text size="sm" fw={600}>Destinataires ({item.message.recipients.length})</Text>
            <Text size="sm">{item.message.recipients.map((r) => `${r.type}: ${fullName(r.recipient)} (${r.recipient.email})`).join(' · ')}</Text>
            {item.message.attachments.length > 0 && <Text size="sm">Pièces jointes : {item.message.attachments.map((a) => a.fileName).join(', ')}</Text>}
            {Array.isArray(item.autoFilterReasons) && item.autoFilterReasons.length > 0 && (
              <Card bg="red.0" p="sm"><Text size="sm" fw={600}>Anomalies du filtre automatique</Text><Text size="sm">{JSON.stringify(item.autoFilterReasons)}</Text></Card>
            )}
            <Group>
              <Button loading={decision.isPending} onClick={() => decision.mutate({ id: item.id, input: { decision: 'APPROVED' } }, { onSuccess: () => notifySuccess('Message approuvé et placé dans la file d’envoi.'), onError: notifyError })}>Approuver</Button>
              <Button color="red" variant="light" onClick={() => { setSelected(selected === item.id ? null : item.id); setReason(''); }}>Rejeter</Button>
              <Button color="orange" variant="light" onClick={() => { setSelected(selected === item.id ? null : item.id); setReason(''); }}>Demander une modification</Button>
            </Group>
            {selected === item.id && (
              <Card withBorder>
                <Stack>
                  <Textarea label="Motif / commentaire obligatoire" value={reason} onChange={(event) => setReason(event.currentTarget.value)} minRows={2} maxLength={1000} />
                  <Group justify="flex-end">
                    <Button variant="default" onClick={() => setSelected(null)}>Annuler</Button>
                    <Button color="red" disabled={!reason.trim()} loading={decision.isPending} onClick={() => submit(item.id, 'REJECTED')}>Confirmer le rejet</Button>
                    <Button color="orange" disabled={!reason.trim()} loading={decision.isPending} onClick={() => submit(item.id, 'CHANGES_REQUESTED')}>Envoyer le commentaire</Button>
                  </Group>
                </Stack>
              </Card>
            )}
          </Stack>
        </Card>
      ))}
      {query.data && query.data.total > PAGE_SIZE && <Center><Pagination total={Math.ceil(query.data.total / PAGE_SIZE)} value={page} onChange={setPage} /></Center>}
    </Stack>
  );
}
