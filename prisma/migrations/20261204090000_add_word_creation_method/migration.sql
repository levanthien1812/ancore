BEGIN;

CREATE TYPE "WordCreationMethod" AS ENUM ('MANUAL', 'AI_GENERATED', 'DICTIONARY_API', 'CAMBRIDGE_IMPORT');

-- PostgreSQL supplies the original default to rows that predate the column.
ALTER TABLE "Word" ADD COLUMN "creationMethod" "WordCreationMethod" NOT NULL DEFAULT 'CAMBRIDGE_IMPORT';
ALTER TABLE "Word" ALTER COLUMN "creationMethod" SET DEFAULT 'MANUAL';

COMMIT;
