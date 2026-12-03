-- CreateTable
CREATE TABLE "workbook_column_setups" (
    "id" TEXT NOT NULL,
    "workbookId" TEXT NOT NULL,
    "viewId" TEXT,
    "columns" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workbook_column_setups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "workbook_column_setups_workbookId_viewId_key" ON "workbook_column_setups"("workbookId", "viewId");

-- AddForeignKey
ALTER TABLE "workbook_column_setups" ADD CONSTRAINT "workbook_column_setups_workbookId_fkey" FOREIGN KEY ("workbookId") REFERENCES "workbooks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workbook_column_setups" ADD CONSTRAINT "workbook_column_setups_viewId_fkey" FOREIGN KEY ("viewId") REFERENCES "workbook_views"("id") ON DELETE CASCADE ON UPDATE CASCADE;
