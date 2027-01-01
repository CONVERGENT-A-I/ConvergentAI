/**
 * QA Report Generator
 * 
 * Automated quality gates before embedding.
 * Ensures chunking quality meets standards.
 */

import type { Chunk } from './chunker.js';
import { config } from '../config.js';

export interface QAReport {
  passed: boolean;
  warnings: string[];
  errors: string[];
  stats: ChunkStats;
  samples: ChunkSample[];
  needleTest?: NeedleTestResult;
}

export interface ChunkStats {
  totalChunks: number;
  byType: Record<string, number>;
  tokenHistogram: TokenBucket[];
  belowMin: number;
  aboveMax: number;
  lowConfidence: number;
  noSectionId: number;
  averageTokens: number;
  medianTokens: number;
}

interface TokenBucket {
  range: string;
  count: number;
  percentage: number;
}

export interface ChunkSample {
  chunkIndex: number;
  sectionId: string;
  headingPath: string;
  pageRange: string;
  tokenCount: number;
  preview: string;
  type: string;
  issues: string[];
}

export interface NeedleTestResult {
  tested: number;
  passed: number;
  failed: string[];
}

/**
 * Generate QA report for chunks
 */
export function generateQAReport(chunks: Chunk[]): QAReport {
  const warnings: string[] = [];
  const errors: string[] = [];
  
  // Calculate stats
  const stats = calculateStats(chunks);
  
  // Quality checks
  if (stats.belowMin > 0) {
    const pct = ((stats.belowMin / stats.totalChunks) * 100).toFixed(1);
    warnings.push(`${stats.belowMin} chunks (${pct}%) are below minimum token count (${config.minTokens})`);
  }
  
  if (stats.aboveMax > 0) {
    const pct = ((stats.aboveMax / stats.totalChunks) * 100).toFixed(1);
    const msg = `${stats.aboveMax} chunks (${pct}%) exceed maximum token count (${config.maxTokens})`;
    if ((stats.byType.table || 0) > 0) {
      warnings.push(msg + ' (likely tables - acceptable)');
    } else {
      errors.push(msg);
    }
  }
  
  if (stats.lowConfidence > 0) {
    const pct = ((stats.lowConfidence / stats.totalChunks) * 100).toFixed(1);
    if (parseFloat(pct) > 10) {
      warnings.push(`${pct}% of chunks have low-confidence structure detection`);
    }
  }
  
  if (stats.noSectionId > 0) {
    const pct = ((stats.noSectionId / stats.totalChunks) * 100).toFixed(1);
    if (parseFloat(pct) > 5) {
      errors.push(`${stats.noSectionId} chunks (${pct}%) have no section ID`);
    }
  }
  
  // Generate samples
  const samples = generateSamples(chunks);
  
  // Overall pass/fail
  const passed = errors.length === 0;
  
  return {
    passed,
    warnings,
    errors,
    stats,
    samples,
  };
}

/**
 * Calculate chunk statistics
 */
function calculateStats(chunks: Chunk[]): ChunkStats {
  const tokenCounts = chunks.map(c => c.tokenCount);
  const byType: Record<string, number> = {};
  let belowMin = 0;
  let aboveMax = 0;
  let lowConfidence = 0;
  let noSectionId = 0;
  
  for (const chunk of chunks) {
    // Type distribution
    byType[chunk.chunkType] = (byType[chunk.chunkType] || 0) + 1;
    
    // Token range issues
    if (chunk.tokenCount < config.minTokens) belowMin++;
    if (chunk.tokenCount > config.maxTokens) aboveMax++;
    
    // Quality flags
    if (chunk.metadata.lowConfidence) lowConfidence++;
    if (!chunk.sectionId || chunk.sectionId.length === 0) noSectionId++;
  }
  
  // Token histogram
  const histogram = createHistogram(tokenCounts);
  
  // Median
  const sorted = [...tokenCounts].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  
  return {
    totalChunks: chunks.length,
    byType,
    tokenHistogram: histogram,
    belowMin,
    aboveMax,
    lowConfidence,
    noSectionId,
    averageTokens: Math.round(tokenCounts.reduce((a, b) => a + b, 0) / chunks.length),
    medianTokens: median,
  };
}

/**
 * Create token count histogram
 */
function createHistogram(tokenCounts: number[]): TokenBucket[] {
  const buckets = [
    { min: 0, max: 200, label: '0-200' },
    { min: 200, max: 400, label: '200-400' },
    { min: 400, max: 600, label: '400-600' },
    { min: 600, max: 800, label: '600-800' },
    { min: 800, max: 1000, label: '800-1000' },
    { min: 1000, max: Infinity, label: '1000+' },
  ];
  
  const counts = buckets.map(b => ({
    range: b.label,
    count: tokenCounts.filter(t => t >= b.min && t < b.max).length,
    percentage: 0,
  }));
  
  const total = tokenCounts.length;
  counts.forEach(c => {
    c.percentage = total > 0 ? (c.count / total) * 100 : 0;
  });
  
  return counts;
}

/**
 * Generate sample chunks for manual review
 */
function generateSamples(chunks: Chunk[], count: number = 30): ChunkSample[] {
  const samples: ChunkSample[] = [];
  
  // Select random chunks
  const indices = new Set<number>();
  while (indices.size < Math.min(count, chunks.length)) {
    indices.add(Math.floor(Math.random() * chunks.length));
  }
  
  // Also include: first, last, longest, shortest, and any tables
  if (chunks.length > 0) {
    indices.add(0);
    indices.add(chunks.length - 1);
  }
  
  const byLength = [...chunks].sort((a, b) => b.tokenCount - a.tokenCount);
  if (byLength.length > 0) {
    const longest = byLength[0];
    const shortest = byLength[byLength.length - 1];
    if (longest) {
      const longestIndex = chunks.indexOf(longest);
      if (longestIndex !== -1) indices.add(longestIndex);
    }
    if (shortest) {
      const shortestIndex = chunks.indexOf(shortest);
      if (shortestIndex !== -1) indices.add(shortestIndex);
    }
  }
  
  chunks.forEach((c, i) => {
    if (c.chunkType === 'table') indices.add(i);
  });
  
  for (const i of Array.from(indices).sort((a, b) => a - b)) {
    const chunk = chunks[i];
    if (!chunk) continue;
    samples.push({
      chunkIndex: i,
      sectionId: chunk.sectionId,
      headingPath: chunk.headingPath,
      pageRange: chunk.pageStart === chunk.pageEnd 
        ? `p.${chunk.pageStart}` 
        : `p.${chunk.pageStart}-${chunk.pageEnd}`,
      tokenCount: chunk.tokenCount,
      preview: chunk.content.slice(0, 200) + (chunk.content.length > 200 ? '...' : ''),
      type: chunk.chunkType,
      issues: detectChunkIssues(chunk),
    });
  }
  
  return samples;
}

/**
 * Detect potential issues in a chunk
 */
function detectChunkIssues(chunk: Chunk): string[] {
  const issues: string[] = [];
  
  // Check for cut-off sentences
  if (!chunk.content.match(/[.!?]$/)) {
    issues.push('May end mid-sentence');
  }
  
  // Check for very short content
  if (chunk.content.trim().length < 50) {
    issues.push('Very short content');
  }
  
  // Check for no section ID
  if (!chunk.sectionId) {
    issues.push('Missing section ID');
  }
  
  // Check for low confidence structure
  if (chunk.metadata.lowConfidence) {
    issues.push('Low confidence structure');
  }
  
  // Check for missing numbers in financial rules
  const hasRuleKeywords = /\b(maximum|minimum|limit|threshold|ratio|percent|score)\b/i.test(chunk.content);
  const hasNumbers = /\d+/.test(chunk.content);
  if (hasRuleKeywords && !hasNumbers) {
    issues.push('Rule keywords without numbers');
  }
  
  return issues;
}

/**
 * Print QA report to console
 */
export function printQAReport(report: QAReport, documentName: string): void {
  console.log('\n' + '='.repeat(80));
  console.log(`QA REPORT: ${documentName}`);
  console.log('='.repeat(80));
  
  // Overall status
  const status = report.passed ? '✅ PASSED' : '❌ FAILED';
  console.log(`\nStatus: ${status}\n`);
  
  // Errors
  if (report.errors.length > 0) {
    console.log('❌ ERRORS:');
    report.errors.forEach(err => console.log(`   - ${err}`));
    console.log('');
  }
  
  // Warnings
  if (report.warnings.length > 0) {
    console.log('⚠️  WARNINGS:');
    report.warnings.forEach(warn => console.log(`   - ${warn}`));
    console.log('');
  }
  
  // Statistics
  console.log('📊 STATISTICS:');
  console.log(`   Total Chunks: ${report.stats.totalChunks}`);
  console.log(`   Average Tokens: ${report.stats.averageTokens}`);
  console.log(`   Median Tokens: ${report.stats.medianTokens}`);
  console.log('');
  
  console.log('   Chunk Types:');
  Object.entries(report.stats.byType).forEach(([type, count]) => {
    const pct = ((count / report.stats.totalChunks) * 100).toFixed(1);
    console.log(`     ${type}: ${count} (${pct}%)`);
  });
  console.log('');
  
  console.log('   Token Distribution:');
  report.stats.tokenHistogram.forEach(bucket => {
    const bar = '█'.repeat(Math.round(bucket.percentage / 2));
    console.log(`     ${bucket.range.padEnd(10)}: ${bar} ${bucket.count} (${bucket.percentage.toFixed(1)}%)`);
  });
  console.log('');
  
  // Sample chunks
  console.log(`📋 SAMPLE CHUNKS (${report.samples.length}):\n`);
  for (const sample of report.samples.slice(0, 10)) {
    console.log(`   [${sample.chunkIndex}] ${sample.sectionId} (${sample.tokenCount} tokens, ${sample.type})`);
    console.log(`   ${sample.headingPath}`);
    console.log(`   ${sample.pageRange}`);
    if (sample.issues.length > 0) {
      console.log(`   ⚠️  Issues: ${sample.issues.join(', ')}`);
    }
    console.log(`   ${sample.preview}`);
    console.log('');
  }
  
  if (report.samples.length > 10) {
    console.log(`   ... and ${report.samples.length - 10} more samples\n`);
  }
  
  // Needle test results
  if (report.needleTest) {
    console.log('🔍 NEEDLE TEST:');
    console.log(`   Tested: ${report.needleTest.tested}`);
    console.log(`   Passed: ${report.needleTest.passed}`);
    if (report.needleTest.failed.length > 0) {
      console.log('   Failed:');
      report.needleTest.failed.forEach(fail => console.log(`     - ${fail}`));
    }
    console.log('');
  }
  
  console.log('='.repeat(80) + '\n');
}

/**
 * Run needle test - verify specific rules are findable
 */
export function runNeedleTest(chunks: Chunk[], needles: string[]): NeedleTestResult {
  const failed: string[] = [];
  
  for (const needle of needles) {
    const found = chunks.some(chunk => 
      chunk.content.toLowerCase().includes(needle.toLowerCase())
    );
    
    if (!found) {
      failed.push(needle);
    }
  }
  
  return {
    tested: needles.length,
    passed: needles.length - failed.length,
    failed,
  };
}
