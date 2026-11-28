import { MAX_ATTACHMENT_BYTES } from '../src/domain/attachments';
import { AppError, ConflictError, NotFoundError } from '../src/utils/errors';
import { buildRecipientKit } from './helpers/directoryFakes';
import { buildAuthKit } from './helpers/fakes';
import { buildMessageKit } from './helpers/messageFakes';

const PDF = (size = 100) => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(Math.max(size - 9, 0), 'x')]);
const file = (name: string, buffer: Buffer = PDF(), declared = 'application/pdf') => ({ originalName: name, declaredMimeType: declared, buffer });
const BODY = '<p>Bonjour</p>';
const MB = 1024 * 1024;

async function world() {
  const kit = buildAuthKit();
  const recipients = buildRecipientKit(kit);
  const messages = buildMessageKit(kit, recipients);
  const make = async (firstName: string, roles: Array<'ELEVE' | 'PROFESSEUR' | 'ADMINISTRATION' | 'ADMIN'>) => {
    const user = await kit.addUser({ firstName, lastName: 'Test', roles });
    return { id: user.id, email: user.email, firstName, lastName: 'Test', roles: user.roles };
  };
  const teacher = await make('Moussa', ['PROFESSEUR']);
  const student = await make('Awa', ['ELEVE']);
  const student2 = await make('Ben', ['ELEVE']);
  const stranger = await make('Eve', ['ELEVE']);
  const draft = await messages.service.createDraft(teacher, { subject: 'Cours', bodyHtml: '', targets: { to: [], cc: [], bcc: [] } });
  return { ...messages, kit, make, teacher, student, student2, stranger, draft };
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

describe('AttachmentService : téléversement', () => {
  it('enregistre les fichiers sous un nom neutre, avec le nom d\'affichage nettoyé et le type canonique', async () => {
    const w = await world();
    const [a, b] = await w.attachments.upload(w.teacher, w.draft.id, [file('../Rapport final.pdf'), file('notes.PDF', PDF(50), 'application/octet-stream')]);
    expect(a).toEqual({ id: expect.any(String), fileName: 'Rapport final.pdf', mimeType: 'application/pdf', sizeBytes: 100 });
    expect(b?.fileName).toBe('notes.PDF');
    expect([...w.fileStorage.files.keys()].sort()).toEqual([`${w.draft.id}/${a!.id}`, `${w.draft.id}/${b!.id}`].sort());
    expect(await w.attachments.list(w.draft.id)).toHaveLength(2);
  });

  it('le brouillon d\'un autre est introuvable (404), un message envoyé n\'accepte plus de fichier (409)', async () => {
    const w = await world();
    expect(await rejection(w.attachments.upload(w.student, w.draft.id, [file('a.pdf')]))).toBeInstanceOf(NotFoundError);
    const { message } = await w.service.send(w.teacher, { subject: 'Info', bodyHtml: BODY, targets: { to: [{ userId: w.student.id }], cc: [], bcc: [] } });
    const error = await rejection(w.attachments.upload(w.teacher, message.id, [file('a.pdf')]));
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.code).toBe('MESSAGE_NOT_EDITABLE');
    expect(w.fileStorage.files.size).toBe(0);
  });

  it('un fichier refusé fait refuser tout l\'envoi : rien n\'est écrit', async () => {
    const w = await world();
    const error = await rejection(w.attachments.upload(w.teacher, w.draft.id, [file('bon.pdf'), file('virus.exe', Buffer.from('MZ'))]));
    expect(error.code).toBe('ATTACHMENT_TYPE_NOT_ALLOWED');
    expect(w.fileStorage.files.size).toBe(0);
    expect(w.attachmentStore.records).toHaveLength(0);
  });

  it('aucun fichier reçu → 400', async () => {
    const w = await world();
    expect((await rejection(w.attachments.upload(w.teacher, w.draft.id, []))).statusCode).toBe(400);
  });

  it('limite de 20 Mo par message, cumulée sur plusieurs envois (413)', async () => {
    const w = await world();
    const big = () => Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(MAX_ATTACHMENT_BYTES - 5, 'a')]);
    await w.attachments.upload(w.teacher, w.draft.id, [file('a.pdf', big()), file('b.pdf', big())]);
    const error = await rejection(w.attachments.upload(w.teacher, w.draft.id, [file('c.pdf', PDF(10))]));
    expect(error.statusCode).toBe(413);
    expect(error.code).toBe('ATTACHMENTS_TOTAL_TOO_LARGE');
    expect(w.fileStorage.files.size).toBe(2);
    expect(w.attachmentStore.records).toHaveLength(2);
  });

  it('plus de 20 Mo dans un seul envoi → 413 avant toute écriture', async () => {
    const w = await world();
    const big = () => Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(8 * MB, 'a')]);
    const error = await rejection(w.attachments.upload(w.teacher, w.draft.id, [file('a.pdf', big()), file('b.pdf', big()), file('c.pdf', big())]));
    expect(error.code).toBe('ATTACHMENTS_TOTAL_TOO_LARGE');
    expect(w.fileStorage.files.size).toBe(0);
  });

  it('nettoie les fichiers déjà écrits si l\'enregistrement échoue', async () => {
    const w = await world();
    await w.attachments.upload(w.teacher, w.draft.id, [file('a.pdf')]);
    const before = w.fileStorage.files.size;
    // Le brouillon est envoyé entre le contrôle et l'enregistrement : la base répond « plus un brouillon ».
    const original = w.attachmentStore.addToDraft.bind(w.attachmentStore);
    w.attachmentStore.addToDraft = async () => null;
    const error = await rejection(w.attachments.upload(w.teacher, w.draft.id, [file('b.pdf'), file('c.pdf')]));
    expect(error.code).toBe('MESSAGE_NOT_EDITABLE');
    expect(w.fileStorage.files.size).toBe(before);
    w.attachmentStore.addToDraft = original;
  });

  it('une panne du disque ne laisse aucune ligne en base', async () => {
    const w = await world();
    w.fileStorage.failSave = true;
    await expect(w.attachments.upload(w.teacher, w.draft.id, [file('a.pdf')])).rejects.toThrow('Disque plein');
    expect(w.attachmentStore.records).toHaveLength(0);
  });
});

describe('AttachmentService : suppression', () => {
  it('retire la ligne et le fichier ; 404 pour une pièce jointe inconnue ou le brouillon d\'un autre', async () => {
    const w = await world();
    const [a] = await w.attachments.upload(w.teacher, w.draft.id, [file('a.pdf')]);
    expect(await rejection(w.attachments.remove(w.student, w.draft.id, a!.id))).toBeInstanceOf(NotFoundError);
    await w.attachments.remove(w.teacher, w.draft.id, a!.id);
    expect(w.fileStorage.files.size).toBe(0);
    expect(await w.attachments.list(w.draft.id)).toEqual([]);
    expect(await rejection(w.attachments.remove(w.teacher, w.draft.id, a!.id))).toBeInstanceOf(NotFoundError);
  });

  it('ne retire plus rien une fois le message envoyé (409)', async () => {
    const w = await world();
    const [a] = await w.attachments.upload(w.teacher, w.draft.id, [file('a.pdf')]);
    await w.service.send(w.teacher, { subject: 'Info', bodyHtml: BODY, targets: { to: [{ userId: w.student.id }], cc: [], bcc: [] }, draftId: w.draft.id });
    expect((await rejection(w.attachments.remove(w.teacher, w.draft.id, a!.id))).code).toBe('MESSAGE_NOT_EDITABLE');
    expect(w.fileStorage.files.size).toBe(1);
  });
});

describe('AttachmentService : téléchargement', () => {
  async function sentWithFile() {
    const w = await world();
    const [a] = await w.attachments.upload(w.teacher, w.draft.id, [file('Cours été.pdf')]);
    const { message } = await w.service.send(w.teacher, {
      subject: 'Cours',
      bodyHtml: BODY,
      targets: { to: [{ userId: w.student.id }], cc: [], bcc: [{ userId: w.student2.id }] },
      draftId: w.draft.id,
    });
    return { w, attachment: a!, message };
  }

  it('l\'auteur d\'un brouillon peut relire sa pièce jointe, pas un autre utilisateur', async () => {
    const w = await world();
    const [a] = await w.attachments.upload(w.teacher, w.draft.id, [file('a.pdf')]);
    const download = await w.attachments.download(w.teacher, w.draft.id, a!.id);
    expect(download).toMatchObject({ fileName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 100 });
    expect(await rejection(w.attachments.download(w.student, w.draft.id, a!.id))).toBeInstanceOf(NotFoundError);
  });

  it('l\'expéditeur, un destinataire TO et un destinataire BCC téléchargent ; un étranger reçoit 404', async () => {
    const { w, attachment, message } = await sentWithFile();
    for (const user of [w.teacher, w.student, w.student2]) {
      expect((await w.attachments.download(user, message.id, attachment.id)).fileName).toBe('Cours été.pdf');
    }
    expect(await rejection(w.attachments.download(w.stranger, message.id, attachment.id))).toBeInstanceOf(NotFoundError);
  });

  it('une pièce jointe d\'un autre message, ou inconnue, est introuvable', async () => {
    const { w, attachment, message } = await sentWithFile();
    const other = (await w.service.send(w.teacher, { subject: 'Autre', bodyHtml: BODY, targets: { to: [{ userId: w.student.id }], cc: [], bcc: [] } })).message;
    expect(await rejection(w.attachments.download(w.student, other.id, attachment.id))).toBeInstanceOf(NotFoundError);
    expect(await rejection(w.attachments.download(w.student, message.id, '99999999-9999-4999-8999-999999999999'))).toBeInstanceOf(NotFoundError);
    expect(await rejection(w.attachments.download(w.student, '99999999-9999-4999-8999-999999999999', attachment.id))).toBeInstanceOf(NotFoundError);
  });
});

describe('MessageService avec pièces jointes', () => {
  it('le brouillon et le message envoyé exposent leurs pièces jointes', async () => {
    const w = await world();
    await w.attachments.upload(w.teacher, w.draft.id, [file('a.pdf'), file('b.pdf')]);
    const saved = await w.service.updateDraft(w.teacher, w.draft.id, { subject: 'Cours', bodyHtml: '<p>x</p>', targets: { to: [], cc: [], bcc: [] } });
    expect(saved.attachments.map((a) => a.fileName)).toEqual(['a.pdf', 'b.pdf']);
    const { message } = await w.service.send(w.teacher, { subject: 'Cours', bodyHtml: BODY, targets: { to: [{ userId: w.student.id }], cc: [], bcc: [] }, draftId: w.draft.id });
    expect(message.attachments.map((a) => a.fileName)).toEqual(['a.pdf', 'b.pdf']);
    expect(w.fileStorage.files.size).toBe(2);
  });

  it('un message sans pièce jointe a une liste vide', async () => {
    const w = await world();
    const { message } = await w.service.send(w.teacher, { subject: 'Info', bodyHtml: BODY, targets: { to: [{ userId: w.student.id }], cc: [], bcc: [] } });
    expect(message.attachments).toEqual([]);
  });

  it('supprimer un brouillon supprime aussi ses fichiers', async () => {
    const w = await world();
    await w.attachments.upload(w.teacher, w.draft.id, [file('a.pdf'), file('b.pdf')]);
    await w.service.deleteDraft(w.teacher, w.draft.id);
    expect(w.fileStorage.files.size).toBe(0);
  });
});
