-- Contrainte : une politique de quota vise soit un rôle, soit un utilisateur (jamais les deux, jamais aucun).
ALTER TABLE "QuotaPolicy"
  ADD CONSTRAINT "QuotaPolicy_role_xor_user_check"
  CHECK (("roleId" IS NULL) <> ("userId" IS NULL));

-- Recherche plein texte (RG39) : colonne calculée automatiquement à partir de l'objet et du corps.
-- L'expéditeur est ajouté par jointure dans la requête de recherche (module 12).
ALTER TABLE "Message"
  ADD COLUMN "searchVector" tsvector
  GENERATED ALWAYS AS (
    to_tsvector('french', coalesce("subject", '') || ' ' || coalesce("bodyText", ''))
  ) STORED;

CREATE INDEX "Message_searchVector_idx" ON "Message" USING GIN ("searchVector");