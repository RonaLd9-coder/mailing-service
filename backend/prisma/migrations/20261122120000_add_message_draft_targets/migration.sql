-- Module 8 : un brouillon conserve les destinataires tels que saisis (utilisateurs et étiquettes).
-- Les étiquettes ne sont développées en destinataires individuels qu'à l'envoi (RG11).
ALTER TABLE "Message" ADD COLUMN "draftTargets" JSONB;
