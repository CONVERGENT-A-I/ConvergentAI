/**
 * vector-search.ts
 * Vector similarity search using pgvector and Prisma
 */

import { PrismaClient } from '../../../src/generated/prisma/index.js';
import { generateEmbedding } from './embeddings.js';

const prisma = new PrismaClient();

export interface SearchResult {
  chunkId: string;
  documentId: string;
  content: string;
  sectionTitle: string;
  pageNumbers: string;
  similarity: number;
  tokenCount: number;
  sourceType: string;
  documentType: string;
  chunkIndex?: number;
  sectionId?: string;
  isSibling?: boolean;
}

/**
 * Perform vector similarity search against guideline chunks
 * @param queryText - User's question or message
 * @param topK - Number of results to return (default 3)
 * @param minSimilarity - Minimum cosine similarity threshold (default 0.35)
 * @returns Array of search results with metadata
 */
export async function vectorSearch(
  queryText: string,
  topK = 3,
  minSimilarity = 0.35
): Promise<{ results: SearchResult[]; embeddingMs: number; searchMs: number }> {
  const embeddingStart = Date.now();

  // Prepend context prefix to align query with document-prefixed chunk embeddings
  const prefixedQuery = `Fannie Mae Selling Guide\n\n${queryText}`;
  const queryEmbedding = await generateEmbedding(prefixedQuery);
  const embeddingMs = Date.now() - embeddingStart;

  const searchStart = Date.now();

  // Format embedding for PostgreSQL
  const embeddingStr = `[${queryEmbedding.join(',')}]`;

  try {
    // Raw SQL query using pgvector cosine similarity
    // Note: 1 - (embedding <=> query) gives similarity (higher = more similar)
    const results: any[] = await prisma.$queryRawUnsafe(
      `
      SELECT
        gc.id as "chunkId",
        gc."documentId",
        gc.content,
        gc."headingPath" as "sectionTitle",
        gc."sectionId",
        gc."chunkIndex",
        COALESCE(gc."pageStart"::text, '') as "pageNumbers",
        gc."tokenCount",
        gd.source as "sourceType",
        gd."documentName" as "documentType",
        1 - (gc.embedding <=> $1::vector) as similarity
      FROM guideline_chunks gc
      JOIN guideline_documents gd ON gc."documentId" = gd.id
      WHERE gd."isActive" = true AND gc."isActive" = true
      ORDER BY gc.embedding <=> $1::vector
      LIMIT $2
      `,
      embeddingStr,
      topK
    );

    const searchMs = Date.now() - searchStart;

    // Filter by minimum similarity and format results
    const filteredResults: SearchResult[] = results
      .filter((row) => row.similarity >= minSimilarity)
      .map((row) => ({
        chunkId: row.chunkId,
        documentId: row.documentId,
        content: row.content,
        sectionTitle: row.sectionTitle || 'Unknown Section',
        pageNumbers: row.pageNumbers || '?',
        similarity: parseFloat(row.similarity.toFixed(4)),
        tokenCount: row.tokenCount,
        sourceType: row.sourceType,
        documentType: row.documentType,
        chunkIndex: row.chunkIndex,
        sectionId: row.sectionId,
      }));

    // Fetch sibling chunks (adjacent chunkIndex in same section) to capture
    // exclusion rules and sub-clauses that chunking may have split from the
    // primary matched chunk.
    const siblings = await fetchSiblingChunks(filteredResults);
    const existingIds = new Set(filteredResults.map(r => r.chunkId));
    const newSiblings = siblings.filter(s => !existingIds.has(s.chunkId));

    // Interleave siblings immediately after their parent so context reads in order
    const mergedResults: SearchResult[] = [];
    for (const primary of filteredResults) {
      mergedResults.push(primary);
      const attached = newSiblings.filter(
        s => s.documentId === primary.documentId &&
             s.sectionId === primary.sectionId
      );
      // Sort siblings by chunkIndex so prev chunk comes before next chunk
      attached.sort((a, b) => (a.chunkIndex ?? 0) - (b.chunkIndex ?? 0));
      mergedResults.push(...attached);
    }

    console.log(
      `[RAG] Vector search: ${filteredResults.length} primary + ${newSiblings.length} sibling chunks above ${minSimilarity} threshold (${searchMs}ms)`
    );

    return {
      results: mergedResults,
      embeddingMs,
      searchMs,
    };
  } catch (error: any) {
    console.error('[RAG] Vector search failed:', error.message);
    throw new Error(`Vector search failed: ${error.message}`);
  }
}

/**
 * Fetch the next adjacent chunk (chunkIndex + 1) for each primary result.
 * Continuations (exclusion clauses, "however" conditions) almost always follow
 * the matched chunk, so we prefer +1 over -1 to keep quality while halving cost.
 * Uses a single raw SQL batch query instead of Prisma OR tree.
 */
async function fetchSiblingChunks(primaryResults: SearchResult[]): Promise<SearchResult[]> {
  const eligible = primaryResults.filter(
    r => r.chunkIndex !== undefined && r.sectionId
  );
  if (eligible.length === 0) return [];

  const UUID_RE = /^[0-9a-f-]{36}$/i;
  const tuples = eligible
    .filter(r => UUID_RE.test(r.documentId))
    .map(
      r => `('${r.documentId}', '${r.sectionId!.replace(/'/g, "''")}', ${Math.floor(r.chunkIndex! + 1)})`
    );
  if (tuples.length === 0) return [];

  const rows: any[] = await prisma.$queryRawUnsafe(`
    SELECT
      gc.id,
      gc."documentId",
      gc.content,
      gc."headingPath",
      gc."pageStart",
      gc."tokenCount",
      gc."chunkIndex",
      gc."sectionId",
      gd.source       AS "sourceType",
      gd."documentName" AS "documentType"
    FROM guideline_chunks gc
    JOIN guideline_documents gd ON gc."documentId" = gd.id
    WHERE gc."isActive" = true
      AND ("documentId", "sectionId", "chunkIndex") IN (${tuples.join(',')})
  `);

  return rows.map(row => {
    const parent = eligible.find(
      r => r.documentId === row.documentId &&
           r.sectionId === row.sectionId &&
           r.chunkIndex! + 1 === row.chunkIndex
    );
    return {
      chunkId: row.id,
      documentId: row.documentId,
      content: row.content,
      sectionTitle: row.headingPath || 'Unknown Section',
      pageNumbers: row.pageStart?.toString() ?? '?',
      similarity: parent ? parseFloat((parent.similarity * 0.95).toFixed(4)) : 0,
      tokenCount: row.tokenCount,
      sourceType: row.sourceType,
      documentType: row.documentType,
      chunkIndex: row.chunkIndex,
      sectionId: row.sectionId ?? '',
      isSibling: true,
    };
  });
}

