import { Alert, Button, Checkbox, FileInput, Group, Modal, Select, Stack, Text } from '@mantine/core';
import { IconAlertCircle, IconDownload, IconUpload } from '@tabler/icons-react';
import { useState } from 'react';
import type { ImportResult, RoleCode } from '../../api/types';
import { useImportUsers } from '../../hooks/useUsers';
import { useSession } from '../../hooks/useSession';
import { downloadCsvTemplate } from '../../utils/csvTemplate';
import { errorMessage } from '../../utils/errors';
import { notifySuccess } from '../../utils/notify';
import { ROLE_LABELS, assignableRoles } from '../../utils/roles';
import { ImportResultView } from './ImportResultView';

interface ImportUsersModalProps {
  opened: boolean;
  onClose: () => void;
}

/** Import en deux temps : on vérifie le fichier (rien n'est créé), puis on confirme. */
export function ImportUsersModal({ opened, onClose }: ImportUsersModalProps) {
  const { user } = useSession();
  const importer = useImportUsers();
  const [file, setFile] = useState<File | null>(null);
  const [defaultRole, setDefaultRole] = useState<RoleCode | null>(null);
  const [sendInvitations, setSendInvitations] = useState(true);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);

  const reset = () => {
    setFile(null);
    setDefaultRole(null);
    setSendInvitations(true);
    setPreview(null);
    setDone(null);
    importer.reset();
  };
  const close = () => {
    reset();
    onClose();
  };

  const run = (dryRun: boolean) => {
    if (!file) {
      return;
    }
    importer.mutate(
      { file, dryRun, sendInvitations, defaultRole: defaultRole ?? undefined },
      {
        onSuccess: (result) => {
          if (dryRun) {
            setPreview(result);
          } else {
            setPreview(null);
            setDone(result);
            notifySuccess(`${result.createdCount} compte(s) créé(s).`);
          }
        },
      },
    );
  };

  const changeInputs = () => {
    // Tout changement invalide la vérification déjà faite.
    setPreview(null);
    importer.reset();
  };

  return (
    <Modal opened={opened} onClose={close} title="Importer des comptes (CSV)" size="lg">
      <Stack gap="sm">
        {done ? (
          <>
            <ImportResultView result={done} />
            <Group justify="flex-end">
              <Button onClick={close}>Terminer</Button>
            </Group>
          </>
        ) : (
          <>
            <Text size="sm" c="dimmed">
              Colonnes attendues : <b>email</b>, <b>prenom</b>, <b>nom</b>, <b>roles</b> (plusieurs rôles séparés par « | »).
              Fichier .csv de 1 Mo et 500 lignes au maximum.
            </Text>
            <Group>
              <Button variant="subtle" size="xs" leftSection={<IconDownload size={14} />} onClick={downloadCsvTemplate}>
                Télécharger un modèle
              </Button>
            </Group>

            <FileInput
              label="Fichier CSV"
              placeholder="Choisir un fichier .csv"
              accept=".csv"
              leftSection={<IconUpload size={16} />}
              value={file}
              onChange={(value) => {
                setFile(value);
                changeInputs();
              }}
              clearable
            />
            <Select
              label="Rôle par défaut"
              description="Appliqué aux lignes dont la colonne « roles » est vide ou absente."
              placeholder="Aucun"
              clearable
              data={assignableRoles(user).map((role) => ({ value: role, label: ROLE_LABELS[role] }))}
              value={defaultRole}
              onChange={(value) => {
                setDefaultRole(value as RoleCode | null);
                changeInputs();
              }}
            />
            <Checkbox
              label="Envoyer les invitations par e-mail après la création"
              checked={sendInvitations}
              onChange={(event) => {
                setSendInvitations(event.currentTarget.checked);
                changeInputs();
              }}
            />

            {importer.isError && (
              <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
                {errorMessage(importer.error)}
              </Alert>
            )}
            {preview && <ImportResultView result={preview} />}

            <Group justify="flex-end" mt="sm">
              <Button variant="default" onClick={close}>
                Annuler
              </Button>
              {preview ? (
                <Button onClick={() => run(false)} loading={importer.isPending} disabled={preview.validRows === 0}>
                  Importer {preview.validRows} compte(s)
                </Button>
              ) : (
                <Button onClick={() => run(true)} loading={importer.isPending} disabled={!file}>
                  Vérifier le fichier
                </Button>
              )}
            </Group>
          </>
        )}
      </Stack>
    </Modal>
  );
}
