import type { PrismaClient } from '@prisma/client';
import { runSeed } from '../../prisma/seed';
import { createTestPrisma, resetDatabase } from './helpers';

const baseEnv: NodeJS.ProcessEnv = {
  ADMIN_EMAIL: 'Admin@Test.Local',
  ADMIN_PASSWORD: 'TestPassword123',
  SEED_SAMPLE_DATA: 'true',
  SEED_SAMPLE_PASSWORD: 'SamplePassword123',
};

const quiet = { bcryptRounds: 4, log: () => undefined };

describe('seed', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  it('crée les données de référence', async () => {
    await runSeed(prisma, baseEnv, quiet);

    expect(await prisma.role.count()).toBe(4);
    expect(await prisma.sendRule.count()).toBe(15);
    expect(await prisma.quotaPolicy.count()).toBe(4);
    expect(await prisma.systemSetting.count()).toBe(10);

    const eleve = await prisma.role.findUniqueOrThrow({ where: { code: 'ELEVE' } });
    expect(eleve.requiresValidation).toBe(true);
    expect(eleve.canSendToGroups).toBe(false);
    const prof = await prisma.role.findUniqueOrThrow({ where: { code: 'PROFESSEUR' } });
    expect(prof.requiresValidation).toBe(false);
    expect(prof.canSendToGroups).toBe(true);

    const quota = await prisma.quotaPolicy.findUniqueOrThrow({ where: { roleId: eleve.id } });
    expect(quota.maxMessagesPerDay).toBe(10);
    expect(quota.maxRecipientsPerDay).toBe(20);

    const cap = await prisma.systemSetting.findUniqueOrThrow({ where: { key: 'globalEmailCap' } });
    expect(cap.value).toBe(450);
    expect((await prisma.systemSetting.findUniqueOrThrow({ where: { key: 'filterUppercaseRatio' } })).value).toBe(0.5);
    expect((await prisma.systemSetting.findUniqueOrThrow({ where: { key: 'filterDuplicateWindowMinutes' } })).value).toBe(60);
  });

  it('applique la matrice d\'envoi : un élève n\'écrit pas à l\'ADMIN (H2)', async () => {
    await runSeed(prisma, baseEnv, quiet);
    const eleve = await prisma.role.findUniqueOrThrow({ where: { code: 'ELEVE' } });
    const rules = await prisma.sendRule.findMany({ where: { fromRoleId: eleve.id }, include: { toRole: true } });
    expect(rules.map((rule) => rule.toRole.code).sort()).toEqual(['ADMINISTRATION', 'ELEVE', 'PROFESSEUR']);
  });

  it('crée un seul ADMIN actif avec mot de passe haché, et reste idempotent', async () => {
    await runSeed(prisma, baseEnv, quiet);
    await runSeed(prisma, baseEnv, quiet);

    const admins = await prisma.user.findMany({
      where: { roles: { some: { role: { code: 'ADMIN' } } } },
    });
    expect(admins).toHaveLength(1);
    expect(admins[0]?.email).toBe('admin@test.local');
    expect(admins[0]?.status).toBe('ACTIVE');
    expect(admins[0]?.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(admins[0]?.passwordHash).not.toContain('TestPassword123');

    expect(await prisma.role.count()).toBe(4);
    expect(await prisma.sendRule.count()).toBe(15);
    expect(await prisma.quotaPolicy.count()).toBe(4);
    expect(await prisma.systemSetting.count()).toBe(10);
    expect(await prisma.tag.count()).toBe(7);
    expect(await prisma.user.count()).toBe(5);
  });

  it('n\'écrase ni le mot de passe de l\'admin ni les valeurs modifiées', async () => {
    await runSeed(prisma, baseEnv, quiet);
    const before = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@test.local' } });
    await prisma.systemSetting.update({ where: { key: 'filterMaxLinks' }, data: { value: 7 } });

    await runSeed(prisma, { ...baseEnv, ADMIN_PASSWORD: 'AutreMotDePasse456' }, quiet);

    const after = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@test.local' } });
    expect(after.passwordHash).toBe(before.passwordHash);
    const setting = await prisma.systemSetting.findUniqueOrThrow({ where: { key: 'filterMaxLinks' } });
    expect(setting.value).toBe(7);
  });

  it('n\'ajoute aucune donnée d\'exemple si SEED_SAMPLE_DATA est faux', async () => {
    await runSeed(prisma, { ...baseEnv, SEED_SAMPLE_DATA: 'false' }, quiet);
    expect(await prisma.tag.count()).toBe(0);
    expect(await prisma.user.count()).toBe(1);
  });

  it('crée les étiquettes mais pas les comptes d\'exemple sans SEED_SAMPLE_PASSWORD', async () => {
    const { SEED_SAMPLE_PASSWORD: _ignored, ...withoutPassword } = baseEnv;
    await runSeed(prisma, withoutPassword, quiet);
    expect(await prisma.tag.count()).toBe(7);
    expect(await prisma.user.count()).toBe(1);
  });

  it('refuse une configuration invalide avec un message clair', async () => {
    await expect(runSeed(prisma, { ...baseEnv, ADMIN_PASSWORD: 'court' }, quiet)).rejects.toThrow('ADMIN_PASSWORD');
    await expect(runSeed(prisma, { ...baseEnv, ADMIN_EMAIL: 'pas-un-email' }, quiet)).rejects.toThrow('ADMIN_EMAIL');
  });
});