/*
  Warnings:

  - You are about to drop the column `embedding` on the `guideline_chunks` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "guideline_chunks_embedding_idx";

-- AlterTable
ALTER TABLE "guideline_chunks" DROP COLUMN "embedding";
