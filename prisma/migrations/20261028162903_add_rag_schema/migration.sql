-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateTable
CREATE TABLE "guideline_documents" (
    "id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "source_type" TEXT NOT NULL,
    "document_type" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "published_date" TIMESTAMP(3) NOT NULL,
    "file_size" INTEGER NOT NULL,
    "page_count" INTEGER NOT NULL,
    "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3) NOT NULL,
    "processing_ms" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "error" TEXT,

    CONSTRAINT "guideline_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guideline_chunks" (
    "id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "token_count" INTEGER NOT NULL,
    "chunk_index" INTEGER NOT NULL,
    "page_numbers" TEXT NOT NULL,
    "section_title" TEXT NOT NULL,
    "keywords" TEXT[],
    "embedding" vector(1536) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guideline_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rag_queries" (
    "id" TEXT NOT NULL,
    "application_id" TEXT,
    "session_id" TEXT,
    "user_message" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "retrieval_trigger" TEXT NOT NULL,
    "top_k" INTEGER NOT NULL,
    "retrieved_chunks" TEXT[],
    "similarity_scores" DECIMAL(5,4)[],
    "embedding_ms" INTEGER NOT NULL,
    "vector_search_ms" INTEGER NOT NULL,
    "total_retrieval_ms" INTEGER NOT NULL,
    "llm_latency_ms" INTEGER,
    "context_injected" BOOLEAN NOT NULL,
    "response_snippet" TEXT,
    "user_feedback" TEXT,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metadata" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "rag_queries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guideline_documents_source_type_idx" ON "guideline_documents"("source_type");

-- CreateIndex
CREATE INDEX "guideline_documents_document_type_idx" ON "guideline_documents"("document_type");

-- CreateIndex
CREATE INDEX "guideline_documents_status_idx" ON "guideline_documents"("status");

-- CreateIndex
CREATE INDEX "guideline_documents_uploaded_at_idx" ON "guideline_documents"("uploaded_at");

-- CreateIndex
CREATE UNIQUE INDEX "guideline_documents_file_name_version_key" ON "guideline_documents"("file_name", "version");

-- CreateIndex
CREATE INDEX "guideline_chunks_document_id_idx" ON "guideline_chunks"("document_id");

-- CreateIndex
CREATE INDEX "guideline_chunks_chunk_index_idx" ON "guideline_chunks"("chunk_index");

-- CreateIndex
CREATE INDEX "rag_queries_application_id_idx" ON "rag_queries"("application_id");

-- CreateIndex
CREATE INDEX "rag_queries_session_id_idx" ON "rag_queries"("session_id");

-- CreateIndex
CREATE INDEX "rag_queries_stage_idx" ON "rag_queries"("stage");

-- CreateIndex
CREATE INDEX "rag_queries_occurred_at_idx" ON "rag_queries"("occurred_at");

-- AddForeignKey
ALTER TABLE "guideline_chunks" ADD CONSTRAINT "guideline_chunks_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "guideline_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Create HNSW index for fast vector similarity search
CREATE INDEX guideline_chunks_embedding_idx ON guideline_chunks USING hnsw (embedding vector_cosine_ops);
