import { z } from 'zod';
const uuid = z.string().uuid('Identifiant invalide.');
export const folderIdParamSchema = z.object({ id: uuid });
export const createFolderSchema = z.object({ name: z.string().trim().min(1).max(60) });
export const updateFolderSchema = createFolderSchema;
export const folderListQuerySchema = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(50).default(20) });
export const moveMessageFolderSchema = z.object({ folderId: uuid.nullable() });
export type FolderNameBody = z.infer<typeof createFolderSchema>;
export type FolderListQuery = z.infer<typeof folderListQuerySchema>;
