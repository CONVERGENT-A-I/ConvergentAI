/**
 * embeddings.ts
 * OpenAI Embeddings API wrapper with caching and rate limiting
 */

import OpenAI from 'openai';

// LRU Cache for embeddings (reduce redundant API calls)
class EmbeddingCache {
  private cache: Map<string, number[]>;
  private maxSize: number;

  constructor(maxSize = 500) {
    this.cache = new Map();
    this.maxSize = maxSize;
  }

  get(text: string): number[] | undefined {
    return this.cache.get(text);
  }

  set(text: string, embedding: number[]): void {
    // LRU eviction: if full, remove oldest entry
    if (this.cache.size >= this.maxSize) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        this.cache.delete(firstKey);
      }
    }
    this.cache.set(text, embedding);
  }

  has(text: string): boolean {
    return this.cache.has(text);
  }

  clear(): void {
    this.cache.clear();
  }

  size(): number {
    return this.cache.size;
  }
}

// Singleton cache instance
const embeddingCache = new EmbeddingCache(
  parseInt(process.env.RAG_EMBED_CACHE_SIZE || '500', 10)
);

// OpenAI client (lazy initialization)
let openaiClient: OpenAI | null = null;

function getOpenAIClient(): OpenAI {
  if (!openaiClient) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error('OPENAI_API_KEY not found in environment variables');
    }
    openaiClient = new OpenAI({ apiKey });
  }
  return openaiClient;
}

/**
 * Generate embedding for a single text using OpenAI API
 * @param text - Text to embed
 * @returns Embedding vector (1536 dimensions for text-embedding-3-small)
 */
export async function generateEmbedding(text: string): Promise<number[]> {
  const startTime = Date.now();

  // Check cache first
  if (embeddingCache.has(text)) {
    console.log('[RAG] Embedding cache hit');
    const cachedEmbedding = embeddingCache.get(text);
    if (cachedEmbedding) {
      return cachedEmbedding;
    }
  }

  try {
    const client = getOpenAIClient();
    const model = process.env.RAG_EMBED_MODEL || 'text-embedding-3-small';

    const response = await client.embeddings.create({
      model,
      input: text,
      encoding_format: 'float',
    });

    const embedding = response.data[0]?.embedding;
    if (!embedding) {
      throw new Error('No embedding returned from OpenAI API');
    }
    const latencyMs = Date.now() - startTime;

    console.log(`[RAG] Generated embedding in ${latencyMs}ms (model: ${model})`);

    // Cache the result
    embeddingCache.set(text, embedding);

    return embedding;
  } catch (error: any) {
    console.error('[RAG] Embedding generation failed:', error.message);
    throw new Error(`Failed to generate embedding: ${error.message}`);
  }
}

/**
 * Generate embeddings for multiple texts in batch (more efficient)
 * @param texts - Array of texts to embed
 * @returns Array of embedding vectors
 */
export async function generateEmbeddingsBatch(
  texts: string[]
): Promise<number[][]> {
  const startTime = Date.now();

  // Check which texts are already cached
  const uncachedTexts: string[] = [];
  const uncachedIndices: number[] = [];
  const results: number[][] = new Array(texts.length);

  texts.forEach((text, idx) => {
    if (embeddingCache.has(text)) {
      const cached = embeddingCache.get(text);
      if (cached) {
        results[idx] = cached;
      }
    } else {
      uncachedTexts.push(text);
      uncachedIndices.push(idx);
    }
  });

  // If all cached, return immediately
  if (uncachedTexts.length === 0) {
    console.log('[RAG] All embeddings from cache');
    return results;
  }

  try {
    const client = getOpenAIClient();
    const model = process.env.RAG_EMBED_MODEL || 'text-embedding-3-small';

    const response = await client.embeddings.create({
      model,
      input: uncachedTexts,
      encoding_format: 'float',
    });

    // Map responses back to original positions and cache them
    response.data.forEach((item, idx) => {
      const originalIdx = uncachedIndices[idx];
      if (originalIdx !== undefined && uncachedTexts[idx]) {
        const embedding = item.embedding;
        results[originalIdx] = embedding;
        embeddingCache.set(uncachedTexts[idx], embedding);
      }
    });

    const latencyMs = Date.now() - startTime;
    console.log(
      `[RAG] Generated ${uncachedTexts.length} embeddings in ${latencyMs}ms (${(latencyMs / uncachedTexts.length).toFixed(0)}ms avg)`
    );

    return results;
  } catch (error: any) {
    console.error('[RAG] Batch embedding generation failed:', error.message);
    throw new Error(`Failed to generate embeddings: ${error.message}`);
  }
}

