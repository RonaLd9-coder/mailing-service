
import { useEffect, useState } from 'react';
import {
  Button,
  Card,
  Group,
  NumberInput,
  SimpleGrid,
  Stack,
  Table,
  Text,
} from '@mantine/core';
import type { RoleCode } from '../api/types';
import { ErrorState } from '../components/common/ErrorState';
import { FullPageLoader } from '../components/common/FullPageLoader';
import { PageHeader } from '../components/common/PageHeader';
import {
  useGlobalQuotaPolicy,
  useQuotaPolicies,
  useUpdateGlobalQuota,
  useUpdateRoleQuota,
} from '../hooks/useQuotas';
import { notifyError, notifySuccess } from '../utils/notify';
import { ROLE_LABELS } from '../utils/roles';

const ROLES: RoleCode[] = [
  'ELEVE',
  'PROFESSEUR',
  'ADMINISTRATION',
  'ADMIN',
];

type RoleValues = Record<
  RoleCode,
  {
    maxMessagesPerDay: number;
    maxRecipientsPerDay: number;
  }
>;

const EMPTY: RoleValues = {
  ELEVE: {
    maxMessagesPerDay: 10,
    maxRecipientsPerDay: 20,
  },
  PROFESSEUR: {
    maxMessagesPerDay: 50,
    maxRecipientsPerDay: 300,
  },
  ADMINISTRATION: {
    maxMessagesPerDay: 100,
    maxRecipientsPerDay: 400,
  },
  ADMIN: {
    maxMessagesPerDay: 100,
    maxRecipientsPerDay: 400,
  },
};

export function QuotasPage() {
  const roles = useQuotaPolicies();
  const global = useGlobalQuotaPolicy();

  const updateRole = useUpdateRoleQuota();
  const updateGlobal = useUpdateGlobalQuota();

  const [values, setValues] = useState<RoleValues>(EMPTY);
  const [globalCap, setGlobalCap] = useState(450);
  const [timezoneOffset, setTimezoneOffset] = useState(180);

  useEffect(() => {
    if (roles.data?.items) {
      setValues((current) => ({
        ...current,
        ...Object.fromEntries(
          roles.data.items.map((item) => [
            item.role,
            {
              maxMessagesPerDay: item.maxMessagesPerDay,
              maxRecipientsPerDay: item.maxRecipientsPerDay,
            },
          ]),
        ),
      }) as RoleValues);
    }
  }, [roles.data]);

  useEffect(() => {
    if (global.data) {
      setGlobalCap(global.data.globalEmailCap);
      setTimezoneOffset(global.data.timezoneOffsetMinutes);
    }
  }, [global.data]);

  const setRoleValue = (
    role: RoleCode,
    field: 'maxMessagesPerDay' | 'maxRecipientsPerDay',
    value: number | string,
  ) => {
    const number = typeof value === 'number' ? value : Number(value);

    setValues((current) => ({
      ...current,
      [role]: {
        ...current[role],
        [field]: Number.isFinite(number)
          ? Math.max(0, Math.floor(number))
          : 0,
      },
    }));
  };

  return (
    <Stack gap="lg">
      <PageHeader
        title="Gestion des quotas"
        description="Configurez les limites journalières par rôle et le plafond global de destinataires. Les valeurs sont appliquées lors de la réservation du quota d’un message."
      />

      {(roles.isPending || global.isPending) && (
        <FullPageLoader label="Chargement des quotas…" />
      )}

      {(roles.isError || global.isError) && (
        <ErrorState
          error={roles.error ?? global.error}
          onRetry={() => {
            void roles.refetch();
            void global.refetch();
          }}
        />
      )}

      {roles.data && (
        <Card withBorder>
          <Stack gap="md">
            <Text fw={600}>Limites par rôle</Text>

            <Table.ScrollContainer minWidth={640}>
              <Table verticalSpacing="sm">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Rôle</Table.Th>
                    <Table.Th>Messages / jour</Table.Th>
                    <Table.Th>Destinataires / jour</Table.Th>
                    <Table.Th />
                  </Table.Tr>
                </Table.Thead>

                <Table.Tbody>
                  {ROLES.map((role) => (
                    <Table.Tr key={role}>
                      <Table.Td fw={600}>
                        {ROLE_LABELS[role]}
                      </Table.Td>

                      <Table.Td>
                        <NumberInput
                          min={0}
                          max={100000}
                          value={values[role].maxMessagesPerDay}
                          onChange={(value) =>
                            setRoleValue(
                              role,
                              'maxMessagesPerDay',
                              value,
                            )
                          }
                        />
                      </Table.Td>

                      <Table.Td>
                        <NumberInput
                          min={0}
                          max={1000000}
                          value={values[role].maxRecipientsPerDay}
                          onChange={(value) =>
                            setRoleValue(
                              role,
                              'maxRecipientsPerDay',
                              value,
                            )
                          }
                        />
                      </Table.Td>

                      <Table.Td>
                        <Button
                          size="sm"
                          loading={
                            updateRole.isPending &&
                            updateRole.variables?.role === role
                          }
                          onClick={() =>
                            updateRole.mutate(
                              {
                                role,
                                ...values[role],
                              },
                              {
                                onSuccess: () =>
                                  notifySuccess(
                                    `Quota ${ROLE_LABELS[role]} enregistré.`,
                                  ),
                                onError: notifyError,
                              },
                            )
                          }
                        >
                          Enregistrer
                        </Button>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Stack>
        </Card>
      )}

      {global.data && (
        <Card withBorder>
          <Stack gap="md">
            <Text fw={600}>Plafond global journalier</Text>

            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <NumberInput
                label="Nombre maximal de destinataires par jour"
                min={0}
                max={1000000}
                value={globalCap}
                onChange={(value) =>
                  setGlobalCap(
                    typeof value === 'number'
                      ? value
                      : Number(value) || 0,
                  )
                }
              />

              <NumberInput
                label="Décalage horaire UTC (minutes)"
                description="Exemple : UTC+3 = 180 minutes."
                min={-720}
                max={840}
                value={timezoneOffset}
                onChange={(value) =>
                  setTimezoneOffset(
                    typeof value === 'number'
                      ? value
                      : Number(value) || 0,
                  )
                }
              />
            </SimpleGrid>

            <Group justify="flex-end">
              <Button
                loading={updateGlobal.isPending}
                onClick={() =>
                  updateGlobal.mutate(
                    {
                      globalEmailCap: Math.max(
                        0,
                        Math.floor(globalCap),
                      ),
                      timezoneOffsetMinutes: Math.max(
                        -720,
                        Math.min(
                          840,
                          Math.floor(timezoneOffset),
                        ),
                      ),
                    },
                    {
                      onSuccess: () =>
                        notifySuccess(
                          'Plafond global enregistré.',
                        ),
                      onError: notifyError,
                    },
                  )
                }
              >
                Enregistrer le plafond global
              </Button>
            </Group>
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
