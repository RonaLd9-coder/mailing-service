import type { Readable } from 'node:stream';

/** Stockage des pièces jointes. Aujourd'hui sur disque ; une autre implémentation pourra remplacer celle-ci. */
export interface FileStorage {
  /** Écrit le fichier ; refuse d'écraser un fichier existant. */
  save(relativePath: string, data: Buffer): Promise<void>;
  /** Lève NotFoundError si le fichier n'existe pas. */
  open(relativePath: string): Promise<{ stream: Readable; sizeBytes: number }>;
  /** Sans effet si le fichier n'existe pas. */
  remove(relativePath: string): Promise<void>;
  /** Supprime un dossier et son contenu ; sans effet s'il n'existe pas. */
  removeDirectory(relativeDirectory: string): Promise<void>;
}
