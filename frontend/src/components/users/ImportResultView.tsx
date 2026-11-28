import { Alert, ScrollArea, Stack, Table, Text } from '@mantine/core';
import { IconCircleCheck, IconInfoCircle } from '@tabler/icons-react';
import type { ImportResult } from '../../api/types';

export function ImportResultView({ result }: { result: ImportResult }) {
  const rejected = result.errors.length;

  return (
    <Stack gap="sm" data-testid="import-result">
      {result.dryRun ? (
        <Alert color="blue" variant="light" icon={<IconInfoCircle size={18} />} title="Vérification terminée (rien n'a été créé)">
          {result.validRows} ligne(s) valide(s) sur {result.totalRows}
          {rejected > 0 ? ` ; ${rejected} ligne(s) seront ignorées.` : '.'}
        </Alert>
      ) : (
        <Alert color="green" variant="light" icon={<IconCircleCheck size={18} />} title="Import terminé">
          {result.createdCount} compte(s) créé(s) sur {result.totalRows} ligne(s).
          {result.invitationsQueued > 0 && ` ${result.invitationsQueued} invitation(s) mise(s) en file.`}
          {result.invitationsFailed > 0 &&
            ` ${result.invitationsFailed} invitation(s) n'ont pas pu être mises en file : renvoyez-les depuis les fiches.`}
        </Alert>
      )}

      {rejected > 0 && (
        <>
          <Text size="sm" fw={600}>
            Lignes ignorées
          </Text>
          <ScrollArea.Autosize mah={240}>
            <Table striped withTableBorder fz="sm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Ligne</Table.Th>
                  <Table.Th>E-mail</Table.Th>
                  <Table.Th>Raison</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {result.errors.map((error) => (
                  <Table.Tr key={`${error.line}-${error.email ?? ''}`}>
                    <Table.Td>{error.line}</Table.Td>
                    <Table.Td>{error.email ?? '—'}</Table.Td>
                    <Table.Td>{error.message}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </ScrollArea.Autosize>
        </>
      )}
    </Stack>
  );
}
