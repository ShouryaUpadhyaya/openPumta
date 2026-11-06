-- CreateEnum
CREATE TYPE "SpaceRefresh" AS ENUM ('NONE', 'DAILY', 'WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "SpaceView" AS ENUM ('NOTES', 'KANBAN');

-- CreateEnum
CREATE TYPE "SpacePageStart" AS ENUM ('TEMPLATE', 'CARRY_OVER');

-- AlterTable
ALTER TABLE "Space" ADD COLUMN     "kanbanColumns" JSONB,
ADD COLUMN     "newPageStart" "SpacePageStart" NOT NULL DEFAULT 'TEMPLATE',
ADD COLUMN     "refresh" "SpaceRefresh" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "template" JSONB,
ADD COLUMN     "view" "SpaceView" NOT NULL DEFAULT 'NOTES';

-- AlterTable
ALTER TABLE "TextBox" ADD COLUMN     "pageId" INTEGER;

-- CreateTable
CREATE TABLE "SpacePage" (
    "id" SERIAL NOT NULL,
    "spaceId" INTEGER NOT NULL,
    "refresh" "SpaceRefresh" NOT NULL,
    "periodStart" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpacePage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KanbanCard" (
    "id" SERIAL NOT NULL,
    "spaceId" INTEGER NOT NULL,
    "pageId" INTEGER,
    "columnId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "order" INTEGER NOT NULL DEFAULT 0,
    "deleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KanbanCard_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SpacePage_spaceId_refresh_periodStart_key" ON "SpacePage"("spaceId", "refresh", "periodStart");

-- CreateIndex
CREATE INDEX "KanbanCard_spaceId_pageId_deleted_idx" ON "KanbanCard"("spaceId", "pageId", "deleted");

-- CreateIndex
CREATE INDEX "KanbanCard_pageId_idx" ON "KanbanCard"("pageId");

-- CreateIndex
CREATE INDEX "TextBox_pageId_idx" ON "TextBox"("pageId");

-- AddForeignKey
ALTER TABLE "SpacePage" ADD CONSTRAINT "SpacePage_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KanbanCard" ADD CONSTRAINT "KanbanCard_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "Space"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KanbanCard" ADD CONSTRAINT "KanbanCard_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "SpacePage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TextBox" ADD CONSTRAINT "TextBox_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "SpacePage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
