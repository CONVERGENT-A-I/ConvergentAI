/**
 * RAG Pipeline Configuration
 * 
 * All tunables in one place for easy adjustment during Phase 8 evaluation.
 */

import * as dotenv from 'dotenv';
import * as path from 'path';
import { fileURLToPath } from 'url';

// ESM __dirname equivalent
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
dotenv.config({ path: path.join(__dirname, '../../.env') });

export interface RagConfig {
  // Feature flags
  enabled: boolean;
  shadowMode: boolean;

  // Retrieval parameters
  topK: number;
  topKCandidates: number; // Fetch more, keep best topK that fit
  minSimilarity: number;
  maxContextTokens: number;

  // Embedding configuration
  embedModel: string;
  embedDims: number;
  embedCacheSize: number;

  // Trigger configuration
  eligibleStages: string[];

  // Chunking parameters (tunable)
  targetTokens: number;
  maxTokens: number;
  minTokens: number;
  overlapTokens: number;

  // API keys
  openaiApiKey: string;
  databaseUrl: string;
}

function parseEnvInt(key: string, defaultValue: number): number {
  const val = process.env[key];
  return val ? parseInt(val, 10) : defaultValue;
}

function parseEnvFloat(key: string, defaultValue: number): number {
  const val = process.env[key];
  return val ? parseFloat(val) : defaultValue;
}

function parseEnvBool(key: string, defaultValue: boolean): boolean {
  const val = process.env[key];
  if (!val) return defaultValue;
  return val.toLowerCase() === 'true' || val === '1';
}

function parseEnvArray(key: string, defaultValue: string[]): string[] {
  const val = process.env[key];
  return val ? val.split(',').map(s => s.trim()) : defaultValue;
}

export const config: RagConfig = {
  // Feature flags
  enabled: parseEnvBool('RAG_ENABLED', false),
  shadowMode: parseEnvBool('RAG_SHADOW_MODE', true),

  // Retrieval parameters
  topK: parseEnvInt('RAG_TOP_K', 3),
  topKCandidates: parseEnvInt('RAG_TOP_K_CANDIDATES', 6),
  minSimilarity: parseEnvFloat('RAG_MIN_SIMILARITY', 0.57),
  maxContextTokens: parseEnvInt('RAG_MAX_CONTEXT_TOKENS', 1200),

  // Embedding configuration
  embedModel: process.env.RAG_EMBED_MODEL || 'text-embedding-3-small',
  embedDims: parseEnvInt('RAG_EMBED_DIMS', 1536),
  embedCacheSize: parseEnvInt('RAG_EMBED_CACHE_SIZE', 500),

  // Trigger configuration
  // Every stage the flow uses ('3A' = login/soft pull/pre-fill, '5' = transfer and after the loan officer call).
  eligibleStages: parseEnvArray('RAG_ELIGIBLE_STAGES', ['0', '1', '2', '2.5', '3', '3A', '3B', '4', '5']),

  // Chunking parameters (starting values - tune in Phase 8)
  targetTokens: parseEnvInt('RAG_TARGET_TOKENS', 500),
  maxTokens: parseEnvInt('RAG_MAX_TOKENS', 800),
  minTokens: parseEnvInt('RAG_MIN_TOKENS', 120),
  overlapTokens: parseEnvInt('RAG_OVERLAP_TOKENS', 70),

  // API keys (required)
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  databaseUrl: process.env.DATABASE_URL || '',
};

// Validation
export function validateConfig(): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!config.openaiApiKey) {
    errors.push('OPENAI_API_KEY is required (uncomment in .env)');
  }

  if (!config.databaseUrl) {
    errors.push('DATABASE_URL is required');
  }

  if (config.embedDims !== 1536 && config.embedModel === 'text-embedding-3-small') {
    errors.push('text-embedding-3-small requires 1536 dimensions');
  }

  if (config.maxTokens < config.targetTokens) {
    errors.push('RAG_MAX_TOKENS must be >= RAG_TARGET_TOKENS');
  }

  if (config.minTokens > config.targetTokens) {
    errors.push('RAG_MIN_TOKENS must be <= RAG_TARGET_TOKENS');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

// Export for logging/debugging
export function printConfig(): void {
  console.log('🔧 RAG Configuration:');
  console.log(`   Enabled: ${config.enabled}`);
  console.log(`   Shadow Mode: ${config.shadowMode}`);
  console.log(`   Top-K: ${config.topK} (fetch ${config.topKCandidates} candidates)`);
  console.log(`   Min Similarity: ${config.minSimilarity}`);
  console.log(`   Max Context Tokens: ${config.maxContextTokens}`);
  console.log(`   Embedding: ${config.embedModel} (${config.embedDims}d)`);
  console.log(`   Cache Size: ${config.embedCacheSize}`);
  console.log(`   Eligible Stages: ${config.eligibleStages.join(', ')}`);
  console.log(`   Chunk Size: target=${config.targetTokens}, max=${config.maxTokens}, min=${config.minTokens}`);
  console.log(`   Overlap: ${config.overlapTokens} tokens`);
  
  const validation = validateConfig();
  if (!validation.valid) {
    console.error('\n❌ Configuration Errors:');
    validation.errors.forEach(err => console.error(`   - ${err}`));
  } else {
    console.log('   ✅ Configuration valid');
  }
}
