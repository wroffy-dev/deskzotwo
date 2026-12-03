-- The customer Insights tab (owner, 30 Nov 2026 — src/lib/customers/insights): account managers' remarks, the weekly
-- news watch, and the public news found with Deskzo AI's suggestion. New tables only.
CREATE TABLE "company_remarks" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'RELATIONSHIP',
    "body" TEXT NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "company_remarks_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "company_remarks_companyId_createdAt_idx" ON "company_remarks"("companyId", "createdAt");
ALTER TABLE "company_remarks" ADD CONSTRAINT "company_remarks_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "company_news_watch" (
    "companyId" TEXT NOT NULL,
    "byUserId" TEXT,
    "checkedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_news_watch_pkey" PRIMARY KEY ("companyId")
);
ALTER TABLE "company_news_watch" ADD CONSTRAINT "company_news_watch_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "company_news_items" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "source" TEXT,
    "publishedAt" TIMESTAMP(3),
    "summary" TEXT,
    "suggestion" TEXT,
    "action" TEXT NOT NULL DEFAULT 'NONE',
    "dismissedAt" TIMESTAMP(3),
    "actedAt" TIMESTAMP(3),
    "actedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_news_items_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "company_news_items_companyId_url_key" ON "company_news_items"("companyId", "url");
CREATE INDEX "company_news_items_companyId_publishedAt_idx" ON "company_news_items"("companyId", "publishedAt");
ALTER TABLE "company_news_items" ADD CONSTRAINT "company_news_items_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
