import { useEffect, useState } from 'react';
import { ActionIcon, Badge, Button, Card, Group, Modal, Select, Stack, Switch, Table, Text, TextInput, Tooltip } from '@mantine/core';
import { IconEdit, IconPlus, IconTrash } from '@tabler/icons-react';
import type { FilterRule, FilterRuleKind } from '../api/filterRules';
import { ErrorState } from '../components/common/ErrorState';
import { FullPageLoader } from '../components/common/FullPageLoader';
import { PageHeader } from '../components/common/PageHeader';
import { useCreateFilterRule, useDeleteFilterRule, useFilterRules, useUpdateFilterRule } from '../hooks/useFilterRules';
import { notifyError, notifySuccess } from '../utils/notify';

export function FilterRulesPage() {
  const query = useFilterRules();
  const create = useCreateFilterRule();
  const remove = useDeleteFilterRule();
  const [opened, setOpened] = useState(false);
  const [editing, setEditing] = useState<FilterRule | null>(null);
  const [pattern, setPattern] = useState('');
  const [kind, setKind] = useState<FilterRuleKind>('WORD');
  const [isActive, setIsActive] = useState(true);
  const update = useUpdateFilterRule(editing?.id ?? '');
  const reset = () => { setPattern(''); setKind('WORD'); setIsActive(true); setEditing(null); };
  const openCreate = () => { reset(); setOpened(true); };
  const openEdit = (rule: FilterRule) => { setEditing(rule); setPattern(rule.pattern); setKind(rule.kind); setIsActive(rule.isActive); setOpened(true); };
  const save = () => {
    const input = { pattern: pattern.trim(), kind, isActive };
    if (!input.pattern) return;
    if (editing) update.mutate(input, { onSuccess: () => { notifySuccess('Règle modifiée.'); setOpened(false); reset(); }, onError: notifyError });
    else create.mutate(input, { onSuccess: () => { notifySuccess('Règle créée.'); setOpened(false); reset(); }, onError: notifyError });
  };
  const confirmDelete = (rule: FilterRule) => {
    if (!window.confirm(`Supprimer la règle « ${rule.pattern} » ?`)) return;
    remove.mutate(rule.id, { onSuccess: () => notifySuccess('Règle supprimée.'), onError: notifyError });
  };
  useEffect(() => { if (!opened) reset(); }, [opened]);
  return (
    <Stack gap="lg">
      <PageHeader title="Filtres automatiques" description="Gérez les mots interdits et expressions régulières appliqués aux messages avant leur validation ou leur envoi." actions={<Button leftSection={<IconPlus size={16} />} onClick={openCreate}>Ajouter une règle</Button>} />
      {query.isPending && <FullPageLoader label="Chargement des règles…" />}
      {query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}
      {query.data && <Card withBorder>
        {query.data.items.length === 0 ? <Text c="dimmed" ta="center" py="lg">Aucune règle configurée. Les contrôles automatiques généraux restent actifs.</Text> :
          <Table.ScrollContainer minWidth={620}><Table verticalSpacing="sm"><Table.Thead><Table.Tr><Table.Th>Motif</Table.Th><Table.Th>Type</Table.Th><Table.Th>État</Table.Th><Table.Th>Date de création</Table.Th><Table.Th /></Table.Tr></Table.Thead><Table.Tbody>
            {query.data.items.map((rule) => <Table.Tr key={rule.id}><Table.Td><Text fw={600} style={{ overflowWrap: 'anywhere' }}>{rule.pattern}</Text></Table.Td><Table.Td>{rule.kind === 'WORD' ? 'Mot' : 'Expression régulière'}</Table.Td><Table.Td><Badge color={rule.isActive ? 'green' : 'gray'}>{rule.isActive ? 'Active' : 'Désactivée'}</Badge></Table.Td><Table.Td>{new Date(rule.createdAt).toLocaleDateString('fr-FR')}</Table.Td><Table.Td><Group gap={4} wrap="nowrap"><Tooltip label="Modifier"><ActionIcon variant="subtle" aria-label={`Modifier ${rule.pattern}`} onClick={() => openEdit(rule)}><IconEdit size={16} /></ActionIcon></Tooltip><Tooltip label="Supprimer"><ActionIcon color="red" variant="subtle" aria-label={`Supprimer ${rule.pattern}`} onClick={() => confirmDelete(rule)}><IconTrash size={16} /></ActionIcon></Tooltip></Group></Table.Td></Table.Tr>)}
          </Table.Tbody></Table></Table.ScrollContainer>}
      </Card>}
      <Modal opened={opened} onClose={() => setOpened(false)} title={editing ? 'Modifier une règle' : 'Nouvelle règle'} centered>
        <Stack><TextInput label="Motif" description={kind === 'WORD' ? 'Le mot sera recherché comme un mot entier.' : 'Expression régulière compatible JavaScript (insensible à la casse).'} value={pattern} onChange={(event) => setPattern(event.currentTarget.value)} maxLength={200} required autoFocus /><Select label="Type de règle" value={kind} onChange={(value) => setKind((value ?? 'WORD') as FilterRuleKind)} data={[{ value: 'WORD', label: 'Mot interdit' }, { value: 'REGEX', label: 'Expression régulière' }]} /><Switch label="Règle active" checked={isActive} onChange={(event) => setIsActive(event.currentTarget.checked)} /><Group justify="flex-end"><Button variant="default" onClick={() => setOpened(false)}>Annuler</Button><Button onClick={save} loading={create.isPending || update.isPending} disabled={!pattern.trim()}>Enregistrer</Button></Group></Stack>
      </Modal>
    </Stack>
  );
}
