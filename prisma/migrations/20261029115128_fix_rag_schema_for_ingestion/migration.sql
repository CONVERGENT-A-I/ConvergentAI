/*
  Warnings:

  - You are about to drop the column `chunk_index` on the `guideline_chunks` table. All the data in the column will be lost.
  - You are about to drop the column `created_at` on the `guideline_chunks` table. All the data in the column will be lost.
  - You are about to drop the column `document_id` on the `guideline_chunks` table. All the data in the column will be lost.
  - You are about to drop the column `keywords` on the `guideline_chunks` table. All the data in the column will be lost.
  - You are about to drop the column `page_numbers` on the `guideline_chunks` table. All the data in the column will be lost.
  - You are about to drop the column `section_title` on the `guideline_chunks` table. All the data in the column will be lost.
  - You are about to drop the column `token_count` on the `guideline_chunks` table. All the data in the column will be lost.
  - You are about to drop the column `updated_at` on the `guideline_chunks` table. All the data in the column will be lost.
  - You are about to drop the column `document_type` on the `guideline_documents` table. All the data in the column will be lost.
  - You are about to drop the column `error` on the `guideline_documents` table. All the data in the column will be lost.
  - You are about to drop the column `file_name` on the `guideline_documents` table. All the data in the column will be lost.
  - You are about to drop the column `file_size` on the `guideline_documents` table. All the data in the column will be lost.
  - You are about to drop the column `page_count` on the `guideline_documents` table. All the data in the column will be lost.
  - You are about to drop the column `processed_at` on the `guideline_documents` table. All the data in the column will be lost.
  - You are about to drop the column `processing_ms` on the `guideline_documents` table. All the data in the column will be lost.
  - You are about to drop the column `published_date` on the `guideline_documents` table. All the data in the column will be lost.
  - You are about to drop the column `source_type` on the `guideline_documents` table. All the data in the column will be lost.
  - You are about to drop the column `status` on the `guideline_documents` table. All the data in the column will be lost.
  - You are about to drop the column `uploaded_at` on the `guideline_documents` table. All the data in the column will be lost.
  - You are about to drop the column `application_id` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `context_injected` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `embedding_ms` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `llm_latency_ms` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `metadata` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `occurred_at` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `response_snippet` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `retrieval_trigger` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `retrieved_chunks` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `session_id` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `similarity_scores` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `top_k` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `total_retrieval_ms` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `user_feedback` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `user_message` on the `rag_queries` table. All the data in the column will be lost.
  - You are about to drop the column `vector_search_ms` on the `rag_queries` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[documentId,contentHash]` on the table `guideline_chunks` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[source,documentName,version]` on the table `guideline_documents` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `chunkIndex` to the `guideline_chunks` table without a default value. This is not possible if the table is not empty.
  - Added the required column `contentHash` to the `guideline_chunks` table without a default value. This is not possible if the table is not empty.
  - Added the required column `documentId` to the `guideline_chunks` table without a default value. This is not possible if the table is not empty.
  - Added the required column `source` to the `guideline_chunks` table without a default value. This is not possible if the table is not empty.
  - Added the required column `tokenCount` to the `guideline_chunks` table without a default value. This is not possible if the table is not empty.
  - Added the required column `documentName` to the `guideline_documents` table without a default value. This is not possible if the table is not empty.
  - Added the required column `effectiveDate` to the `guideline_documents` table without a default value. This is not possible if the table is not empty.
  - Added the required column `source` to the `guideline_documents` table without a default value. This is not possible if the table is not empty.
  - Added the required column `updatedAt` to the `guideline_documents` table without a default value. This is not possible if the table is not empty.
  - Added the required column `query` to the `rag_queries` table without a default value. This is not possible if the table is not empty.
  - Added the required column `retrievedChunks` to the `rag_queries` table without a default value. This is not possible if the table is not empty.

*/
-- DropForeignKey
ALTER TABLE "guideline_chunks" DROP CONSTRAINT "guideline_chunks_document_id_fkey";

-- DropIndex
DROP INDEX "guideline_chunks_chunk_index_idx";

-- DropIndex
DROP INDEX "guideline_chunks_document_id_idx";

-- DropIndex
DROP INDEX "guideline_documents_document_type_idx";

-- DropIndex
DROP INDEX "guideline_documents_file_name_version_key";

-- DropIndex
DROP INDEX "guideline_documents_source_type_idx";

-- DropIndex
DROP INDEX "guideline_documents_status_idx";

-- DropIndex
DROP INDEX "guideline_documents_uploaded_at_idx";

-- DropIndex
DROP INDEX "rag_queries_application_id_idx";

-- DropIndex
DROP INDEX "rag_queries_occurred_at_idx";

-- DropIndex
DROP INDEX "rag_queries_session_id_idx";

-- DropIndex
DROP INDEX "rag_queries_stage_idx";

-- AlterTable
ALTER TABLE "guideline_chunks" DROP COLUMN "chunk_index",
DROP COLUMN "created_at",
DROP COLUMN "document_id",
DROP COLUMN "keywords",
DROP COLUMN "page_numbers",
DROP COLUMN "section_title",
DROP COLUMN "token_count",
DROP COLUMN "updated_at",
ADD COLUMN     "chunkIndex" INTEGER NOT NULL,
ADD COLUMN     "chunkType" TEXT NOT NULL DEFAULT 'text',
ADD COLUMN     "contentHash" TEXT NOT NULL,
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "crossRefs" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "documentId" TEXT NOT NULL,
ADD COLUMN     "embedding" vector(1536),
ADD COLUMN     "embeddingModel" TEXT,
ADD COLUMN     "headingPath" TEXT,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "metadata" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "pageEnd" INTEGER,
ADD COLUMN     "pageStart" INTEGER,
ADD COLUMN     "sectionId" TEXT,
ADD COLUMN     "source" TEXT NOT NULL,
ADD COLUMN     "tokenCount" INTEGER NOT NULL;

-- AlterTable
ALTER TABLE "guideline_documents" DROP COLUMN "document_type",
DROP COLUMN "error",
DROP COLUMN "file_name",
DROP COLUMN "file_size",
DROP COLUMN "page_count",
DROP COLUMN "processed_at",
DROP COLUMN "processing_ms",
DROP COLUMN "published_date",
DROP COLUMN "source_type",
DROP COLUMN "status",
DROP COLUMN "uploaded_at",
ADD COLUMN     "documentName" TEXT NOT NULL,
ADD COLUMN     "documentUrl" TEXT,
ADD COLUMN     "effectiveDate" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "fileHash" TEXT,
ADD COLUMN     "ingestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "pageCount" INTEGER,
ADD COLUMN     "source" TEXT NOT NULL,
ADD COLUMN     "supersededAt" TIMESTAMP(3),
ADD COLUMN     "supersededBy" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL;

-- AlterTable
ALTER TABLE "rag_queries" DROP COLUMN "application_id",
DROP COLUMN "context_injected",
DROP COLUMN "embedding_ms",
DROP COLUMN "llm_latency_ms",
DROP COLUMN "metadata",
DROP COLUMN "occurred_at",
DROP COLUMN "response_snippet",
DROP COLUMN "retrieval_trigger",
DROP COLUMN "retrieved_chunks",
DROP COLUMN "session_id",
DROP COLUMN "similarity_scores",
DROP COLUMN "top_k",
DROP COLUMN "total_retrieval_ms",
DROP COLUMN "user_feedback",
DROP COLUMN "user_message",
DROP COLUMN "vector_search_ms",
ADD COLUMN     "applicationId" TEXT,
ADD COLUMN     "cacheHit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "embeddingLatencyMs" INTEGER,
ADD COLUMN     "injected" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "query" TEXT NOT NULL,
ADD COLUMN     "retrievedChunks" JSONB NOT NULL,
ADD COLUMN     "searchLatencyMs" INTEGER,
ADD COLUMN     "sessionId" TEXT,
ADD COLUMN     "topScore" DOUBLE PRECISION,
ADD COLUMN     "totalLatencyMs" INTEGER,
ADD COLUMN     "triggerReason" TEXT,
ADD COLUMN     "triggered" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "userFeedback" TEXT,
ALTER COLUMN "stage" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "guideline_chunks_documentId_chunkIndex_idx" ON "guideline_chunks"("documentId", "chunkIndex");

-- CreateIndex
CREATE INDEX "guideline_chunks_source_isActive_idx" ON "guideline_chunks"("source", "isActive");

-- CreateIndex
CREATE INDEX "guideline_chunks_sectionId_idx" ON "guideline_chunks"("sectionId");

-- CreateIndex
CREATE UNIQUE INDEX "guideline_chunks_documentId_contentHash_key" ON "guideline_chunks"("documentId", "contentHash");

-- CreateIndex
CREATE INDEX "guideline_documents_source_isActive_idx" ON "guideline_documents"("source", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "guideline_documents_source_documentName_version_key" ON "guideline_documents"("source", "documentName", "version");

-- CreateIndex
CREATE INDEX "rag_queries_sessionId_idx" ON "rag_queries"("sessionId");

-- CreateIndex
CREATE INDEX "rag_queries_createdAt_idx" ON "rag_queries"("createdAt");

-- CreateIndex
CREATE INDEX "rag_queries_topScore_idx" ON "rag_queries"("topScore");

-- AddForeignKey
ALTER TABLE "guideline_chunks" ADD CONSTRAINT "guideline_chunks_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "guideline_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
