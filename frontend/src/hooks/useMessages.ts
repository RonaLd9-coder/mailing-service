import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getMessage,
  listMailbox,
  moveMessageToTrash,
  permanentlyDeleteMessage,
  restoreMessage,
  setMessageStarred,
  type MailboxParams,
} from '../api/messages';

export const messageKeys = {
  all: ['messages'] as const,
  mailbox: (params: MailboxParams) => ['messages', 'mailbox', params] as const,
  detail: (id: string) => ['messages', 'detail', id] as const,
};

export function useMailbox(params: MailboxParams) {
  return useQuery({
    queryKey: messageKeys.mailbox(params),
    queryFn: () => listMailbox(params),
    placeholderData: (previous) => previous,
  });
}

export function useMessage(id: string) {
  return useQuery({
    queryKey: messageKeys.detail(id),
    queryFn: () => getMessage(id),
    enabled: Boolean(id),
  });
}

function useRefreshMessages() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: messageKeys.all });
  };
}

export function useSetMessageStarred() {
  const refresh = useRefreshMessages();
  return useMutation({
    mutationFn: ({ id, isStarred }: { id: string; isStarred: boolean }) =>
      setMessageStarred(id, isStarred),
    onSuccess: refresh,
  });
}

export function useMoveMessageToTrash() {
  const refresh = useRefreshMessages();
  return useMutation({ mutationFn: moveMessageToTrash, onSuccess: refresh });
}

export function useRestoreMessage() {
  const refresh = useRefreshMessages();
  return useMutation({ mutationFn: restoreMessage, onSuccess: refresh });
}

export function usePermanentlyDeleteMessage() {
  const refresh = useRefreshMessages();
  return useMutation({ mutationFn: permanentlyDeleteMessage, onSuccess: refresh });
}
