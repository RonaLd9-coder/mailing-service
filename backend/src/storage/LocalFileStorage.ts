import { createReadStream } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { NotFoundError } from '../utils/errors';
import type { FileStorage } from './FileStorage';

export class LocalFileStorage implements FileStorage {
  private readonly root: string;

  constructor(rootDirectory: string) {
    this.root = path.resolve(rootDirectory);
  }

  /** Tout chemin doit rester sous la racine : aucun « .. » ni chemin absolu ne peut en sortir. */
  private resolve(relativePath: string): string {
    const target = path.resolve(this.root, relativePath);
    if (target === this.root || !target.startsWith(this.root + path.sep)) {
      throw new Error(`Chemin de stockage refusé : ${relativePath}`);
    }
    return target;
  }

  async save(relativePath: string, data: Buffer): Promise<void> {
    const target = this.resolve(relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data, { flag: 'wx', mode: 0o640 });
  }

  async open(relativePath: string): Promise<{ stream: Readable; sizeBytes: number }> {
    const target = this.resolve(relativePath);
    try {
      const info = await stat(target);
      if (!info.isFile()) {
        throw new NotFoundError('Fichier introuvable');
      }
      return { stream: createReadStream(target), sizeBytes: info.size };
    } catch (error) {
      if (error instanceof NotFoundError) throw error;
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new NotFoundError('Fichier introuvable');
      throw error;
    }
  }

  async remove(relativePath: string): Promise<void> {
    await rm(this.resolve(relativePath), { force: true });
  }

  async removeDirectory(relativeDirectory: string): Promise<void> {
    await rm(this.resolve(relativeDirectory), { recursive: true, force: true });
  }
}
