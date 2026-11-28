import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LocalFileStorage } from '../src/storage/LocalFileStorage';
import { NotFoundError } from '../src/utils/errors';

async function readAll(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks);
}

describe('LocalFileStorage', () => {
  let root: string;
  let storage: LocalFileStorage;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'mailing-uploads-'));
    storage = new LocalFileStorage(root);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('enregistre, relit (avec sa taille) et supprime un fichier', async () => {
    await storage.save('msg-1/file-1', Buffer.from('contenu'));
    const { stream, sizeBytes } = await storage.open('msg-1/file-1');
    expect(sizeBytes).toBe(7);
    expect((await readAll(stream)).toString()).toBe('contenu');
    await storage.remove('msg-1/file-1');
    await expect(storage.open('msg-1/file-1')).rejects.toBeInstanceOf(NotFoundError);
    await expect(storage.remove('msg-1/file-1')).resolves.toBeUndefined();
  });

  it('refuse d\'écraser un fichier existant', async () => {
    await storage.save('m/f', Buffer.from('a'));
    await expect(storage.save('m/f', Buffer.from('b'))).rejects.toThrow();
    expect((await readFile(path.join(root, 'm', 'f'))).toString()).toBe('a');
  });

  it('supprime un dossier entier, sans erreur s\'il n\'existe pas', async () => {
    await storage.save('m/a', Buffer.from('1'));
    await storage.save('m/b', Buffer.from('2'));
    await storage.removeDirectory('m');
    await expect(stat(path.join(root, 'm'))).rejects.toThrow();
    await expect(storage.removeDirectory('m')).resolves.toBeUndefined();
  });

  it('refuse tout chemin qui sort de la racine', async () => {
    for (const bad of ['../dehors', '../../etc/passwd', '/etc/passwd', 'a/../../b', '', '.']) {
      await expect(storage.save(bad, Buffer.from('x'))).rejects.toThrow('Chemin de stockage refusé');
      await expect(storage.open(bad)).rejects.toThrow('Chemin de stockage refusé');
      await expect(storage.remove(bad)).rejects.toThrow('Chemin de stockage refusé');
    }
    await expect(storage.removeDirectory('..')).rejects.toThrow('Chemin de stockage refusé');
  });

  it('un dossier n\'est pas un fichier lisible', async () => {
    await storage.save('m/a', Buffer.from('1'));
    await expect(storage.open('m')).rejects.toBeInstanceOf(NotFoundError);
  });
});
