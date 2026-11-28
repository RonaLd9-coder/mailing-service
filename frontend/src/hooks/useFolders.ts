import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createFolder,
  deleteFolder,
  listFolderMessages,
  listFolders,
  moveMessageToFolder,
  renameFolder,
  type FolderMessagesParams,
} from '../api/folders';

export const folderKeys = {
  all: ['folders'] as const,
  list: () => ['folders', 'list'] as const,
  messages: (params: FolderMessagesParams) => ['folders', 'messages', params] as const,
};

export function useFolders() {
  return useQuery({ queryKey: folderKeys.list(), queryFn: listFolders });
}

export function useFolderMessages(params: FolderMessagesParams, enabled = true) {
  return useQuery({
    queryKey: folderKeys.messages(params),
    queryFn: () => listFolderMessages(params),
    enabled: enabled && Boolean(params.folderId),
    placeholderData: (previous) => previous,
  });
}

function useRefreshFolders() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: folderKeys.all });
    void queryClient.invalidateQueries({ queryKey: ['messages'] });
  };
}

export function useCreateFolder() {
  const refresh = useRefreshFolders();
  return useMutation({ mutationFn: createFolder, onSuccess: refresh });
}

export function useRenameFolder(id: string) {
  const refresh = useRefreshFolders();
  return useMutation({ mutationFn: (name: string) => renameFolder(id, name), onSuccess: refresh });
}

export function useDeleteFolder() {
  const refresh = useRefreshFolders();
  return useMutation({ mutationFn: deleteFolder, onSuccess: refresh });
}

export function useMoveMessageToFolder() {
  const refresh = useRefreshFolders();
  return useMutation({ mutationFn: ({ messageId, folderId }: { messageId: string; folderId: string | null }) => moveMessageToFolder(messageId, folderId), onSuccess: refresh });
}
