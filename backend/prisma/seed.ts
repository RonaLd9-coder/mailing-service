import { PrismaClient, type RoleCode } from '@prisma/client';
import bcrypt from 'bcrypt';
import { z } from 'zod';

const emptyToUndefined = (value: unknown): unknown => (value === '' ? undefined : value);

const seedEnvSchema = z.object({
  ADMIN_EMAIL: z.string().email('ADMIN_EMAIL doit être une adresse e-mail valide'),
  ADMIN_PASSWORD: z.string().min(10, 'ADMIN_PASSWORD doit contenir au moins 10 caractères'),
  ADMIN_FIRST_NAME: z.preprocess(emptyToUndefined, z.string().min(1).default('Admin')),
  ADMIN_LAST_NAME: z.preprocess(emptyToUndefined, z.string().min(1).default('Service')),
  GLOBAL_EMAIL_CAP: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(450)),
  SEED_SAMPLE_DATA: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).default('false')),
  SEED_SAMPLE_PASSWORD: z.preprocess(
    emptyToUndefined,
    z.string().min(10, 'SEED_SAMPLE_PASSWORD doit contenir au moins 10 caractères').optional(),
  ),
});

type SeedEnv = z.infer<typeof seedEnvSchema>;

export interface SeedOptions {
  bcryptRounds?: number;
  log?: (message: string) => void;
}

type RoleIds = Record<RoleCode, string>;

const ALL_ROLES: RoleCode[] = ['ADMIN', 'ADMINISTRATION', 'PROFESSEUR', 'ELEVE'];

const ROLE_DEFINITIONS: ReadonlyArray<{
  code: RoleCode;
  label: string;
  requiresValidation: boolean;
  canSendToGroups: boolean;
}> = [
  { code: 'ADMIN', label: 'Administrateur du service', requiresValidation: false, canSendToGroups: true },
  { code: 'ADMINISTRATION', label: 'Administration', requiresValidation: false, canSendToGroups: true },
  { code: 'PROFESSEUR', label: 'Professeur', requiresValidation: false, canSendToGroups: true },
  { code: 'ELEVE', label: 'Élève', requiresValidation: true, canSendToGroups: false },
];

const SEND_MATRIX: Record<RoleCode, RoleCode[]> = {
  ELEVE: ['ELEVE', 'PROFESSEUR', 'ADMINISTRATION'],
  PROFESSEUR: ALL_ROLES,
  ADMINISTRATION: ALL_ROLES,
  ADMIN: ALL_ROLES,
};

const QUOTA_DEFAULTS: Record<RoleCode, { maxMessagesPerDay: number; maxRecipientsPerDay: number }> = {
  ELEVE: { maxMessagesPerDay: 10, maxRecipientsPerDay: 20 },
  PROFESSEUR: { maxMessagesPerDay: 50, maxRecipientsPerDay: 300 },
  ADMINISTRATION: { maxMessagesPerDay: 100, maxRecipientsPerDay: 400 },
  ADMIN: { maxMessagesPerDay: 100, maxRecipientsPerDay: 400 },
};

const SAMPLE_TAGS: ReadonlyArray<{ role: RoleCode; name: string }> = [
  { role: 'ELEVE', name: 'Première année' },
  { role: 'ELEVE', name: 'Filière ASR' },
  { role: 'ELEVE', name: 'Groupe 2' },
  { role: 'PROFESSEUR', name: 'Titulaire' },
  { role: 'PROFESSEUR', name: 'Docteur' },
  { role: 'ADMINISTRATION', name: 'Service notes' },
  { role: 'ADMINISTRATION', name: 'Service inscription' },
];

const SAMPLE_USERS: ReadonlyArray<{
  email: string;
  firstName: string;
  lastName: string;
  role: RoleCode;
  tags: string[];
}> = [
  { email: 'eleve1@example.com', firstName: 'Awa', lastName: 'Diallo', role: 'ELEVE', tags: ['Première année', 'Groupe 2'] },
  { email: 'eleve2@example.com', firstName: 'Karim', lastName: 'Benali', role: 'ELEVE', tags: ['Filière ASR'] },
  { email: 'prof1@example.com', firstName: 'Claire', lastName: 'Martin', role: 'PROFESSEUR', tags: ['Titulaire'] },
  { email: 'administration1@example.com', firstName: 'Jean', lastName: 'Rakoto', role: 'ADMINISTRATION', tags: ['Service notes'] },
];

export function parseSeedEnv(source: NodeJS.ProcessEnv): SeedEnv {
  const parsed = seedEnvSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `- ${issue.path.join('.')}: ${issue.message}`).join('\n');
    throw new Error(`Configuration du seed invalide :\n${problems}`);
  }
  return parsed.data;
}

async function seedRoles(prisma: PrismaClient): Promise<RoleIds> {
  const ids = {} as RoleIds;
  for (const definition of ROLE_DEFINITIONS) {
    // update: {} => ne jamais écraser une valeur modifiée par l'admin.
    const role = await prisma.role.upsert({
      where: { code: definition.code },
      update: {},
      create: definition,
    });
    ids[definition.code] = role.id;
  }
  return ids;
}

async function seedSendRules(prisma: PrismaClient, roles: RoleIds, log: (m: string) => void): Promise<void> {
  // Uniquement à la première installation : l'admin peut ensuite adapter la matrice sans qu'elle soit recréée.
  if ((await prisma.sendRule.count()) > 0) {
    log('Règles d\'envoi déjà présentes : conservées.');
    return;
  }
  const data = ALL_ROLES.flatMap((from) =>
    SEND_MATRIX[from].map((to) => ({ fromRoleId: roles[from], toRoleId: roles[to] })),
  );
  await prisma.sendRule.createMany({ data, skipDuplicates: true });
  log(`${data.length} règles d'envoi créées.`);
}

async function seedQuotaPolicies(prisma: PrismaClient, roles: RoleIds): Promise<void> {
  for (const code of ALL_ROLES) {
    await prisma.quotaPolicy.upsert({
      where: { roleId: roles[code] },
      update: {},
      create: { roleId: roles[code], ...QUOTA_DEFAULTS[code] },
    });
  }
}

async function seedSettings(prisma: PrismaClient, env: SeedEnv): Promise<void> {
  const settings: Record<string, number> = {
    validationExpiryHours: 24,
    autoBanThreshold: 3,
    autoBanWindowHours: 24,
    autoBanDurationHours: 24,
    studentMaxRecipients: 5,
    filterMaxLinks: 3,
    filterUppercaseRatio: 0.5,
    filterDuplicateWindowMinutes: 60,
    globalEmailCap: env.GLOBAL_EMAIL_CAP,
    quotaTimezoneOffsetMinutes: 180,
  };
  for (const [key, value] of Object.entries(settings)) {
    await prisma.systemSetting.upsert({ where: { key }, update: {}, create: { key, value } });
  }
}

async function seedAdmin(
  prisma: PrismaClient,
  roles: RoleIds,
  env: SeedEnv,
  rounds: number,
  log: (m: string) => void,
): Promise<void> {
  const email = env.ADMIN_EMAIL.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    log(`Compte ${email} déjà présent : conservé tel quel.`);
    return;
  }
  const passwordHash = await bcrypt.hash(env.ADMIN_PASSWORD, rounds);
  await prisma.user.create({
    data: {
      email,
      passwordHash,
      firstName: env.ADMIN_FIRST_NAME,
      lastName: env.ADMIN_LAST_NAME,
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      roles: { create: [{ roleId: roles.ADMIN }] },
    },
  });
  log(`Compte ADMIN créé : ${email}`);
}

async function seedSampleData(
  prisma: PrismaClient,
  roles: RoleIds,
  env: SeedEnv,
  rounds: number,
  log: (m: string) => void,
): Promise<void> {
  const tagIds = new Map<string, string>();
  for (const sample of SAMPLE_TAGS) {
    const tag = await prisma.tag.upsert({
      where: { roleId_name: { roleId: roles[sample.role], name: sample.name } },
      update: {},
      create: { roleId: roles[sample.role], name: sample.name },
    });
    tagIds.set(`${sample.role}:${sample.name}`, tag.id);
  }

  if (!env.SEED_SAMPLE_PASSWORD) {
    log('SEED_SAMPLE_PASSWORD absent : étiquettes d\'exemple créées, utilisateurs d\'exemple ignorés.');
    return;
  }

  const passwordHash = await bcrypt.hash(env.SEED_SAMPLE_PASSWORD, rounds);
  for (const sample of SAMPLE_USERS) {
    const email = sample.email.toLowerCase();
    if (await prisma.user.findUnique({ where: { email } })) continue;

    const tagLinks = sample.tags.map((name) => {
      const tagId = tagIds.get(`${sample.role}:${name}`);
      if (!tagId) throw new Error(`Étiquette d'exemple introuvable : ${sample.role}:${name}`);
      return { tagId };
    });

    await prisma.user.create({
      data: {
        email,
        passwordHash,
        firstName: sample.firstName,
        lastName: sample.lastName,
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        roles: { create: [{ roleId: roles[sample.role] }] },
        tags: { create: tagLinks },
      },
    });
  }
  log('Données d\'exemple prêtes.');
}

/** Idempotent : peut être relancé à chaque démarrage sans rien dupliquer ni écraser. */
export async function runSeed(
  prisma: PrismaClient,
  rawEnv: NodeJS.ProcessEnv,
  options: SeedOptions = {},
): Promise<void> {
  const env = parseSeedEnv(rawEnv);
  const rounds = options.bcryptRounds ?? 12;
  const log = options.log ?? ((message: string) => console.log(`[seed] ${message}`));

  const roles = await seedRoles(prisma);
  await seedSendRules(prisma, roles, log);
  await seedQuotaPolicies(prisma, roles);
  await seedSettings(prisma, env);
  await seedAdmin(prisma, roles, env, rounds, log);
  if (env.SEED_SAMPLE_DATA === 'true') {
    await seedSampleData(prisma, roles, env, rounds, log);
  }
  log('Seed terminé.');
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    await runSeed(prisma, process.env);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}