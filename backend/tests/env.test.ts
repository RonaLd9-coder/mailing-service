import { loadEnv, usesPlaceholderSecrets } from '../src/config/env';

const validEnv: NodeJS.ProcessEnv = {
  DATABASE_URL: 'postgresql://mailing:pwd@db:5432/mailing',
  REDIS_URL: 'redis://redis:6379',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
};

describe('loadEnv', () => {
  it('applique les valeurs par défaut de la spécification (RG04)', () => {
    const env = loadEnv(validEnv);
    expect(env.ACCESS_TOKEN_TTL_SECONDS).toBe(900);
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(7);
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.BCRYPT_ROUNDS).toBe(12);
    expect(env.PORT).toBe(3000);
  });

  it('lit UPLOAD_DIR (./uploads par défaut, valeur vide ignorée)', () => {
    expect(loadEnv(validEnv).UPLOAD_DIR).toBe('./uploads');
    expect(loadEnv({ ...validEnv, UPLOAD_DIR: '' }).UPLOAD_DIR).toBe('./uploads');
    expect(loadEnv({ ...validEnv, UPLOAD_DIR: '/app/uploads' }).UPLOAD_DIR).toBe('/app/uploads');
  });

  it('lit COOKIE_SECURE et les durées personnalisées', () => {
    const env = loadEnv({
      ...validEnv,
      COOKIE_SECURE: 'true',
      ACCESS_TOKEN_TTL_SECONDS: '60',
      REFRESH_TOKEN_TTL_DAYS: '1',
    });
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.ACCESS_TOKEN_TTL_SECONDS).toBe(60);
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(1);
  });

  it('refuse des secrets trop courts', () => {
    expect(() => loadEnv({ ...validEnv, JWT_ACCESS_SECRET: 'court' })).toThrow('JWT_ACCESS_SECRET');
    expect(() => loadEnv({ ...validEnv, JWT_REFRESH_SECRET: 'court' })).toThrow('JWT_REFRESH_SECRET');
  });

  it('refuse des secrets absents', () => {
    const { JWT_ACCESS_SECRET: _ignored, ...withoutSecret } = validEnv;
    expect(() => loadEnv(withoutSecret)).toThrow('JWT_ACCESS_SECRET');
  });

  it("refuse d'utiliser le même secret pour les deux jetons", () => {
    expect(() => loadEnv({ ...validEnv, JWT_REFRESH_SECRET: validEnv.JWT_ACCESS_SECRET })).toThrow('différents');
  });

  it('refuse une valeur invalide pour COOKIE_SECURE ou BCRYPT_ROUNDS', () => {
    expect(() => loadEnv({ ...validEnv, COOKIE_SECURE: 'oui' })).toThrow('COOKIE_SECURE');
    expect(() => loadEnv({ ...validEnv, BCRYPT_ROUNDS: '2' })).toThrow('BCRYPT_ROUNDS');
  });

  it('exige les URL de base de données et de Redis', () => {
    const { DATABASE_URL: _ignored, ...withoutDb } = validEnv;
    expect(() => loadEnv(withoutDb)).toThrow('DATABASE_URL');
  });
});

describe('usesPlaceholderSecrets', () => {
  it("détecte les secrets d'exemple de .env.example", () => {
    expect(
      usesPlaceholderSecrets({
        JWT_ACCESS_SECRET: 'remplacer-par-une-longue-chaine-aleatoire-32-caracteres-min',
        JWT_REFRESH_SECRET: 'b'.repeat(40),
      }),
    ).toBe(true);
  });

  it('ne signale rien pour de vrais secrets', () => {
    expect(usesPlaceholderSecrets({ JWT_ACCESS_SECRET: 'a'.repeat(40), JWT_REFRESH_SECRET: 'b'.repeat(40) })).toBe(false);
  });
});
