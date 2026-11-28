import {
  AutoFilterService,
  DEFAULT_FILTER_DUPLICATE_WINDOW_MINUTES,
  DEFAULT_FILTER_MAX_LINKS,
  DEFAULT_FILTER_UPPERCASE_RATIO,
} from '../src/services/AutoFilterService';
import type { FilterRuleStore, SettingsStore, StoredFilterRule } from '../src/repositories/contracts';

class FakeRules implements FilterRuleStore {
  rules: StoredFilterRule[] = [];
  async findActive() { return this.rules; }
}

class FakeSettings implements SettingsStore {
  values = new Map<string, number>();
  async getNumber(key: string, fallback: number) { return this.values.get(key) ?? fallback; }
}

class FakeMessages {
  duplicateCount = 0;
  lastSince: Date | null = null;
  async countIdenticalSince(_senderId: string, _hash: string, since: Date) {
    this.lastSince = since;
    return this.duplicateCount;
  }
}

function setup() {
  const rules = new FakeRules();
  const settings = new FakeSettings();
  const messages = new FakeMessages();
  return { rules, settings, messages, service: new AutoFilterService(rules, settings, messages) };
}

const base = {
  senderId: 'sender-1',
  subject: '',
  bodyHtml: '<p>Bonjour tout le monde.</p>',
  bodyText: 'Bonjour tout le monde.',
  contentHash: 'hash-1',
  now: new Date('2026-11-24T12:00:00.000Z'),
};

describe('AutoFilterService (RG19)', () => {
  it('utilise les valeurs par défaut définies dans le brief', async () => {
    const { service } = setup();
    const result = await service.evaluate(base);
    expect(result.passed).toBe(true);
    expect(result.metrics).toEqual({
      linkCount: 0,
      uppercaseRatio: 1 / 18,
      duplicateWindowMinutes: DEFAULT_FILTER_DUPLICATE_WINDOW_MINUTES,
    });
    expect(DEFAULT_FILTER_MAX_LINKS).toBe(3);
    expect(DEFAULT_FILTER_UPPERCASE_RATIO).toBe(0.5);
  });

  it('refuse un mot interdit sans faire de correspondance au milieu d’un autre mot', async () => {
    const { rules, service } = setup();
    rules.rules = [{ id: 'rule-1', kind: 'WORD', pattern: 'arnaque' }];
    expect((await service.evaluate({ ...base, bodyText: 'Ceci est une arnaque.' })).reasons.map((r) => r.code)).toContain('FORBIDDEN_WORD');
    expect((await service.evaluate({ ...base, bodyText: 'Le mot arnaqueur est différent.' })).passed).toBe(true);
  });

  it('évalue les motifs réguliers', async () => {
    const { rules, service } = setup();
    rules.rules = [{ id: 'rule-regex', kind: 'REGEX', pattern: 'gagnez\\s+de\\s+largent' }];
    const result = await service.evaluate({ ...base, bodyText: 'Gagnez de largent maintenant.' });
    expect(result.reasons.map((r) => r.code)).toContain('FORBIDDEN_PATTERN');
  });

  it('signale une règle régulière invalide au lieu de la laisser passer silencieusement', async () => {
    const { rules, service } = setup();
    rules.rules = [{ id: 'rule-invalid', kind: 'REGEX', pattern: '[' }];
    const result = await service.evaluate(base);
    expect(result.passed).toBe(false);
    expect(result.reasons[0]).toMatchObject({ code: 'INVALID_FILTER_RULE', ruleId: 'rule-invalid' });
  });

  it('autorise trois liens et refuse le quatrième', async () => {
    const { service } = setup();
    const three = '<a href="https://a.test">a</a><a href="https://b.test">b</a><a href="https://c.test">c</a>';
    expect((await service.evaluate({ ...base, bodyHtml: three, bodyText: 'a b c' })).passed).toBe(true);
    const four = `${three}<a href="https://d.test">d</a>`;
    const result = await service.evaluate({ ...base, bodyHtml: four, bodyText: 'a b c d' });
    expect(result.metrics.linkCount).toBe(4);
    expect(result.reasons.map((r) => r.code)).toContain('TOO_MANY_LINKS');
  });

  it('refuse lorsque 50 % ou plus des lettres sont en majuscules', async () => {
    const { service } = setup();
    const exactThreshold = await service.evaluate({ ...base, subject: '', bodyText: 'ABcd' });
    expect(exactThreshold.metrics.uppercaseRatio).toBe(0.5);
    expect(exactThreshold.reasons.map((r) => r.code)).toContain('EXCESSIVE_UPPERCASE');
    expect((await service.evaluate({ ...base, subject: '', bodyText: 'Abcde' })).passed).toBe(true);
  });

  it('refuse un message identique déjà enregistré dans la fenêtre d’une heure', async () => {
    const { messages, service } = setup();
    messages.duplicateCount = 1;
    const result = await service.evaluate(base);
    expect(result.reasons.map((r) => r.code)).toContain('DUPLICATE_MESSAGE');
    expect(messages.lastSince?.toISOString()).toBe('2026-11-24T11:00:00.000Z');
  });

  it('permet de régler le nombre de liens, le seuil de majuscules et la fenêtre de doublon', async () => {
    const { settings, messages, service } = setup();
    settings.values.set('filterMaxLinks', 1);
    settings.values.set('filterUppercaseRatio', 0.7);
    settings.values.set('filterDuplicateWindowMinutes', 30);
    messages.duplicateCount = 1;
    const result = await service.evaluate({ ...base, bodyHtml: '<a href="https://a.test">A</a>', bodyText: 'a b c' });
    expect(result.reasons.map((r) => r.code)).toContain('DUPLICATE_MESSAGE');
    expect(result.metrics.duplicateWindowMinutes).toBe(30);
    expect(messages.lastSince?.toISOString()).toBe('2026-11-24T11:30:00.000Z');
  });
});
