import type { FolderStore, MessageStore } from '../repositories/contracts';
import type { PublicUser } from './AuthService';
import { ConflictError, NotFoundError, ValidationError } from '../utils/errors';
import type { MessageService } from './MessageService';

export class FolderService {
  constructor(private readonly folders: FolderStore, private readonly messages: MessageStore, private readonly messageService: MessageService) {}
  list(actor: PublicUser) { return this.folders.list(actor.id); }
  async create(actor: PublicUser, name: string) {
    const clean = name.trim();
    if (!clean || clean.length > 60) throw new ValidationError([{ path: 'name', message: 'Le nom doit contenir entre 1 et 60 caractères.' }]);
    return this.folders.create(actor.id, clean);
  }
  async rename(actor: PublicUser, id: string, name: string) {
    const clean = name.trim();
    if (!clean || clean.length > 60) throw new ValidationError([{ path: 'name', message: 'Le nom doit contenir entre 1 et 60 caractères.' }]);
    const folder = await this.folders.rename(actor.id, id, clean);
    if (!folder) throw new NotFoundError('Dossier introuvable');
    return folder;
  }
  async delete(actor: PublicUser, id: string) {
    const result = await this.folders.deleteEmpty(actor.id, id);
    if (result === 'not_found') throw new NotFoundError('Dossier introuvable');
    if (result === 'not_empty') throw new ConflictError('FOLDER_NOT_EMPTY', 'Déplacez les messages avant de supprimer ce dossier.');
  }
  async listMessages(actor: PublicUser, id: string, page: number, pageSize: number) {
    const result = await this.folders.listMessages(actor.id, id, (page - 1) * pageSize, pageSize);
    if (!result) throw new NotFoundError('Dossier introuvable');
    return { items: result.items.map(item => this.messageService.toFolderSummary(actor, item)), page, pageSize, total: result.total };
  }
  async moveMessage(actor: PublicUser, messageId: string, folderId: string | null) {
    if (!(await this.messages.moveToFolder(actor.id, messageId, folderId))) throw new NotFoundError('Message ou dossier introuvable');
  }
}
