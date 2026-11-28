/** Contrat OpenAPI de l'API publique du service d'e-mailing. */
const secured = [{ bearerAuth: [] }];
const jsonBody = (description: string) => ({
  required: true,
  content: { 'application/json': { schema: { type: 'object', additionalProperties: true }, description } },
});
const ok = { description: 'Opération effectuée avec succès.' };
const unauthorized = { description: 'Authentification requise ou session invalide.' };
const forbidden = { description: 'Rôle insuffisant pour effectuer cette opération.' };
const invalid = { description: 'Données invalides ou paramètres incorrects.' };

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: "Service d'e-mailing universitaire — API",
    version: '1.0.0',
    description:
      "API REST du service de messagerie universitaire. Les utilisateurs communiquent entre comptes autorisés de l'université ; les messages sont conservés dans l'application et leurs copies sont acheminées par le worker SMTP.",
    contact: { name: 'Équipe du projet' },
  },
  servers: [{ url: '/api', description: 'API servie par le même hôte que le frontend' }],
  tags: [
    { name: 'Santé' }, { name: 'Authentification' }, { name: 'Profil' }, { name: 'Utilisateurs' },
    { name: 'Annuaire' }, { name: 'Messages' }, { name: 'Pièces jointes' }, { name: 'Dossiers' },
    { name: 'Étiquettes' }, { name: 'Validations' }, { name: 'Quotas' }, { name: 'Bannissements' },
    { name: 'Notifications' }, { name: 'Filtres' }, { name: 'Administration' }, { name: 'Annonces' },
  ],
  paths: {
    '/health': { get: { tags: ['Santé'], summary: 'Vérifier API, PostgreSQL et Redis', responses: { '200': ok, '503': { description: 'Un composant est indisponible.' } } } },
    '/auth/login': { post: { tags: ['Authentification'], summary: 'Ouvrir une session', requestBody: jsonBody('Identifiants de connexion.'), responses: { '200': ok, '401': unauthorized, '429': { description: 'Trop de tentatives.' } } } },
    '/auth/refresh': { post: { tags: ['Authentification'], summary: 'Renouveler la session à partir du cookie', responses: { '200': ok, '401': unauthorized, '429': { description: 'Trop de tentatives.' } } } },
    '/auth/logout': { post: { tags: ['Authentification'], summary: 'Fermer la session', responses: { '200': ok } } },
    '/auth/invitations/{token}': { get: { tags: ['Authentification'], summary: 'Consulter une invitation', parameters: [{ name: 'token', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok, '404': { description: 'Invitation introuvable ou expirée.' } } } },
    '/auth/activate': { post: { tags: ['Authentification'], summary: 'Activer un compte invité', requestBody: jsonBody("Jeton d'invitation et mot de passe."), responses: { '200': ok, '400': invalid } } },
    '/me': { get: { tags: ['Profil'], summary: 'Consulter le compte connecté', security: secured, responses: { '200': ok, '401': unauthorized } } },
    '/me/profile': {
      get: { tags: ['Profil'], summary: 'Consulter son profil et sa signature', security: secured, responses: { '200': ok, '401': unauthorized } },
      patch: { tags: ['Profil'], summary: 'Modifier sa signature', security: secured, requestBody: jsonBody('Signature (2 000 caractères maximum).'), responses: { '200': ok, '400': invalid, '401': unauthorized } },
    },
    '/users': {
      get: { tags: ['Utilisateurs'], summary: 'Lister les utilisateurs', security: secured, responses: { '200': ok, '401': unauthorized, '403': forbidden } },
      post: { tags: ['Utilisateurs'], summary: 'Créer un utilisateur', security: secured, requestBody: jsonBody('Informations du nouvel utilisateur.'), responses: { '201': ok, '400': invalid, '403': forbidden } },
    },
    '/users/import': { post: { tags: ['Utilisateurs'], summary: 'Importer des utilisateurs depuis un CSV', security: secured, responses: { '200': ok, '400': invalid, '403': forbidden } } },
    '/users/{id}': {
      get: { tags: ['Utilisateurs'], summary: 'Consulter un utilisateur', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden, '404': { description: 'Utilisateur introuvable.' } } },
      patch: { tags: ['Utilisateurs'], summary: 'Modifier un utilisateur', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: jsonBody('Champs modifiables.'), responses: { '200': ok, '400': invalid, '403': forbidden } },
    },
    '/users/{id}/roles': { post: { tags: ['Utilisateurs'], summary: 'Ajouter un rôle à un utilisateur', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: jsonBody('Code du rôle.'), responses: { '200': ok, '403': forbidden } } },
    '/users/{id}/roles/{roleCode}': { delete: { tags: ['Utilisateurs'], summary: 'Retirer un rôle à un utilisateur', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'roleCode', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': ok, '403': forbidden } } },
    '/users/{id}/tags': { post: { tags: ['Utilisateurs'], summary: 'Associer une étiquette à un utilisateur', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: jsonBody('Identifiant de l’étiquette.'), responses: { '200': ok, '403': forbidden } } },
    '/users/{id}/tags/{tagId}': { delete: { tags: ['Utilisateurs'], summary: 'Retirer une étiquette à un utilisateur', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'tagId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden } } },
    '/users/{id}/disable': { post: { tags: ['Utilisateurs'], summary: 'Désactiver un compte', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden } } },
    '/users/{id}/enable': { post: { tags: ['Utilisateurs'], summary: 'Réactiver un compte', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden } } },
    '/users/{id}/invitation': { post: { tags: ['Utilisateurs'], summary: 'Renvoyer une invitation', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden } } },
    '/directory/users': { get: { tags: ['Annuaire'], summary: "Rechercher les utilisateurs de l'université", security: secured, responses: { '200': ok, '401': unauthorized } } },
    '/directory/groups': { get: { tags: ['Annuaire'], summary: 'Lister les groupes disponibles', security: secured, responses: { '200': ok, '401': unauthorized } } },
    '/directory/resolve': { post: { tags: ['Annuaire'], summary: 'Résoudre les destinataires', security: secured, requestBody: jsonBody('Listes TO, CC et BCC.'), responses: { '200': ok, '400': invalid, '401': unauthorized } } },
    '/messages': {
      get: { tags: ['Messages'], summary: 'Lister les messages de la boîte', security: secured, responses: { '200': ok, '401': unauthorized } },
      post: { tags: ['Messages'], summary: 'Envoyer un message', security: secured, requestBody: jsonBody('Contenu, sujet et destinataires.'), responses: { '202': { description: 'Message accepté pour traitement.' }, '400': invalid, '401': unauthorized, '429': { description: "Limite d'envoi atteinte." } } },
    },
    '/messages/drafts': { post: { tags: ['Messages'], summary: 'Créer un brouillon', security: secured, requestBody: jsonBody('Contenu du brouillon.'), responses: { '201': ok, '400': invalid } } },
    '/messages/{id}': {
      get: { tags: ['Messages'], summary: 'Lire un message', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden, '404': { description: 'Message introuvable.' } } },
      put: { tags: ['Messages'], summary: 'Modifier un brouillon', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: jsonBody('Contenu modifié.'), responses: { '200': ok, '400': invalid } },
      delete: { tags: ['Messages'], summary: 'Supprimer un brouillon', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok } },
    },
    '/messages/{id}/star': { patch: { tags: ['Messages'], summary: 'Modifier le statut étoilé', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: jsonBody('État étoilé.'), responses: { '200': ok } } },
    '/messages/{id}/trash': { post: { tags: ['Messages'], summary: 'Placer un message dans la corbeille', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok } }, delete: { tags: ['Messages'], summary: 'Supprimer définitivement sa copie depuis la corbeille', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden } } },
    '/messages/{id}/restore': { post: { tags: ['Messages'], summary: 'Restaurer un message', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok } } },
    '/messages/{id}/reply': { post: { tags: ['Messages'], summary: 'Répondre à un message', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: jsonBody('Contenu de la réponse.'), responses: { '202': ok, '400': invalid, '401': unauthorized } } },
    '/messages/{id}/reply-suggestion': { get: { tags: ['Messages'], summary: 'Obtenir les informations utiles pour répondre', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok } } },
    '/messages/{id}/attachments': {
      post: {
        tags: ['Pièces jointes'], summary: 'Ajouter des pièces jointes', security: secured,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: { type: 'object', properties: { files: { type: 'array', items: { type: 'string', format: 'binary' } } } },
            },
          },
        },
        responses: { '201': ok, '400': invalid },
      },
    },
    '/messages/{id}/attachments/{attachmentId}': {
      get: { tags: ['Pièces jointes'], summary: 'Télécharger une pièce jointe', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'attachmentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Fichier téléchargé.' }, '404': { description: 'Fichier introuvable.' } } },
      delete: { tags: ['Pièces jointes'], summary: 'Supprimer une pièce jointe', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'attachmentId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok } },
    },
    '/folders': { get: { tags: ['Dossiers'], summary: 'Lister ses dossiers', security: secured, responses: { '200': ok } }, post: { tags: ['Dossiers'], summary: 'Créer un dossier', security: secured, requestBody: jsonBody('Nom du dossier.'), responses: { '201': ok, '400': invalid } } },
    '/folders/{id}': { patch: { tags: ['Dossiers'], summary: 'Renommer un dossier', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: jsonBody('Nouveau nom.'), responses: { '200': ok } }, delete: { tags: ['Dossiers'], summary: 'Supprimer un dossier', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok } } },
    '/folders/{id}/messages': { get: { tags: ['Dossiers'], summary: 'Lister les messages d’un dossier', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok } } },
    '/folders/messages/{messageId}/folder': { patch: { tags: ['Dossiers'], summary: 'Déplacer un message vers un dossier', security: secured, parameters: [{ name: 'messageId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: jsonBody('Identifiant du dossier cible.'), responses: { '200': ok, '400': invalid } } },
    '/tags': { get: { tags: ['Étiquettes'], summary: 'Lister les étiquettes', security: secured, responses: { '200': ok } }, post: { tags: ['Étiquettes'], summary: 'Créer une étiquette (administrateur)', security: secured, requestBody: jsonBody('Nom et paramètres de l’étiquette.'), responses: { '201': ok, '403': forbidden } } },
    '/validations/pending': { get: { tags: ['Validations'], summary: 'Lister les messages en attente', security: secured, responses: { '200': ok, '403': forbidden } } },
    '/validations/{id}/correction': {
      get: { tags: ['Validations'], summary: 'Consulter une demande de correction', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden, '404': { description: 'Demande introuvable.' } } },
      put: { tags: ['Validations'], summary: 'Modifier le message en attente', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: jsonBody('Contenu corrigé.'), responses: { '200': ok, '400': invalid } },
    },
    '/validations/{id}/resubmit': { post: { tags: ['Validations'], summary: 'Renvoyer un message corrigé en validation', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '202': ok, '400': invalid } } },
    '/validations/{id}/decision': { post: { tags: ['Validations'], summary: 'Approuver ou rejeter un message', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: jsonBody('Décision de validation.'), responses: { '200': ok, '400': invalid, '403': forbidden, '409': { description: 'Une décision a déjà été prise.' } } } },
    '/quotas/roles': { get: { tags: ['Quotas'], summary: 'Consulter les quotas par rôle', security: secured, responses: { '200': ok, '403': forbidden } } },
    '/quotas/roles/{role}': { put: { tags: ['Quotas'], summary: 'Modifier le quota d’un rôle', security: secured, parameters: [{ name: 'role', in: 'path', required: true, schema: { type: 'string' } }], requestBody: jsonBody('Politique de quota.'), responses: { '200': ok, '400': invalid, '403': forbidden } } },
    '/quotas/users/{userId}': {
      put: { tags: ['Quotas'], summary: 'Définir un quota individuel', security: secured, parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: jsonBody('Politique de quota individuelle.'), responses: { '200': ok, '403': forbidden } },
      delete: { tags: ['Quotas'], summary: 'Supprimer un quota individuel', security: secured, parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden } },
    },
    '/quotas/users/{userId}/usage': { get: { tags: ['Quotas'], summary: 'Consulter la consommation de quota', security: secured, parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden } } },
    '/quotas/global': { get: { tags: ['Quotas'], summary: 'Consulter le plafond global', security: secured, responses: { '200': ok, '403': forbidden } }, put: { tags: ['Quotas'], summary: 'Modifier le plafond global', security: secured, requestBody: jsonBody('Plafond global.'), responses: { '200': ok, '403': forbidden } } },
    '/bans': { get: { tags: ['Bannissements'], summary: 'Lister les bannissements (administrateur)', security: secured, responses: { '200': ok, '403': forbidden } }, post: { tags: ['Bannissements'], summary: 'Créer un bannissement', security: secured, requestBody: jsonBody('Utilisateur, motif et durée.'), responses: { '201': ok, '400': invalid, '403': forbidden } } },
    '/bans/{id}/lift': { post: { tags: ['Bannissements'], summary: 'Lever un bannissement', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden } } },
    '/bans/me': { get: { tags: ['Bannissements'], summary: 'Consulter son bannissement actif', security: secured, responses: { '200': ok, '401': unauthorized } } },
    '/notifications': { get: { tags: ['Notifications'], summary: 'Lister ses notifications', security: secured, responses: { '200': ok } } },
    '/notifications/read-all': { post: { tags: ['Notifications'], summary: 'Marquer toutes les notifications comme lues', security: secured, responses: { '200': ok } } },
    '/notifications/{id}/read': { patch: { tags: ['Notifications'], summary: 'Marquer une notification comme lue', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok } } },
    '/filter-rules': { get: { tags: ['Filtres'], summary: 'Lister les règles de filtrage', security: secured, responses: { '200': ok, '403': forbidden } }, post: { tags: ['Filtres'], summary: 'Créer une règle de filtrage', security: secured, requestBody: jsonBody('Règle de filtrage.'), responses: { '201': ok, '400': invalid, '403': forbidden } } },
    '/filter-rules/{id}': { patch: { tags: ['Filtres'], summary: 'Modifier une règle de filtrage', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: jsonBody('Champs modifiés.'), responses: { '200': ok, '400': invalid, '403': forbidden } }, delete: { tags: ['Filtres'], summary: 'Supprimer une règle de filtrage', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden } } },
    '/tags/{id}': {
      patch: { tags: ['Étiquettes'], summary: 'Modifier une étiquette', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: jsonBody('Champs modifiés.'), responses: { '200': ok, '403': forbidden } },
      delete: { tags: ['Étiquettes'], summary: 'Supprimer une étiquette', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden } },
    },
    '/admin/statistics': { get: { tags: ['Administration'], summary: 'Consulter les statistiques', security: secured, responses: { '200': ok, '403': forbidden } } },
    '/admin/audit': { get: { tags: ['Administration'], summary: 'Consulter le journal d’audit', security: secured, responses: { '200': ok, '403': forbidden } } },
    '/admin/settings': { get: { tags: ['Administration'], summary: 'Consulter les paramètres du système', security: secured, responses: { '200': ok, '403': forbidden } }, patch: { tags: ['Administration'], summary: 'Modifier les paramètres du système', security: secured, requestBody: jsonBody('Paramètres autorisés.'), responses: { '200': ok, '400': invalid, '403': forbidden } } },
    '/admin/messages': { get: { tags: ['Administration'], summary: 'Parcourir les messages (lecture administrative auditée)', security: secured, responses: { '200': ok, '403': forbidden } } },
    '/admin/messages/{id}': { get: { tags: ['Administration'], summary: 'Lire un message en tant qu’administrateur (action auditée)', security: secured, parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': ok, '403': forbidden, '404': { description: 'Message introuvable.' } } } },
    '/announcements': { post: { tags: ['Annonces'], summary: 'Publier une annonce officielle', security: secured, requestBody: jsonBody('Contenu et destinataires de l’annonce.'), responses: { '202': ok, '400': invalid, '403': forbidden } } },
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Jeton d’accès JWT transmis dans l’en-tête Authorization: Bearer. Le jeton de rafraîchissement est conservé dans un cookie httpOnly.' },
    },
    responses: { Unauthorized: unauthorized, Forbidden: forbidden, InvalidInput: invalid },
  },
} as const;
