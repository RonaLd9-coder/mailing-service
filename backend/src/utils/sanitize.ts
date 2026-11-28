import { createHash } from 'node:crypto';
import sanitizeHtml from 'sanitize-html';

/**
 * RG13 : liste blanche de ce que l'éditeur Tiptap peut produire. Tout le reste (scripts, styles, images,
 * formulaires, gestionnaires d'événements, liens javascript:) est supprimé côté serveur.
 */
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'code', 'pre', 'hr', 'a'],
  allowedAttributes: { a: ['href', 'target', 'rel'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesAppliedToAttributes: ['href'],
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  transformTags: {
    // Les liens s'ouvrent dans un nouvel onglet, sans transmettre l'origine de la page.
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...(attribs.href !== undefined ? { href: attribs.href } : {}), target: '_blank', rel: 'noopener noreferrer nofollow' },
    }),
  },
};

export function sanitizeMessageHtml(html: string): string {
  return sanitizeHtml(html, OPTIONS).trim();
}

const TEXT_ENTITIES: Array<[RegExp, string]> = [
  [/&lt;/g, '<'],
  [/&gt;/g, '>'],
  [/&quot;/g, '"'],
  [/&#39;/g, "'"],
  [/&amp;/g, '&'],
];

/** Texte brut d'un HTML déjà assaini : sert à la recherche, au filtre automatique et à la version texte de l'e-mail. */
export function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*hr\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|li|h[1-3]|blockquote|pre)\s*>/gi, '\n');
  let text = sanitizeHtml(withBreaks, { allowedTags: [], allowedAttributes: {} });
  for (const [pattern, replacement] of TEXT_ENTITIES) {
    text = text.replace(pattern, replacement);
  }
  return text
    .replace(/[ \t ]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Objet sur une seule ligne, sans caractère de contrôle (jamais de saut de ligne dans un en-tête d'e-mail). */
export function normalizeSubject(subject: string): string {
  return subject
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** RG19 : empreinte de l'objet et du texte, insensible à la casse et aux espaces, pour repérer les messages identiques. */
export function contentHash(subject: string, bodyText: string): string {
  const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, ' ').trim();
  return createHash('sha256').update(`${normalize(subject)}\n${normalize(bodyText)}`).digest('hex');
}
