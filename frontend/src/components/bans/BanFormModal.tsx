import { Alert, Button, Group, Modal, Select, Stack, TextInput, Textarea } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconAlertCircle } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { useCreateBan } from '../../hooks/useBans';
import { useUsers } from '../../hooks/useUsers';
import { BAN_DURATIONS, CUSTOM_DURATION, localInputToIso, toLocalInputValue } from '../../utils/bans';
import { errorMessage } from '../../utils/errors';
import { fullName } from '../../utils/format';
import { notifySuccess } from '../../utils/notify';

export interface BanTarget {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
}

interface BanFormModalProps {
  opened: boolean;
  onClose: () => void;
  /** Compte déjà choisi (depuis sa fiche) : le champ est alors verrouillé. */
  target?: BanTarget | null;
}

const optionLabel = (user: BanTarget) => `${fullName(user)} — ${user.email}`;

export function BanFormModal({ opened, onClose, target }: BanFormModalProps) {
  const create = useCreateBan();
  const [selected, setSelected] = useState<BanTarget | null>(null);
  const [search, setSearch] = useState('');
  const [debouncedSearch] = useDebouncedValue(search.trim(), 300);
  const [duration, setDuration] = useState<string>('24');
  const [customEnd, setCustomEnd] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ user?: string; end?: string; reason?: string }>({});

  const candidates = useUsers({ q: debouncedSearch || undefined, status: 'ACTIVE', page: 1, pageSize: 10 });

  // Réinitialise le formulaire à chaque ouverture.
  useEffect(() => {
    if (opened) {
      setSelected(target ?? null);
      setSearch('');
      setDuration('24');
      setCustomEnd('');
      setReason('');
      setErrors({});
      create.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, target?.id]);

  // Le compte choisi reste dans la liste même si la recherche change.
  const options = useMemo(() => {
    const users: BanTarget[] = [...(candidates.data?.items ?? [])];
    if (selected && !users.some((user) => user.id === selected.id)) {
      users.unshift(selected);
    }
    return users.map((user) => ({ value: user.id, label: optionLabel(user) }));
  }, [candidates.data, selected]);

  const submit = () => {
    const next: typeof errors = {};
    if (!selected) {
      next.user = 'Choisissez le compte à bannir.';
    }

    let endsAt: string | null = null;
    if (duration === CUSTOM_DURATION) {
      endsAt = localInputToIso(customEnd);
      if (!endsAt) {
        next.end = 'La date de fin est obligatoire.';
      } else if (new Date(endsAt).getTime() <= Date.now()) {
        next.end = 'La date de fin doit être dans le futur.';
      }
    } else {
      const preset = BAN_DURATIONS.find((item) => item.value === duration);
      endsAt = new Date(Date.now() + (preset?.hours ?? 24) * 3_600_000).toISOString();
    }
    if (reason.trim().length > 500) {
      next.reason = 'Le motif est trop long (500 caractères au maximum).';
    }

    setErrors(next);
    if (Object.keys(next).length > 0 || !selected || !endsAt) {
      return;
    }
    create.mutate(
      { userId: selected.id, endsAt, reason: reason.trim() === '' ? null : reason.trim() },
      {
        onSuccess: () => {
          notifySuccess(`${fullName(selected)} est banni.`);
          onClose();
        },
      },
    );
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Bannir un utilisateur">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Stack gap="sm">
          {create.isError && (
            <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
              {errorMessage(create.error)}
            </Alert>
          )}
          <Select
            label="Compte"
            placeholder="Rechercher par nom ou e-mail"
            withAsterisk
            searchable
            disabled={Boolean(target)}
            data={options}
            value={selected?.id ?? null}
            searchValue={search}
            onSearchChange={setSearch}
            filter={({ options: all }) => all}
            nothingFoundMessage={candidates.isFetching ? 'Recherche…' : 'Aucun compte actif trouvé'}
            error={errors.user}
            onChange={(value) => {
              const user = candidates.data?.items.find((item) => item.id === value) ?? (selected?.id === value ? selected : null);
              setSelected(user ?? null);
            }}
          />
          <Select
            label="Durée"
            description="Un bannissement a toujours une date de fin. Vous pourrez le lever avant."
            withAsterisk
            allowDeselect={false}
            data={[...BAN_DURATIONS.map((item) => ({ value: item.value, label: item.label })), { value: CUSTOM_DURATION, label: 'Date personnalisée' }]}
            value={duration}
            onChange={(value) => setDuration(value ?? '24')}
          />
          {duration === CUSTOM_DURATION && (
            <TextInput
              type="datetime-local"
              label="Fin du bannissement"
              withAsterisk
              min={toLocalInputValue(new Date())}
              value={customEnd}
              onChange={(event) => setCustomEnd(event.currentTarget.value)}
              error={errors.end}
            />
          )}
          <Textarea
            label="Motif (facultatif)"
            autosize
            minRows={2}
            maxRows={5}
            maxLength={600}
            value={reason}
            onChange={(event) => setReason(event.currentTarget.value)}
            error={errors.reason}
          />
          <Group justify="flex-end" mt="sm">
            <Button variant="default" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" color="red" loading={create.isPending}>
              Bannir
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
