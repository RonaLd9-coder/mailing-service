const TEMPLATE = [
  'email;prenom;nom;roles',
  'awa.diallo@exemple.com;Awa;Diallo;ELEVE',
  'fatou.sow@exemple.com;Fatou;Sow;PROFESSEUR',
  '',
].join('\r\n');

/** Modèle de fichier d'import : séparateur « ; » (Excel français), UTF-8 avec BOM pour garder les accents. */
export function downloadCsvTemplate(): void {
  const blob = new Blob(['﻿', TEMPLATE], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'modele-comptes.csv';
  link.click();
  URL.revokeObjectURL(url);
}
