CREATE TABLE "Entry" ("key" TEXT PRIMARY KEY, "value" JSONB NOT NULL, "expires" TIMESTAMP(3));
CREATE INDEX "Entry_expires_idx" ON "Entry"("expires");
