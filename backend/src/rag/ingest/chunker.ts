/**
 * Structure-Aware Chunker
 * 
 * Chunks sections along semantic boundaries (paragraphs, lists, tables)
 * while respecting token limits and preserving context.
 */

import { encode } from 'gpt-tokenizer';
import { config } from '../config.js';
import type { DetectedSection, GuidelineSource } from './structure.js';
import { extractCrossReferences } from './structure.js';
import { createHash } from 'crypto';

export interface Chunk {
  content: string; // Clean text for LLM
  contentForEmbedding: string; // Includes context header
  sectionId: string;
  headingPath: string;
  pageStart: number;
  pageEnd: number;
  tokenCount: number;
  contentHash: string;
  chunkIndex: number;
  chunkType: 'text' | 'table' | 'list';
  crossRefs: string[];
  metadata: Record<string, any>;
}

interface Block {
  type: 'paragraph' | 'list' | 'table' | 'heading';
  text: string;
  tokens: number;
}

/**
 * Chunk all sections
 */
export function chunkSections(
  sections: DetectedSection[],
  source: GuidelineSource,
  documentName: string,
  version: string
): Chunk[] {
  const allChunks: Chunk[] = [];
  let globalChunkIndex = 0;
  
  for (const section of sections) {
    const sectionChunks = chunkSection(
      section,
      source,
      documentName,
      version,
      globalChunkIndex
    );
    
    allChunks.push(...sectionChunks);
    globalChunkIndex += sectionChunks.length;
  }
  
  return allChunks;
}

/**
 * Chunk a single section
 */
function chunkSection(
  section: DetectedSection,
  source: GuidelineSource,
  documentName: string,
  version: string,
  startIndex: number
): Chunk[] {
  // Parse section into blocks
  const blocks = parseBlocks(section.text);
  const totalTokens = blocks.reduce((sum, b) => sum + b.tokens, 0);
  
  // Case 1: Entire section fits in one chunk
  if (totalTokens <= config.maxTokens) {
    return [createChunk({
      content: section.text,
      section,
      source,
      documentName,
      version,
      chunkIndex: startIndex,
      chunkType: detectChunkType(blocks),
    })];
  }
  
  // Case 2: Tiny section - merge with siblings if possible
  // (caller should handle this at section level)
  if (totalTokens < config.minTokens) {
    return [createChunk({
      content: section.text,
      section,
      source,
      documentName,
      version,
      chunkIndex: startIndex,
      chunkType: detectChunkType(blocks),
      metadata: { belowMinimum: true },
    })];
  }
  
  // Case 3: Large section - split at block boundaries
  return splitLargeSection(
    blocks,
    section,
    source,
    documentName,
    version,
    startIndex
  );
}

/**
 * Parse text into semantic blocks
 */
function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const paragraphs = text.split('\n\n').filter(p => p.trim().length > 0);
  
  for (const para of paragraphs) {
    const trimmed = para.trim();
    
    // Detect table (simple heuristic: multiple lines with | or tabs)
    if (/\|/.test(trimmed) || /\t.*\t/.test(trimmed)) {
      const lines = trimmed.split('\n');
      if (lines.length >= 2) {
        blocks.push({
          type: 'table',
          text: trimmed,
          tokens: countTokens(trimmed),
        });
        continue;
      }
    }
    
    // Detect list
    if (/^[\-•\*]/.test(trimmed) || /^\d+[\.\)]/.test(trimmed) || /^[a-z][\.\)]/.test(trimmed)) {
      blocks.push({
        type: 'list',
        text: trimmed,
        tokens: countTokens(trimmed),
      });
      continue;
    }
    
    // Detect heading (all caps, short, or starts with section ID)
    if ((trimmed === trimmed.toUpperCase() && trimmed.length < 60) ||
        /^[A-Z]\d+-\d+-\d+/.test(trimmed) ||
        /^Chapter \d+/.test(trimmed)) {
      blocks.push({
        type: 'heading',
        text: trimmed,
        tokens: countTokens(trimmed),
      });
      continue;
    }
    
    // Default: paragraph
    const tokens = countTokens(trimmed);
    
    // If paragraph is oversized, split it into sentences
    if (tokens > config.maxTokens) {
      const subBlocks = splitOversizedParagraph(trimmed);
      blocks.push(...subBlocks);
    } else {
      blocks.push({
        type: 'paragraph',
        text: trimmed,
        tokens,
      });
    }
  }
  
  return blocks;
}

/**
 * Split an oversized paragraph into smaller blocks at sentence boundaries
 */
function splitOversizedParagraph(text: string): Block[] {
  const blocks: Block[] = [];
  
  // Split into sentences (basic approach: period + space/newline)
  const sentences = text.split(/(?<=[.!?])\s+/).filter(s => s.trim().length > 0);
  
  let currentText = '';
  let currentTokens = 0;
  
  for (const sentence of sentences) {
    const sentenceTokens = countTokens(sentence);
    
    // If single sentence exceeds max, split it further (last resort)
    if (sentenceTokens > config.maxTokens) {
      // Save current accumulation if any
      if (currentText) {
        blocks.push({
          type: 'paragraph',
          text: currentText.trim(),
          tokens: currentTokens,
        });
        currentText = '';
        currentTokens = 0;
      }
      
      // Split at character level (approximate)
      const subBlocks = splitAtCharacterLevel(sentence);
      blocks.push(...subBlocks);
      continue;
    }
    
    // Check if adding this sentence would exceed target
    if (currentTokens + sentenceTokens > config.targetTokens && currentText) {
      // Save current block
      blocks.push({
        type: 'paragraph',
        text: currentText.trim(),
        tokens: currentTokens,
      });
      currentText = sentence + ' ';
      currentTokens = sentenceTokens;
    } else {
      // Accumulate sentence
      currentText += sentence + ' ';
      currentTokens += sentenceTokens;
    }
    
    // Force split if we hit max tokens
    if (currentTokens >= config.maxTokens) {
      blocks.push({
        type: 'paragraph',
        text: currentText.trim(),
        tokens: currentTokens,
      });
      currentText = '';
      currentTokens = 0;
    }
  }
  
  // Add final block
  if (currentText.trim()) {
    blocks.push({
      type: 'paragraph',
      text: currentText.trim(),
      tokens: currentTokens,
    });
  }
  
  return blocks;
}

/**
 * Last resort: split at character level (for extremely long sentences)
 */
function splitAtCharacterLevel(text: string): Block[] {
  const blocks: Block[] = [];
  const words = text.split(/\s+/);
  
  let currentText = '';
  let currentTokens = 0;
  
  for (const word of words) {
    const wordWithSpace = word + ' ';
    const wordTokens = countTokens(wordWithSpace);
    
    if (currentTokens + wordTokens > config.targetTokens && currentText) {
      blocks.push({
        type: 'paragraph',
        text: currentText.trim(),
        tokens: currentTokens,
      });
      currentText = wordWithSpace;
      currentTokens = wordTokens;
    } else {
      currentText += wordWithSpace;
      currentTokens += wordTokens;
    }
    
    // Force split at max tokens
    if (currentTokens >= config.maxTokens) {
      blocks.push({
        type: 'paragraph',
        text: currentText.trim(),
        tokens: currentTokens,
      });
      currentText = '';
      currentTokens = 0;
    }
  }
  
  // Add final block
  if (currentText.trim()) {
    blocks.push({
      type: 'paragraph',
      text: currentText.trim(),
      tokens: currentTokens,
    });
  }
  
  return blocks;
}

/**
 * Split large section into chunks at block boundaries
 */
function splitLargeSection(
  blocks: Block[],
  section: DetectedSection,
  source: GuidelineSource,
  documentName: string,
  version: string,
  startIndex: number
): Chunk[] {
  const chunks: Chunk[] = [];
  let currentBlocks: Block[] = [];
  let currentTokens = 0;
  
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (!block) continue;
    
    // Special handling for tables: never split, even if oversized
    if (block.type === 'table') {
      // Save current chunk if any
      if (currentBlocks.length > 0) {
        chunks.push(createChunkFromBlocks({
          blocks: currentBlocks,
          section,
          source,
          documentName,
          version,
          chunkIndex: startIndex + chunks.length,
        }));
        currentBlocks = [];
        currentTokens = 0;
      }
      
      // Add table as its own chunk; flag if it exceeds maxTokens
      const tableMetadata: Record<string, any> = {};
      if (block.tokens > config.maxTokens) {
        console.warn(`[chunker] Oversized table chunk: ${block.tokens} tokens (max ${config.maxTokens}) in section ${section.sectionId}`);
        tableMetadata.oversized = true;
      }
      chunks.push(createChunkFromBlocks({
        blocks: [block],
        section,
        source,
        documentName,
        version,
        chunkIndex: startIndex + chunks.length,
        chunkType: 'table',
        metadata: tableMetadata,
      }));
      continue;
    }
    
    // Check if adding this block would exceed target
    if (currentTokens + block.tokens > config.targetTokens && currentBlocks.length > 0) {
      // Save current chunk
      chunks.push(createChunkFromBlocks({
        blocks: currentBlocks,
        section,
        source,
        documentName,
        version,
        chunkIndex: startIndex + chunks.length,
      }));
      
      // Start new chunk with overlap
      const overlapBlocks = getOverlapBlocks(currentBlocks);
      currentBlocks = overlapBlocks;
      currentTokens = overlapBlocks.reduce((sum, b) => sum + b.tokens, 0);
    }
    
    // Add block to current chunk
    currentBlocks.push(block);
    currentTokens += block.tokens;
    
    // If we've hit max tokens, force a split
    if (currentTokens >= config.maxTokens && i < blocks.length - 1) {
      chunks.push(createChunkFromBlocks({
        blocks: currentBlocks,
        section,
        source,
        documentName,
        version,
        chunkIndex: startIndex + chunks.length,
      }));
      
      const overlapBlocks = getOverlapBlocks(currentBlocks);
      currentBlocks = overlapBlocks;
      currentTokens = overlapBlocks.reduce((sum, b) => sum + b.tokens, 0);
    }
  }
  
  // Add final chunk
  if (currentBlocks.length > 0) {
    chunks.push(createChunkFromBlocks({
      blocks: currentBlocks,
      section,
      source,
      documentName,
      version,
      chunkIndex: startIndex + chunks.length,
    }));
  }
  
  return chunks;
}

/**
 * Get overlap blocks (last paragraph that fits in overlap budget)
 */
function getOverlapBlocks(blocks: Block[]): Block[] {
  const overlap: Block[] = [];
  let tokens = 0;
  
  // Iterate from end, keep full paragraphs
  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i];
    if (!block) continue;
    
    // Only overlap paragraphs (not tables/lists)
    if (block.type !== 'paragraph') {
      break;
    }
    
    if (tokens + block.tokens <= config.overlapTokens) {
      overlap.unshift(block);
      tokens += block.tokens;
    } else {
      break;
    }
  }
  
  return overlap;
}

/**
 * Create chunk from blocks
 */
function createChunkFromBlocks(params: {
  blocks: Block[];
  section: DetectedSection;
  source: GuidelineSource;
  documentName: string;
  version: string;
  chunkIndex: number;
  chunkType?: 'text' | 'table' | 'list';
  metadata?: Record<string, any>;
}): Chunk {
  const content = params.blocks.map(b => b.text).join('\n\n');
  return createChunk({
    content,
    section: params.section,
    source: params.source,
    documentName: params.documentName,
    version: params.version,
    chunkIndex: params.chunkIndex,
    chunkType: params.chunkType || detectChunkType(params.blocks),
    ...(params.metadata !== undefined && { metadata: params.metadata }),
  });
}

/**
 * Create a chunk with all metadata
 */
function createChunk(params: {
  content: string;
  section: DetectedSection;
  source: GuidelineSource;
  documentName: string;
  version: string;
  chunkIndex: number;
  chunkType: 'text' | 'table' | 'list';
  metadata?: Record<string, any>;
}): Chunk {
  const { content, section, source, documentName, version, chunkIndex, chunkType, metadata = {} } = params;
  
  // Build context header for embedding
  const contextHeader = `${formatSource(source)} ${documentName} (${version})\n${section.headingPath}\n\n`;
  const contentForEmbedding = contextHeader + content;
  
  // Extract cross-references
  const crossRefs = extractCrossReferences(content, source);
  
  // Calculate content hash for idempotency
  const normalizedContent = (section.headingPath + '\n' + content).trim();
  const contentHash = createHash('sha256').update(normalizedContent).digest('hex');
  
  return {
    content,
    contentForEmbedding,
    sectionId: section.sectionId,
    headingPath: section.headingPath,
    pageStart: section.pageStart,
    pageEnd: section.pageEnd || section.pageStart,
    tokenCount: countTokens(content),
    contentHash,
    chunkIndex,
    chunkType,
    crossRefs,
    metadata: {
      ...metadata,
      lowConfidence: section.lowConfidence,
    },
  };
}

/**
 * Detect chunk type from blocks
 */
function detectChunkType(blocks: Block[]): 'text' | 'table' | 'list' {
  if (blocks.some(b => b.type === 'table')) return 'table';
  if (blocks.every(b => b.type === 'list')) return 'list';
  return 'text';
}

/**
 * Count tokens using GPT tokenizer
 */
function countTokens(text: string): number {
  return encode(text).length;
}

/**
 * Format source name for display
 */
function formatSource(source: GuidelineSource): string {
  return source === 'fannie_mae' ? 'Fannie Mae Selling Guide' : 'Freddie Mac Guide';
}

/**
 * Merge tiny sections with siblings
 */
/**
 * Extract subpart prefix from a section ID (e.g. "B3-5.3" from "B3-5.3-07")
 */
function getSubpartPrefix(sectionId: string): string {
  const match = sectionId.match(/^([A-Z]\d+-\d+(?:\.\d+)?)/);
  return match?.[1] ?? sectionId;
}

export function mergeTinySections(sections: DetectedSection[]): DetectedSection[] {
  const merged: DetectedSection[] = [];

  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    if (!section) continue;

    const tokens = countTokens(section.text);

    if (tokens < config.minTokens) {
      const prefix = getSubpartPrefix(section.sectionId);

      // Try merging with next section in same subpart
      const next = sections[i + 1];
      if (
        next &&
        section.level === next.level &&
        getSubpartPrefix(next.sectionId) === prefix &&
        countTokens(section.text + '\n\n' + next.text) <= config.maxTokens
      ) {
        // Merge tiny into next: keep NEXT section's identity (it has the real content)
        sections[i + 1] = {
          ...next,
          text: section.text + '\n\n' + next.text,
          pageStart: section.pageStart,
        };
        continue; // skip adding this section; the merged version will be added when we reach i+1
      }

      // Try merging with previous section in same subpart
      const prev = merged[merged.length - 1];
      if (
        prev &&
        section.level === prev.level &&
        getSubpartPrefix(prev.sectionId) === prefix &&
        countTokens(prev.text + '\n\n' + section.text) <= config.maxTokens
      ) {
        // Append tiny into prev: keep prev's identity
        const updatedPrev = {
          ...prev,
          text: prev.text + '\n\n' + section.text,
        } as DetectedSection;
        if (section.pageEnd !== undefined) updatedPrev.pageEnd = section.pageEnd;
        merged[merged.length - 1] = updatedPrev;
        continue;
      }

      // No same-subpart neighbor — keep as-is rather than corrupt an unrelated section
    }

    merged.push(section);
  }

  return merged;
}
