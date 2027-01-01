/**
 * Main Ingestion Orchestrator
 * 
 * Coordinates the entire ingestion pipeline:
 * PDF → parse → clean → structure → chunk → QA → embed → store
 */

import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { PrismaClient } from '../../../../src/generated/prisma/index.js';
import { parsePdf, calculateFileHash, detectParsingIssues } from './parse-pdf.js';
import { cleanPages, isBoilerplatePage } from './clean.js';
import { detectStructure, validateStructure, type GuidelineSource, type DetectedSection } from './structure.js';
import { chunkSections, mergeTinySections } from './chunker.js';
import { generateQAReport, printQAReport, runNeedleTest } from './qa-report.js';
import { generateEmbeddingsBatch } from '../embeddings.js';
import { config } from '../config.js';

const prisma = new PrismaClient();

export interface IngestionOptions {
  source: GuidelineSource;
  documentName: string;
  version: string;
  effectiveDate: Date;
  documentUrl?: string;
  pdfPath: string;
  dryRun?: boolean;
  skipEmbedding?: boolean;
  skipStructureValidation?: boolean; // For compact documents that aren't the full Selling Guide
  needles?: string[]; // For needle test
}

export interface IngestionResult {
  success: boolean;
  documentId?: string;
  chunksCreated: number;
  chunksSkipped: number; // Already existed
  errors: string[];
  qaReport?: any;
}

/**
 * Ingest a guideline document
 */
export async function ingestDocument(options: IngestionOptions): Promise<IngestionResult> {
  const startTime = Date.now();
  const errors: string[] = [];
  
  console.log('\n' + '='.repeat(80));
  console.log('🚀 STARTING INGESTION');
  console.log('='.repeat(80));
  console.log(`Source: ${options.source}`);
  console.log(`Document: ${options.documentName}`);
  console.log(`Version: ${options.version}`);
  console.log(`PDF: ${options.pdfPath}`);
  console.log(`Dry Run: ${options.dryRun ? 'YES' : 'NO'}`);
  console.log('='.repeat(80) + '\n');
  
  try {
    // Step 1: Validate file exists
    if (!fs.existsSync(options.pdfPath)) {
      throw new Error(`PDF file not found: ${options.pdfPath}`);
    }
    
    // Step 2: Calculate file hash
    console.log('📄 Step 1: Calculating file hash...');
    const fileHash = await calculateFileHash(options.pdfPath);
    console.log(`   Hash: ${fileHash.slice(0, 16)}...`);
    
    // Step 3: Check if already ingested
    if (!options.dryRun) {
      const existing = await prisma.guidelineDocument.findFirst({
        where: {
          source: options.source,
          documentName: options.documentName,
          version: options.version,
        },
      });
      
      if (existing) {
        if (existing.fileHash === fileHash) {
          console.log('   ℹ️  Document already ingested with same file hash. Skipping.');
          return {
            success: true,
            documentId: existing.id,
            chunksCreated: 0,
            chunksSkipped: 0,
            errors: [],
          };
        } else {
          console.log('   ⚠️  Document exists but file hash differs. Will update.');
        }
      }
    }
    
    // Step 4: Parse PDF
    console.log('\n📖 Step 2: Parsing PDF...');
    const parsed = await parsePdf(options.pdfPath);
    console.log(`   Pages: ${parsed.totalPages}`);
    console.log(`   Title: ${parsed.metadata?.title || 'Unknown'}`);
    
    // Detect parsing issues
    const parsingIssues = detectParsingIssues(parsed.pages);
    if (parsingIssues.length > 0) {
      console.log('   ⚠️  Parsing issues detected:');
      parsingIssues.slice(0, 5).forEach(issue => console.log(`      - ${issue}`));
      if (parsingIssues.length > 5) {
        console.log(`      ... and ${parsingIssues.length - 5} more`);
      }
    }
    
    // Step 5: Clean text
    console.log('\n🧹 Step 3: Cleaning text...');
    const cleaned = cleanPages(parsed.pages);
    const boilerplateRemoved = cleaned.reduce((sum, p) => sum + p.removedBoilerplate.length, 0);
    console.log(`   Boilerplate lines removed: ${boilerplateRemoved}`);
    
    // Remove boilerplate pages (TOC, index)
    const contentPages = cleaned.filter(p => !isBoilerplatePage(p));
    console.log(`   Content pages: ${contentPages.length} / ${cleaned.length}`);
    
    // Step 6: Detect structure
    console.log('\n🔍 Step 4: Detecting structure...');
    let sections = detectStructure(contentPages, options.source);
    console.log(`   Sections detected: ${sections.length}`);
    
    const structureValidation = validateStructure(sections);
    if (!structureValidation.valid) {
      console.log('   ⚠️  Structure validation warnings:');
      structureValidation.warnings.forEach(warn => console.log(`      - ${warn}`));
    }
    console.log(`   Stats:`, structureValidation.stats);
    
    // === POST-STRUCTURE VALIDATION ===
    if (options.source === 'fannie_mae' && !options.skipStructureValidation) {
      const structureIssues = validateFannieMaeStructure(sections);
      if (structureIssues.fatal) {
        console.error('\n❌ STRUCTURE VALIDATION FAILED — ingestion stopped');
        structureIssues.messages.forEach(m => console.error(`   ${m}`));
        throw new Error('Structure validation failed: ' + structureIssues.messages[0]);
      }
      if (structureIssues.messages.length > 0) {
        console.log('   ⚠️  Structure validation warnings:');
        structureIssues.messages.forEach(m => console.log(`      ${m}`));
      }
    }

    // FALLBACK: If no sections detected, create basic sections from pages
    if (sections.length === 0) {
      console.log('   ⚠️  No structure detected - using fallback (chunking by pages)');
      sections = contentPages.map((page, idx) => ({
        sectionId: `page-${page.pageNumber}`,
        headingPath: `Document > Page ${page.pageNumber}`,
        level: 1,
        pageStart: page.pageNumber,
        pageEnd: page.pageNumber,
        text: page.text,
        headingStack: [`Page ${page.pageNumber}`],
        lowConfidence: true,
      }));
      console.log(`   Created ${sections.length} page-based sections as fallback`);
    }
    
    // Step 7: Merge tiny sections
    console.log('\n🔗 Step 5: Merging tiny sections...');
    const beforeMerge = sections.length;
    sections = mergeTinySections(sections);
    console.log(`   Before: ${beforeMerge}, After: ${sections.length}`);

    // Step 7b: Deduplicate sections — cross-references can create false heading
    // matches. For each sectionId with multiple entries, keep the largest one.
    const idGroups = new Map<string, typeof sections>();
    for (const s of sections) {
      const group = idGroups.get(s.sectionId) || [];
      group.push(s);
      idGroups.set(s.sectionId, group);
    }
    let deduped = 0;
    sections = [];
    for (const [, group] of idGroups) {
      if (group.length === 1) {
        sections.push(group[0]!);
      } else {
        // Keep the largest section (most content), discard smaller cross-ref fragments
        group.sort((a, b) => b.text.length - a.text.length);
        sections.push(group[0]!);
        deduped += group.length - 1;
      }
    }
    if (deduped > 0) {
      console.log(`   Deduplicated: removed ${deduped} cross-reference fragments, ${sections.length} sections remain`);
    }
    
    // Step 8: Chunk sections
    console.log('\n✂️  Step 6: Chunking sections...');
    const chunks = chunkSections(
      sections,
      options.source,
      options.documentName,
      options.version
    );
    console.log(`   Chunks created: ${chunks.length}`);
    
    // === POST-CHUNK VALIDATION ===
    if (options.source === 'fannie_mae') {
      const chunkIssues = validateChunkIntegrity(chunks, sections);
      if (chunkIssues.length > 0) {
        console.log('   ⚠️  Chunk integrity warnings:');
        chunkIssues.forEach(m => console.log(`      ${m}`));
      }
    }

    // Step 9: QA Report
    console.log('\n📋 Step 7: Running QA checks...');
    const qaReport = generateQAReport(chunks);
    
    // Add needle test if needles provided
    if (options.needles && options.needles.length > 0) {
      qaReport.needleTest = runNeedleTest(chunks, options.needles);
    }
    
    printQAReport(qaReport, options.documentName);
    
    // Note: Allow a small percentage of oversized chunks (tables, complex structures)
    // QA report is informational - proceed with ingestion unless there are critical issues
    if (!qaReport.passed && qaReport.errors.length > 10) {
      errors.push('Too many QA errors - see report above');
      if (!options.dryRun) {
        console.log('\n⚠️  Many QA errors detected, but proceeding with ingestion...');
      }
    }
    
    // Stop here if dry run
    if (options.dryRun) {
      console.log('\n✅ DRY RUN COMPLETE (no database changes made)\n');
      return {
        success: true,
        chunksCreated: 0,
        chunksSkipped: 0,
        errors,
        qaReport,
      };
    }
    
    // Step 10: Create or update document
    console.log('\n💾 Step 8: Saving to database...');
    const document = await prisma.guidelineDocument.upsert({
      where: {
        source_documentName_version: {
          source: options.source,
          documentName: options.documentName,
          version: options.version,
        },
      },
      create: {
        id: randomUUID(),
        source: options.source,
        documentName: options.documentName,
        documentUrl: options.documentUrl || null,
        version: options.version,
        effectiveDate: options.effectiveDate,
        fileHash,
        pageCount: parsed.totalPages,
        isActive: true,
        updatedAt: new Date(),
      },
      update: {
        fileHash,
        pageCount: parsed.totalPages,
        updatedAt: new Date(),
      },
    });
    
    console.log(`   Document ID: ${document.id}`);
    
    // Step 11: Embed and store chunks
    if (!options.skipEmbedding) {
      console.log('\n🧠 Step 9: Generating embeddings and storing chunks...');
      const result = await embedAndStoreChunks(document.id, chunks, options.source);
      console.log(`   Created: ${result.created}`);
      console.log(`   Skipped (already exist): ${result.skipped}`);
      console.log(`   Total tokens: ${result.totalTokens.toLocaleString()}`);
      console.log(`   Estimated cost: $${result.estimatedCost.toFixed(4)}`);
      
      // Analyze table for query performance
      console.log('\n🔧 Step 10: Analyzing database...');
      await prisma.$executeRaw`ANALYZE guideline_chunks`;
      console.log('   ✅ Analysis complete');
    } else {
      console.log('\n⏩ Skipping embeddings (--skip-embedding flag set)');
    }
    
    // Summary
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log('\n' + '='.repeat(80));
    console.log('✅ INGESTION COMPLETE');
    console.log('='.repeat(80));
    console.log(`Time: ${elapsed}s`);
    console.log(`Document ID: ${document.id}`);
    console.log(`Chunks: ${chunks.length}`);
    console.log('='.repeat(80) + '\n');
    
    return {
      success: true,
      documentId: document.id,
      chunksCreated: chunks.length,
      chunksSkipped: 0,
      errors,
      qaReport,
    };
    
  } catch (error: any) {
    console.error('\n❌ INGESTION FAILED:', error.message);
    errors.push(error.message);
    
    return {
      success: false,
      chunksCreated: 0,
      chunksSkipped: 0,
      errors,
    };
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * Embed and store chunks in database
 */
async function embedAndStoreChunks(
  documentId: string,
  chunks: any[],
  source: GuidelineSource
): Promise<{
  created: number;
  skipped: number;
  totalTokens: number;
  estimatedCost: number;
}> {
  const batchSize = 64; // OpenAI allows up to 2048 per request, but 64 is safer
  let created = 0;
  let skipped = 0;
  let totalTokens = 0;
  
  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, Math.min(i + batchSize, chunks.length));
    const batchNum = Math.floor(i / batchSize) + 1;
    const totalBatches = Math.ceil(chunks.length / batchSize);
    
    console.log(`   Batch ${batchNum}/${totalBatches} (chunks ${i + 1}-${i + batch.length})...`);
    
    // Check which chunks already exist (can't select embedding field - it's Unsupported type)
    const existingHashes = await prisma.guidelineChunk.findMany({
      where: {
        documentId,
        contentHash: { in: batch.map(c => c.contentHash) },
      },
      select: { contentHash: true },
    });
    
    const existingSet = new Set(existingHashes.map(c => c.contentHash));
    const needsEmbedding = batch.filter(c => !existingSet.has(c.contentHash));
    
    if (needsEmbedding.length === 0) {
      skipped += batch.length;
      continue;
    }
    
    // Generate embeddings
    const embeddingVectors = await generateEmbeddingsBatch(
      needsEmbedding.map(c => c.contentForEmbedding)
    );

    totalTokens += needsEmbedding.reduce((sum, c) => sum + Math.ceil(c.contentForEmbedding.length / 4), 0);

    // Insert or update chunks
    for (let j = 0; j < needsEmbedding.length; j++) {
      const chunk = needsEmbedding[j];
      const embedding = embeddingVectors[j];
      if (!chunk || !embedding) continue;
      const vecLiteral = `[${embedding.join(',')}]`;
      
      await prisma.$executeRaw`
        INSERT INTO guideline_chunks (
          id, "documentId", source, "isActive", "chunkIndex",
          content, "headingPath", "sectionId", "pageStart", "pageEnd",
          "tokenCount", "contentHash", "chunkType", "crossRefs",
          metadata, embedding, "embeddingModel"
        ) VALUES (
          gen_random_uuid(), ${documentId}, ${source},
          true, ${chunk.chunkIndex}, ${chunk.content}, ${chunk.headingPath},
          ${chunk.sectionId}, ${chunk.pageStart}, ${chunk.pageEnd},
          ${chunk.tokenCount}, ${chunk.contentHash}, ${chunk.chunkType}::text,
          ARRAY[${chunk.crossRefs.join(',')}]::text[], ${JSON.stringify(chunk.metadata)}::jsonb,
          ${vecLiteral}::vector, ${process.env.RAG_EMBED_MODEL || 'text-embedding-3-small'}
        )
        ON CONFLICT ("documentId", "contentHash") DO UPDATE SET
          embedding = EXCLUDED.embedding,
          "embeddingModel" = EXCLUDED."embeddingModel"
      `;
      
      created++;
    }
    
    skipped += batch.length - needsEmbedding.length;
    
    // Rate limit protection
    if (batchNum < totalBatches) {
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
  
  // Estimate cost: text-embedding-3-small is $0.00002 per 1K tokens
  const estimatedCost = (totalTokens / 1000) * 0.00002;
  
  return {
    created,
    skipped,
    totalTokens,
    estimatedCost,
  };
}

/**
 * Deactivate old version of a document
 */
export async function supersedeDocument(
  source: GuidelineSource,
  documentName: string,
  oldVersion: string,
  newDocumentId: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // Find old document
    const oldDoc = await tx.guidelineDocument.findUnique({
      where: {
        source_documentName_version: {
          source,
          documentName,
          version: oldVersion,
        },
      },
    });
    
    if (!oldDoc) {
      throw new Error(`Old document not found: ${source}/${documentName}/${oldVersion}`);
    }
    
    // Deactivate old document and chunks
    await tx.guidelineDocument.update({
      where: { id: oldDoc.id },
      data: {
        isActive: false,
        supersededBy: newDocumentId,
        supersededAt: new Date(),
      },
    });
    
    await tx.guidelineChunk.updateMany({
      where: { documentId: oldDoc.id },
      data: { isActive: false },
    });
  });
  
  console.log(`✅ Superseded ${source}/${documentName}/${oldVersion}`);
}

// --- Fannie Mae post-structure validation ---

const CRITICAL_FANNIE_SECTIONS = [
  'B3-5.3-07', // Derogatory credit / waiting periods
  'B3-5.3-08', // Extenuating circumstances
  'B3-5.3-09', // DU credit report analysis
  'B3-5.1-01', // General requirements for credit scores
  'B3-5.2-01', // Requirements for credit reports
  'B3-5.3-01', // Number of credit scores / designating representative score
  'B3-5.3-02', // Traditional credit history development
  'B3-5.3-03', // Evaluating credit history — manual underwriting
  'B3-5.3-04', // Inquiries — recent debt
  'B3-5.3-05', // Credit utilization
  'B3-5.3-06', // Authorized users of credit
  'B3-3.1-01', // Employment and income general
  'B3-4.1-01', // Assets general
  'B3-4.3-04', // Gift funds
  'B3-6-02',   // DTI ratios
  'B3-6-03',   // Monthly housing expense
  'B2-1.1-01', // Occupancy types
  'B2-2-01',   // Loan-to-value ratios (general)
];

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function validateFannieMaeStructure(sections: DetectedSection[]): { fatal: boolean; messages: string[] } {
  const messages: string[] = [];
  const sectionIds = new Set(sections.map(s => s.sectionId));

  // Check total count
  if (sections.length < 100) {
    messages.push(`FATAL: Only ${sections.length} sections detected (expected 150+). Heading detection likely broken.`);
    return { fatal: true, messages };
  }

  // Check critical sections
  const missing = CRITICAL_FANNIE_SECTIONS.filter(id => !sectionIds.has(id));
  if (missing.length > 0) {
    messages.push(`FATAL: ${missing.length} critical sections missing: ${missing.join(', ')}`);
    return { fatal: true, messages };
  }

  // Check for oversized sections (likely absorbed neighbors)
  for (const section of sections) {
    const tokens = estimateTokens(section.text);
    if (tokens > 5000) {
      messages.push(`Oversized: ${section.sectionId} has ~${tokens} tokens (may have absorbed neighbors)`);
    }
  }

  // Check for junk tiny sections
  let tinyCount = 0;
  for (const section of sections) {
    if (estimateTokens(section.text) < 30) tinyCount++;
  }
  if (tinyCount > 5) {
    messages.push(`${tinyCount} sections have <30 tokens (likely junk/TOC fragments)`);
  }

  return { fatal: false, messages };
}

function validateChunkIntegrity(chunks: any[], sections: DetectedSection[]): string[] {
  const warnings: string[] = [];

  // Check chunk count range
  if (chunks.length < 200 || chunks.length > 800) {
    warnings.push(`Unexpected chunk count: ${chunks.length} (expected 200-800)`);
  }

  // Check for sectionId / headingPath mismatches
  let mismatches = 0;
  for (const chunk of chunks) {
    if (chunk.sectionId && chunk.headingPath) {
      // headingPath should contain the sectionId somewhere
      if (!chunk.headingPath.includes(chunk.sectionId)) {
        mismatches++;
      }
    }
  }
  if (mismatches > 0) {
    warnings.push(`${mismatches} chunks have sectionId not present in headingPath (metadata scrambling)`);
  }

  return warnings;
}

// CLI Handler
const scriptPath = process.argv[1];
if (scriptPath && import.meta.url === `file:///${scriptPath.replace(/\\/g, '/')}`) {
  const args = process.argv.slice(2);
  const isDryRun = args.includes('--dry-run');
  const pdfArg = args.find(arg => arg.startsWith('--pdf='));
  const pdfPath = pdfArg ? pdfArg.split('=')[1] : args.find(arg => !arg.startsWith('--')) || '';
  
  if (!pdfPath || pdfPath.trim().length === 0) {
    console.error('❌ Error: PDF path required');
    console.log('\nUsage:');
    console.log('  npm run rag:ingest -- --pdf guidelines/fannie.pdf');
    console.log('  npm run rag:ingest:dry -- --pdf guidelines/fannie.pdf');
    process.exit(1);
  }
  
  const fullPath = path.resolve(pdfPath);
  
  if (!fs.existsSync(fullPath)) {
    console.error(`❌ Error: PDF not found: ${fullPath}`);
    process.exit(1);
  }
  
  console.log('🔧 RAG Ingestion Pipeline');
  console.log(`   PDF: ${pdfPath}`);
  console.log(`   Mode: ${isDryRun ? 'DRY RUN (no API calls, no DB writes)' : 'FULL INGESTION'}`);
  console.log('');
  
  const options: IngestionOptions = {
    source: 'fannie_mae',
    documentName: 'Selling Guide',
    version: '2026-11',
    effectiveDate: new Date(),
    pdfPath: fullPath,
    dryRun: isDryRun,
  };
  
  ingestDocument(options)
    .then((result) => {
      if (result.success) {
        console.log('\n✅ Ingestion completed successfully!');
        if (result.qaReport && typeof result.qaReport === 'object') {
          printQAReport(result.qaReport as any, options.documentName);
        }
        process.exit(0);
      } else {
        console.error('\n❌ Ingestion failed:');
        result.errors.forEach(err => console.error(`   - ${err}`));
        process.exit(1);
      }
    })
    .catch((error) => {
      console.error('\n❌ Fatal error:', error);
      process.exit(1);
    });
}
