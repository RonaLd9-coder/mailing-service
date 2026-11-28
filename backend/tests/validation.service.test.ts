import { ValidationService } from '../src/services/ValidationService';
import { ForbiddenError, NotFoundError } from '../src/utils/errors';
import type { PublicUser } from '../src/services/AuthService';

const admin: PublicUser = { id: 'admin-id', email: 'admin@example.test', firstName: 'Admin', lastName: 'Test', roles: ['ADMIN'] };
const student: PublicUser = { id: 'student-id', email: 'student@example.test', firstName: 'Eleve', lastName: 'Test', roles: ['ELEVE'] };

function setup(senderId: string | null = 'student-id') {
  const store = {
    listPending: jest.fn().mockResolvedValue({ items: [], total: 0 }),
    decide: jest.fn().mockResolvedValue(senderId),
  };
  const publisher = { enqueueMessage: jest.fn().mockResolvedValue(undefined) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const rejections = { onMessageRejected: jest.fn().mockResolvedValue(undefined) };
  const service = new ValidationService(store, publisher, audit, rejections, () => new Date('2026-11-25T07:00:00.000Z'));
  return { service, store, publisher, audit, rejections };
}

describe('ValidationService', () => {
  it('réserve la file de validation à ADMIN', async () => {
    const { service } = setup();
    await expect(service.listPending(student, 1, 20)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.decide(student, 'message-id', 'APPROVED', null, null)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('approuve une demande et met le message dans la file d’envoi', async () => {
    const { service, store, publisher, audit } = setup();
    const result = await service.decide(admin, 'message-id', 'APPROVED', null, '127.0.0.1');
    expect(store.decide).toHaveBeenCalledWith(expect.objectContaining({ messageId: 'message-id', reviewerId: admin.id, decision: 'APPROVED' }));
    expect(publisher.enqueueMessage).toHaveBeenCalledWith({ messageId: 'message-id' });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'VALIDATION_APPROVED', entityId: 'message-id' }));
    expect(result.status).toBe('APPROVED');
  });

  it('exige un motif pour rejeter et un commentaire pour demander une modification', async () => {
    const { service, store } = setup();
    await expect(service.decide(admin, 'message-id', 'REJECTED', null, null)).rejects.toThrow('motif du rejet');
    await expect(service.decide(admin, 'message-id', 'CHANGES_REQUESTED', '   ', null)).rejects.toThrow('commentaire');
    expect(store.decide).not.toHaveBeenCalled();
  });

  it('déclenche le contrôle de bannissement automatique après un rejet manuel', async () => {
    const { service, rejections } = setup('student-id');
    await service.decide(admin, 'message-id', 'REJECTED', 'Motif obligatoire', null);
    expect(rejections.onMessageRejected).toHaveBeenCalledWith('student-id');
  });

  it('refuse une demande déjà traitée ou inexistante', async () => {
    const { service } = setup(null);
    await expect(service.decide(admin, 'message-id', 'APPROVED', null, null)).rejects.toBeInstanceOf(NotFoundError);
  });
});
