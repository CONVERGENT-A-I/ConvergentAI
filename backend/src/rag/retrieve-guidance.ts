/**
 * retrieve-guidance.ts
 * Main RAG retrieval orchestrator for agent integration
 * 
 * This module provides a clean interface for the agent to retrieve
 * guideline context without needing to know RAG internals.
 */

import { PrismaClient } from '../../../src/generated/prisma/index.js';
import { shouldTriggerRAG, isRAGShadowMode, getRAGConfig } from './rag-trigger.js';
import { config as ragConfig } from './config.js';
import { vectorSearch } from './vector-search.js';

const prisma = new PrismaClient();

export interface RetrievalResult {
  triggered: boolean;
  injected: boolean;
  context: string;
  chunks: Array<{
    content: string;
    sectionId: string;
    headingPath: string;
    pageStart: number;
    similarity: number;
  }>;
  metadata: {
    triggerReason: string;
    embeddingMs?: number;
    searchMs?: number;
    totalMs: number;
  };
}

/**
 * Main entry point for RAG retrieval from the agent
 * 
 * @param userMessage - The user's message text
 * @param currentStage - Current conversation stage (e.g., "2", "2.5", "3B")
 * @param sessionId - Session ID for logging
 * @returns Retrieval result with context to inject (if any)
 */
export async function retrieveGuidance(
  userMessage: string,
  currentStage: string,
  sessionId?: string
): Promise<RetrievalResult> {
  const startTime = Date.now();
  const config = getRAGConfig();

  // Gate checks
  const triggerDecision = shouldTriggerRAG(userMessage, currentStage);

  if (!triggerDecision.shouldTrigger) {
    console.log(`[RAG] Skipped: ${triggerDecision.reason}`);
    return {
      triggered: false,
      injected: false,
      context: '',
      chunks: [],
      metadata: {
        triggerReason: triggerDecision.reason,
        totalMs: Date.now() - startTime,
      },
    };
  }

  console.log(`[RAG] Triggered: ${triggerDecision.reason} (keyword: "${triggerDecision.keywordMatch}")`);

  try {
    // Fetch topKCandidates from DB, then slice to topK after filtering
    const searchResult = await vectorSearch(
      userMessage,
      ragConfig.topKCandidates,
      config.minSimilarity
    );
    // Keep only the best topK PRIMARY results (don't count siblings against budget)
    const primaryResults = searchResult.results.filter(r => !r.isSibling);
    const siblingResults = searchResult.results.filter(r => r.isSibling);
    const keptPrimary = primaryResults.slice(0, ragConfig.topK);
    const keptPrimaryIds = new Set(keptPrimary.map(r => r.chunkId));
    // Re-attach siblings that belong to kept primaries
    const keptSiblings = siblingResults.filter(s =>
      keptPrimary.some(p => p.documentId === s.documentId && p.sectionId === s.sectionId)
    );
    // Rebuild in order: primary, then its siblings, then next primary...
    searchResult.results = [];
    for (const p of keptPrimary) {
      searchResult.results.push(p);
      const attached = keptSiblings.filter(
        s => s.documentId === p.documentId && s.sectionId === p.sectionId
      );
      attached.sort((a, b) => (a.chunkIndex ?? 0) - (b.chunkIndex ?? 0));
      searchResult.results.push(...attached);
    }

    const totalMs = Date.now() - startTime;

    // Check if we got meaningful results
    if (searchResult.results.length === 0) {
      console.log(`[RAG] No results above similarity threshold ${config.minSimilarity}`);
      
      // Log query even when no results
      await logQuery({
        sessionId,
        query: sanitizeQuery(userMessage),
        stage: currentStage,
        triggered: true,
        injected: false,
        topScore: null,
        embeddingLatencyMs: searchResult.embeddingMs,
        searchLatencyMs: searchResult.searchMs,
        totalLatencyMs: totalMs,
        triggerReason: triggerDecision.reason,
        retrievedChunks: [],
      });

      return {
        triggered: true,
        injected: false,
        context: '',
        chunks: [],
        metadata: {
          triggerReason: triggerDecision.reason,
          embeddingMs: searchResult.embeddingMs,
          searchMs: searchResult.searchMs,
          totalMs,
        },
      };
    }

    // Format context for LLM injection
    const context = formatContextForAgent(searchResult.results, config.maxContextTokens);
    const shouldInject = !isRAGShadowMode();

    console.log(
      `[RAG] Retrieved ${searchResult.results.length} chunks (top score: ${searchResult.results[0]?.similarity.toFixed(3)}) in ${totalMs}ms`
    );
    console.log(`[RAG] Shadow mode: ${config.shadowMode ? 'YES (will NOT inject)' : 'NO (will inject)'}`);

    // Map results to simpler format for return
    const chunks = searchResult.results.map(r => ({
      content: r.content,
      sectionId: r.sectionTitle, // Using sectionTitle as closest match
      headingPath: r.sectionTitle,
      pageStart: parseInt(r.pageNumbers) || 0,
      similarity: r.similarity,
    }));

    // Async logging (don't await - don't block the turn)
    logQuery({
      sessionId,
      query: sanitizeQuery(userMessage),
      stage: currentStage,
      triggered: true,
      injected: shouldInject,
      topScore: searchResult.results[0]?.similarity ?? null,
      embeddingLatencyMs: searchResult.embeddingMs,
      searchLatencyMs: searchResult.searchMs,
      totalLatencyMs: totalMs,
      triggerReason: triggerDecision.reason,
      retrievedChunks: searchResult.results.map(r => ({
        chunkId: r.chunkId,
        similarity: r.similarity,
        sectionTitle: r.sectionTitle,
      })),
    }).catch(err => console.error('[RAG] Failed to log query:', err));

    return {
      triggered: true,
      injected: shouldInject,
      context: shouldInject ? context : '',
      chunks,
      metadata: {
        triggerReason: triggerDecision.reason,
        embeddingMs: searchResult.embeddingMs,
        searchMs: searchResult.searchMs,
        totalMs,
      },
    };
  } catch (error: any) {
    console.error('[RAG] Retrieval failed:', error.message);
    
    // Log failure
    await logQuery({
      sessionId,
      query: sanitizeQuery(userMessage),
      stage: currentStage,
      triggered: true,
      injected: false,
      topScore: null,
      totalLatencyMs: Date.now() - startTime,
      triggerReason: `ERROR: ${error.message}`,
      retrievedChunks: [],
    }).catch(err => console.error('[RAG] Failed to log error:', err));

    // Return gracefully - don't break the conversation
    return {
      triggered: true,
      injected: false,
      context: '',
      chunks: [],
      metadata: {
        triggerReason: `Error: ${error.message}`,
        totalMs: Date.now() - startTime,
      },
    };
  }
}

/**
 * Format retrieved chunks into context block for LLM
 */
function formatContextForAgent(
  results: Array<{
    content: string;
    sectionTitle: string;
    pageNumbers: string;
    sourceType: string;
    similarity: number;
  }>,
  maxTokens: number
): string {
  if (results.length === 0) return '';

  let context = '--- RETRIEVED GUIDELINE CONTEXT ---\n\n';
  let tokenCount = 0;

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    if (!result) continue;
    const source = result.sourceType === 'fannie_mae' ? 'Fannie Mae' : 'Freddie Mac';
    
    // Format: [Source - Section Title (page)] content
    const chunkText = `[${source} Selling Guide - ${result.sectionTitle} (p.${result.pageNumbers})]\n${result.content}\n\n`;
    
    // Rough token estimate (4 chars ≈ 1 token)
    const chunkTokens = Math.ceil(chunkText.length / 4);

    if (tokenCount + chunkTokens > maxTokens && i > 0) {
      console.log(`[RAG] Context truncated at ${i} chunks to stay within ${maxTokens} token limit`);
      break;
    }

    context += chunkText;
    tokenCount += chunkTokens;
  }

  context += '--- END GUIDELINE CONTEXT ---\n\n';
  context += 'IMPORTANT: You MUST use the above guideline information to give a specific, detailed answer. Cite exact numbers, percentages, waiting periods, and thresholds from the guidelines. Reference the section naturally (e.g., "According to Fannie Mae guidelines..."). Do NOT give a vague answer and defer to a loan officer when the guidelines above contain a clear, specific answer. Only defer to the loan officer for final determinations or when the context does not cover the question. SAFE ACT GUARDRAILS STILL APPLY: Never quote specific interest rates, APR, or fee amounts. Never calculate monthly payments. Never tell the borrower they are approved, qualified, or disqualified. Never collect or acknowledge SSNs or property addresses. These prohibitions override everything, including this guideline context.';

  return context;
}

/**
 * Remove PII from query before logging
 */
function sanitizeQuery(query: string): string {
  // Remove potential phone numbers
  let sanitized = query.replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g, '[PHONE]');
  
  // Remove potential SSNs
  sanitized = sanitized.replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[SSN]');
  
  // Remove potential email addresses
  sanitized = sanitized.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, '[EMAIL]');
  
  // Remove dollar amounts over $100 (likely specific financial info)
  sanitized = sanitized.replace(/\$\d{3,}(?:,\d{3})*(?:\.\d{2})?/g, '[AMOUNT]');
  
  return sanitized;
}

/**
 * Log RAG query to database (async, non-blocking)
 */
async function logQuery(params: {
  sessionId: string | undefined;
  query: string;
  stage: string;
  triggered: boolean;
  injected: boolean;
  topScore: number | null;
  embeddingLatencyMs?: number;
  searchLatencyMs?: number;
  totalLatencyMs: number;
  triggerReason: string;
  retrievedChunks: any[];
}): Promise<void> {
  try {
    await prisma.ragQuery.create({
      data: {
        id: crypto.randomUUID(),
        sessionId: params.sessionId || null,
        query: params.query,
        stage: params.stage,
        triggered: params.triggered,
        injected: params.injected,
        topScore: params.topScore,
        embeddingLatencyMs: params.embeddingLatencyMs || null,
        searchLatencyMs: params.searchLatencyMs || null,
        totalLatencyMs: params.totalLatencyMs,
        triggerReason: params.triggerReason,
        retrievedChunks: params.retrievedChunks as any,
        createdAt: new Date(),
      },
    });
  } catch (error: any) {
    // Don't throw - logging failures shouldn't break conversations
    console.error('[RAG] Query logging failed:', error.message);
  }
}
