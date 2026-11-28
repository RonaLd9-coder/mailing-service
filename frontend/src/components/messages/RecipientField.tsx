import { useState } from 'react';
import { ActionIcon, Autocomplete, Badge, Group, Loader, Paper, Stack, Text } from '@mantine/core';
import { IconX } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { searchDirectoryUsers, listDirectoryGroups, type DirectoryUser } from '../../api/directory';

export interface SelectedRecipient {
  userId?: string;
  tagId?: string;
  firstName: string;
  lastName: string;
}
interface Props { label: string; value: SelectedRecipient[]; onChange: (value: SelectedRecipient[]) => void; disabled?: boolean; allowGroups?: boolean; }
export function RecipientField({ label, value, onChange, disabled = false, allowGroups = false }: Props) {
  const [search, setSearch] = useState('');
  const query = useQuery({ queryKey: ['directory', 'users', search.trim()], queryFn: () => searchDirectoryUsers(search), enabled: search.trim().length >= 2, staleTime: 30000 });
  const groups = useQuery({ queryKey: ['directory', 'groups'], queryFn: listDirectoryGroups, enabled: allowGroups, staleTime: 30000 });
  const selected = new Set(value.map((item) => item.userId ?? item.tagId ?? ''));
  const users = (query.data?.users ?? []).filter((user) => !selected.has(user.id));
  const availableGroups = (groups.data?.groups ?? []).filter((group) => !selected.has(group.id));
  const options = [
    ...users.map((user) => ({ value: `user:${user.id}`, label: `${user.firstName} ${user.lastName}` })),
    ...availableGroups.map((group) => ({ value: `group:${group.id}`, label: `Groupe · ${group.name} (${group.memberCount})` })),
  ];
  const addUser = (user: DirectoryUser) => { onChange([...value, { userId: user.id, firstName: user.firstName, lastName: user.lastName }]); setSearch(''); };
  const addGroup = (id: string) => { const group = availableGroups.find((item) => item.id === id); if (group) onChange([...value, { tagId: group.id, firstName: group.name, lastName: `Groupe · ${group.roleCode}` }]); setSearch(''); };
  return <Stack gap={6}><Text size="sm" fw={600}>{label}</Text><Autocomplete aria-label={`Rechercher un destinataire ${label}`} placeholder={allowGroups ? 'Rechercher une personne ou un groupe' : 'Rechercher par prénom ou nom (2 caractères minimum)'} value={search} onChange={setSearch} data={options} onOptionSubmit={(selectedValue) => { const [kind,id] = selectedValue.split(':'); if (kind === 'group' && id) addGroup(id); else if (id) { const user = users.find((item) => item.id === id); if (user) addUser(user); } }} disabled={disabled} rightSection={(query.isFetching || groups.isFetching) ? <Loader size="xs" /> : null} /><Group gap="xs">{query.isError && <Text size="xs" c="red">Impossible de consulter l'annuaire.</Text>}{allowGroups && groups.isError && <Text size="xs" c="red">Les groupes ne sont pas accessibles pour ce compte.</Text>}</Group>{value.length > 0 && <Paper withBorder p="xs" radius="md"><Group gap="xs">{value.map((recipient) => {const key=recipient.userId??recipient.tagId??'';return <Badge key={key} variant="light" size="lg" rightSection={<ActionIcon size="xs" color="blue" variant="transparent" aria-label={`Retirer ${recipient.firstName}`} onClick={() => onChange(value.filter((item) => (item.userId??item.tagId)!==key))} disabled={disabled}><IconX size={12}/></ActionIcon>}>{recipient.tagId ? `${recipient.firstName} (${recipient.lastName})` : `${recipient.firstName} ${recipient.lastName}`}</Badge>;})}</Group></Paper>}</Stack>;
}
