import type { SettingsStore, FilterRuleStore } from '../repositories/contracts';

export const FILTER_MAX_LINKS_KEY = 'filterMaxLinks';
export const FILTER_UPPERCASE_RATIO_KEY = 'filterUppercaseRatio';
export const FILTER_DUPLICATE_WINDOW_MINUTES_KEY = 'filterDuplicateWindowMinutes';

export const DEFAULT_FILTER_MAX_LINKS = 3;
export const DEFAULT_FILTER_UPPERCASE_RATIO = 0.5;
export const DEFAULT_FILTER_DUPLICATE_WINDOW_MINUTES = 60;

export type AutoFilterReasonCode =
  | 'FORBIDDEN_WORD'
  | 'FORBIDDEN_PATTERN'
  | 'TOO_MANY_LINKS'
  | 'EXCESSIVE_UPPERCASE'
  | 'DUPLICATE_MESSAGE'
  | 'INVALID_FILTER_RULE';

export interface AutoFilterReason {
  code: AutoFilterReasonCode;
  message: string;
  ruleId?: string;
}

export interface AutoFilterInput {
  senderId: string;
  subject: string;
  bodyHtml: string;
  bodyText: string;
  contentHash: string;
  now?: Date;
  excludeMessageId?: string;
}

export interface AutoFilterResult {
  passed: boolean;
  reasons: AutoFilterReason[];
  metrics: {
    linkCount: number;
    uppercaseRatio: number;
    duplicateWindowMinutes: number;
  };
}

export interface DuplicateMessageStore {
  countIdenticalSince(senderId: string, hash: string, since: Date, excludeMessageId?: string): Promise<number>;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countLinks(bodyHtml: string, bodyText: string): number {
  const hrefs = [...bodyHtml.matchAll(/<a\b[^>]*href\s*=\s*(["'])([^"']+)\1[^>]*>/gi)]
    .map((match) => match[2]?.trim().toLocaleLowerCase('fr'))
    .filter((href): href is string => Boolean(href));
  const plainUrls = [...bodyText.matchAll(/\bhttps?:\/\/[^\s<>()]+/gi)]
    .map((match) => match[0].replace(/[.,!?;:]+$/, '').toLocaleLowerCase('fr'))
    .filter((url) => !hrefs.includes(url));
  return hrefs.length + plainUrls.length;
}

function uppercaseRatio(text: string): number {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length === 0) return 0;
  const uppercase = letters.filter((letter) => /\p{Lu}/u.test(letter)).length;
  return uppercase / letters.length;
}

/**
 * Évalue les contrôles RG19. Le service est volontairement indépendant du cycle de validation :
 * ValidationService l'appellera avant de créer une demande de validation ou de rejeter le message.
 */
export class AutoFilterService {
  constructor(
    private readonly rules: FilterRuleStore,
    private readonly settings: SettingsStore,
    private readonly messages: DuplicateMessageStore,
  ) {}

  async evaluate(input: AutoFilterInput): Promise<AutoFilterResult> {
    const [rules, configuredMaxLinks, configuredUppercaseRatio, configuredWindow] = await Promise.all([
      this.rules.findActive(),
      this.settings.getNumber(FILTER_MAX_LINKS_KEY, DEFAULT_FILTER_MAX_LINKS),
      this.settings.getNumber(FILTER_UPPERCASE_RATIO_KEY, DEFAULT_FILTER_UPPERCASE_RATIO),
      this.settings.getNumber(FILTER_DUPLICATE_WINDOW_MINUTES_KEY, DEFAULT_FILTER_DUPLICATE_WINDOW_MINUTES),
    ]);

    const maxLinks = Number.isFinite(configuredMaxLinks) ? Math.max(0, Math.floor(configuredMaxLinks)) : DEFAULT_FILTER_MAX_LINKS;
    const uppercaseThreshold = Number.isFinite(configuredUppercaseRatio) && configuredUppercaseRatio >= 0 && configuredUppercaseRatio <= 1
      ? configuredUppercaseRatio
      : DEFAULT_FILTER_UPPERCASE_RATIO;
    const duplicateWindowMinutes = Number.isFinite(configuredWindow) && configuredWindow > 0
      ? configuredWindow
      : DEFAULT_FILTER_DUPLICATE_WINDOW_MINUTES;

    const content = `${input.subject}\n${input.bodyText}`;
    const normalizedContent = content.toLocaleLowerCase('fr');
    const reasons: AutoFilterReason[] = [];

    for (const rule of rules) {
      try {
        if (rule.pattern.trim() === '') throw new Error('Empty filter pattern');
        if (rule.kind === 'WORD') {
          const wordPattern = new RegExp(`(^|[^\\p{L}\\p{N}_])${escapeRegExp(rule.pattern)}(?=$|[^\\p{L}\\p{N}_])`, 'iu');
          if (wordPattern.test(content)) {
            reasons.push({ code: 'FORBIDDEN_WORD', message: 'Le message contient un mot interdit.', ruleId: rule.id });
          }
        } else {
          const pattern = new RegExp(rule.pattern, 'iu');
          if (pattern.test(normalizedContent)) {
            reasons.push({ code: 'FORBIDDEN_PATTERN', message: 'Le message correspond à un motif interdit.', ruleId: rule.id });
          }
        }
      } catch {
        // Une règle invalide ne doit jamais faire passer silencieusement le message.
        reasons.push({ code: 'INVALID_FILTER_RULE', message: 'Une règle de filtrage active est invalide.', ruleId: rule.id });
      }
    }

    const linkCount = countLinks(input.bodyHtml, input.bodyText);
    if (linkCount > maxLinks) {
      reasons.push({
        code: 'TOO_MANY_LINKS',
        message: `Le message contient ${linkCount} liens ; le maximum autorisé est ${maxLinks}.`,
      });
    }

    const ratio = uppercaseRatio(content);
    if (ratio >= uppercaseThreshold && (content.match(/\p{L}/gu)?.length ?? 0) > 0) {
      reasons.push({
        code: 'EXCESSIVE_UPPERCASE',
        message: `Le texte contient ${(ratio * 100).toFixed(0)} % de lettres majuscules ; le seuil est ${(uppercaseThreshold * 100).toFixed(0)} %.`,
      });
    }

    const since = new Date((input.now ?? new Date()).getTime() - duplicateWindowMinutes * 60_000);
    const duplicateCount = await this.messages.countIdenticalSince(input.senderId, input.contentHash, since, input.excludeMessageId);
    if (duplicateCount > 0) {
      reasons.push({
        code: 'DUPLICATE_MESSAGE',
        message: `Un message identique a déjà été envoyé au cours des ${duplicateWindowMinutes} dernières minutes.`,
      });
    }

    return {
      passed: reasons.length === 0,
      reasons,
      metrics: { linkCount, uppercaseRatio: ratio, duplicateWindowMinutes },
    };
  }
}
