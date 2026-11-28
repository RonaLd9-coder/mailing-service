import { MAX_IMPORT_ROWS, parseUsersCsv } from '../src/services/UserCsvParser';

const csv = (text: string) => Buffer.from(text, 'utf8');

describe('parseUsersCsv', () => {
  it('lit un fichier avec virgules, e-mails en minuscules et rôles multiples', () => {
    const result = parseUsersCsv(
      csv('email,firstName,lastName,roles\nAWA@Test.local,Awa,Diallo,ELEVE\nmoussa@test.local,Moussa,Ba,PROFESSEUR|ADMINISTRATION\n'),
    );
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([
      { line: 2, email: 'awa@test.local', firstName: 'Awa', lastName: 'Diallo', roles: ['ELEVE'] },
      { line: 3, email: 'moussa@test.local', firstName: 'Moussa', lastName: 'Ba', roles: ['PROFESSEUR', 'ADMINISTRATION'] },
    ]);
  });

  it('détecte le point-virgule (Excel français) et accepte les en-têtes français', () => {
    const result = parseUsersCsv(csv('E-mail;Prénom;Nom;Rôle\nawa@test.local;Awa;Diallo;élève\n'));
    expect(result.errors).toEqual([]);
    expect(result.rows[0]).toMatchObject({ email: 'awa@test.local', firstName: 'Awa', lastName: 'Diallo', roles: ['ELEVE'] });
  });

  it('accepte la tabulation, le BOM UTF-8 et les fins de ligne Windows', () => {
    const result = parseUsersCsv(
      Buffer.from('﻿email\tprenom\tnom\troles\r\nawa@test.local\tAwa\tDiallo\tELEVE\r\n', 'utf8'),
    );
    expect(result.rows).toHaveLength(1);
  });

  it('lit un fichier enregistré en Windows-1252 sans corrompre les accents', () => {
    const latin1 = Buffer.from('email;prenom;nom;roles\nele@test.local;Zoé;Müller;ELEVE\n', 'latin1');
    const result = parseUsersCsv(latin1);
    expect(result.rows[0]).toMatchObject({ firstName: 'Zoé', lastName: 'Müller' });
  });

  it('utilise le rôle par défaut quand la colonne est absente ou vide', () => {
    const noColumn = parseUsersCsv(csv('email,prenom,nom\nawa@test.local,Awa,Diallo\n'), ['ELEVE']);
    expect(noColumn.rows[0]?.roles).toEqual(['ELEVE']);
    const emptyCell = parseUsersCsv(csv('email,prenom,nom,roles\nawa@test.local,Awa,Diallo,\n'), ['PROFESSEUR']);
    expect(emptyCell.rows[0]?.roles).toEqual(['PROFESSEUR']);
  });

  it('signale par ligne : e-mail invalide, nom manquant, rôle inconnu, rôle manquant, doublon', () => {
    const result = parseUsersCsv(
      csv(
        [
          'email,prenom,nom,roles',
          'pas-un-email,Awa,Diallo,ELEVE',
          'a@test.local,,Diallo,ELEVE',
          'b@test.local,Bob,Ba,DIRECTEUR',
          'c@test.local,Cathy,Cisse,',
          'd@test.local,Dan,Dia,ELEVE',
          'D@test.local,Dan,Dia,ELEVE',
        ].join('\n'),
      ),
    );
    expect(result.rows.map((row) => row.email)).toEqual(['d@test.local']);
    expect(result.errors.map((error) => error.line)).toEqual([2, 3, 4, 5, 7]);
    expect(result.errors[0]?.message).toBe('Adresse e-mail invalide.');
    expect(result.errors[1]?.message).toMatch(/^Prénom/);
    expect(result.errors[2]?.message).toMatch(/Rôle inconnu : « DIRECTEUR »/);
    expect(result.errors[3]?.message).toMatch(/Rôle manquant/);
    expect(result.errors[4]?.message).toMatch(/déjà présente à la ligne 6/);
  });

  it('ignore les lignes vides et garde la bonne numérotation', () => {
    const result = parseUsersCsv(csv('email,prenom,nom,roles\n\nawa@test.local,Awa,Diallo,ELEVE\n\nbad,x,y,ELEVE\n'));
    expect(result.rows[0]?.line).toBe(3);
    expect(result.errors[0]?.line).toBe(5);
  });

  it.each([
    ['fichier vide', '', 'CSV_EMPTY'],
    ['en-tête seul', 'email,prenom,nom,roles\n', 'CSV_EMPTY'],
    ['colonnes manquantes', 'email,prenom\nawa@test.local,Awa\n', 'CSV_MISSING_COLUMNS'],
    ['nombre de colonnes incohérent', 'email,prenom,nom,roles\nawa@test.local,Awa\n', 'CSV_MALFORMED'],
  ])('refuse tout le fichier : %s', (_label, content, code) => {
    expect(() => parseUsersCsv(csv(content))).toThrow(expect.objectContaining({ statusCode: 422, code }));
  });

  it('refuse un fichier binaire', () => {
    expect(() => parseUsersCsv(Buffer.from([0x50, 0x4b, 0x00, 0x03, 0x04]))).toThrow(
      expect.objectContaining({ statusCode: 422 }),
    );
  });

  it(`refuse plus de ${MAX_IMPORT_ROWS} lignes`, () => {
    const lines = ['email,prenom,nom,roles'];
    for (let i = 0; i <= MAX_IMPORT_ROWS; i += 1) lines.push(`u${i}@test.local,A,B,ELEVE`);
    expect(() => parseUsersCsv(csv(lines.join('\n')))).toThrow(expect.objectContaining({ code: 'CSV_TOO_MANY_ROWS' }));
  });

  it('accepte exactement la limite', () => {
    const lines = ['email,prenom,nom,roles'];
    for (let i = 0; i < MAX_IMPORT_ROWS; i += 1) lines.push(`u${i}@test.local,A,B,ELEVE`);
    expect(parseUsersCsv(csv(lines.join('\n'))).rows).toHaveLength(MAX_IMPORT_ROWS);
  });
});
