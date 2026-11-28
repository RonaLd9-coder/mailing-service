import { Alert, Text } from '@mantine/core';
import { IconBan } from '@tabler/icons-react';
import { useMyBan } from '../../hooks/useBans';
import { BAN_KIND_LABELS } from '../../utils/bans';
import { formatDateTime } from '../../utils/format';

/**
 * Prévient l'utilisateur banni (RG32) : il peut lire, ranger et supprimer ses messages, mais plus en envoyer.
 * Rien n'est affiché sans bannissement, ni en cas d'erreur de chargement (le serveur reste l'autorité).
 */
export function BanBanner() {
  const { data: ban } = useMyBan();
  if (!ban) {
    return null;
  }
  return (
    <Alert color="red" icon={<IconBan size={18} />} title="Envoi de messages suspendu" mb="lg">
      <Text size="sm">
        Vous êtes banni jusqu&apos;au {formatDateTime(ban.endsAt)} ({BAN_KIND_LABELS[ban.kind].toLowerCase()}). Vous pouvez
        toujours lire, ranger et supprimer vos messages, mais pas en envoyer ni y répondre.
      </Text>
      {ban.reason && (
        <Text size="sm" mt={4}>
          Motif : {ban.reason}
        </Text>
      )}
    </Alert>
  );
}
