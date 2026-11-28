import { replySubject } from '../src/domain/messages';
import { contentHash, htmlToText, normalizeSubject, sanitizeMessageHtml } from '../src/utils/sanitize';

describe('sanitizeMessageHtml (RG13)', () => {
  it('garde la mise en forme produite par l\'éditeur', () => {
    const html = '<h2>Titre</h2><p>Un <strong>texte</strong> <em>riche</em> <u>souligné</u></p><ul><li>un</li><li>deux</li></ul><blockquote>cité</blockquote>';
    expect(sanitizeMessageHtml(html)).toBe(html);
  });

  it('supprime les scripts avec leur contenu, les styles et les gestionnaires d\'événements', () => {
    const html = '<p onclick="alert(1)" style="color:red">Salut</p><script>alert(1)</script><style>p{}</style>';
    expect(sanitizeMessageHtml(html)).toBe('<p>Salut</p>');
  });

  it('supprime les images, iframes, formulaires et balises inconnues mais garde leur texte', () => {
    const out = sanitizeMessageHtml('<img src="http://x/a.png"><iframe src="http://x"></iframe><form><input><button>Go</button></form><marquee>Hop</marquee>');
    expect(out).not.toMatch(/<(img|iframe|form|input|button|marquee)/i);
    expect(out).toContain('Go');
    expect(out).toContain('Hop');
  });

  it('neutralise les liens javascript: et data:, garde http, https et mailto', () => {
    expect(sanitizeMessageHtml('<a href="javascript:alert(1)">x</a>')).not.toContain('javascript');
    expect(sanitizeMessageHtml('<a href="data:text/html;base64,AAAA">x</a>')).not.toContain('data:');
    expect(sanitizeMessageHtml('<a href="//evil.example/x">x</a>')).not.toContain('evil.example');
    expect(sanitizeMessageHtml('<a href="https://univ.example/a">x</a>')).toContain('href="https://univ.example/a"');
    expect(sanitizeMessageHtml('<a href="mailto:a@b.fr">x</a>')).toContain('href="mailto:a@b.fr"');
  });

  it('force target et rel sur les liens, même si l\'auteur en met d\'autres', () => {
    const out = sanitizeMessageHtml('<a href="https://univ.example" target="_self" rel="opener">x</a>');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer nofollow"');
    expect(out).not.toContain('opener"');
  });

  it('échappe les balises écrites comme du texte', () => {
    expect(sanitizeMessageHtml('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>')).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  });
});

describe('htmlToText', () => {
  it('sépare les paragraphes et les listes, décode les entités', () => {
    expect(htmlToText('<p>Bonjour &amp; bienvenue</p><p>Ligne&nbsp;2<br>suite</p><ul><li>a</li><li>b</li></ul>')).toBe(
      'Bonjour & bienvenue\nLigne 2\nsuite\na\nb',
    );
  });

  it('un message sans texte donne une chaîne vide', () => {
    expect(htmlToText('<p> </p><p><br></p>')).toBe('');
    expect(htmlToText(sanitizeMessageHtml('<script>x</script>'))).toBe('');
  });

  it('un texte qui ressemble à du HTML reste du texte', () => {
    expect(htmlToText(sanitizeMessageHtml('<p>a &lt; b &gt; c</p>'))).toBe('a < b > c');
  });
});

describe('normalizeSubject et empreinte (RG19)', () => {
  it('l\'objet tient sur une ligne, sans caractère de contrôle', () => {
    expect(normalizeSubject('  Réunion\r\nBcc: x@y.fr \t demain\u0000 ')).toBe('Réunion Bcc: x@y.fr demain');
  });

  it('même empreinte malgré la casse et les espaces ; empreinte différente si le texte change', () => {
    expect(contentHash('Réunion', 'Bonjour  à tous')).toBe(contentHash(' réunion ', 'bonjour à\ntous'));
    expect(contentHash('Réunion', 'Bonjour')).not.toBe(contentHash('Réunion', 'Bonsoir'));
    expect(contentHash('A', 'B')).not.toBe(contentHash('B', 'A'));
  });

  it('replySubject n\'ajoute « Re: » qu\'une fois et respecte les 200 caractères', () => {
    expect(replySubject('Réunion')).toBe('Re: Réunion');
    expect(replySubject('Re: Réunion')).toBe('Re: Réunion');
    expect(replySubject('RE : Réunion')).toBe('RE : Réunion');
    expect(replySubject('x'.repeat(200))).toHaveLength(200);
  });
});
