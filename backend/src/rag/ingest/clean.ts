/**
 * Text Cleaning Pipeline
 * 
 * Cleans extracted PDF text before chunking:
 * - Removes headers/footers
 * - Fixes hyphenation
 * - Normalizes whitespace
 * - Preserves structure
 */

import type { ParsedPage } from './parse-pdf.js';

export interface CleanedPage {
  pageNumber: number;
  text: string;
  originalText: string;
  removedBoilerplate: string[];
}

/**
 * Clean all pages in a document
 */
export function cleanPages(pages: ParsedPage[]): CleanedPage[] {
  // Step 1: Detect repeated boilerplate (headers/footers)
  const boilerplateLines = detectBoilerplate(pages);
  
  // Step 2: Clean each page
  return pages.map(page => cleanPage(page, boilerplateLines));
}

/**
 * Detect boilerplate lines that appear on >30% of pages
 */
function detectBoilerplate(pages: ParsedPage[]): Set<string> {
  const lineCounts = new Map<string, number>();
  const threshold = Math.ceil(pages.length * 0.3);
  
  // Count normalized lines across all pages
  for (const page of pages) {
    const lines = page.text.split('\n');
    const seenThisPage = new Set<string>();
    
    for (const line of lines) {
      // Normalize: strip digits, trim, lowercase
      const normalized = line
        .replace(/\d+/g, '')
        .trim()
        .toLowerCase();
      
      // Skip empty or very short lines
      if (normalized.length < 10) continue;
      
      // Only count once per page
      if (!seenThisPage.has(normalized)) {
        seenThisPage.add(normalized);
        lineCounts.set(normalized, (lineCounts.get(normalized) || 0) + 1);
      }
    }
  }
  
  // Find lines that appear on many pages
  const boilerplate = new Set<string>();
  for (const [line, count] of lineCounts.entries()) {
    if (count >= threshold) {
      boilerplate.add(line);
    }
  }
  
  return boilerplate;
}

/**
 * Clean a single page
 */
function cleanPage(page: ParsedPage, boilerplate: Set<string>): CleanedPage {
  let text = page.text;
  const removed: string[] = [];
  
  // Step 1: Remove boilerplate lines
  const lines = text.split('\n');
  const filteredLines: string[] = [];
  
  for (const line of lines) {
    const normalized = line.replace(/\d+/g, '').trim().toLowerCase();
    
    if (boilerplate.has(normalized)) {
      removed.push(line.trim());
    } else {
      filteredLines.push(line);
    }
  }
  
  text = filteredLines.join('\n');
  
  // Step 2: Fix hyphenation across line breaks
  text = text.replace(/(\w+)-\s*\n\s*(\w+)/g, '$1$2');
  
  // Step 3: Normalize unicode
  text = normalizeUnicode(text);
  
  // Step 4: Collapse hard-wrapped paragraphs
  // Keep list markers and numbering intact
  text = collapseWrappedLines(text);
  
  // Step 5: Normalize whitespace (but preserve paragraph breaks)
  text = text
    .replace(/[ \t]+/g, ' ') // Multiple spaces -> single space
    .replace(/\n{3,}/g, '\n\n') // Multiple newlines -> double newline
    .trim();
  
  return {
    pageNumber: page.pageNumber,
    text,
    originalText: page.text,
    removedBoilerplate: removed,
  };
}

/**
 * Normalize unicode characters
 */
function normalizeUnicode(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'") // Curly single quotes
    .replace(/[\u201C\u201D]/g, '"') // Curly double quotes
    .replace(/\u2013/g, '-') // En dash
    .replace(/\u2014/g, '--') // Em dash
    .replace(/\u00A0/g, ' ') // Non-breaking space
    .replace(/\u2026/g, '...') // Ellipsis
    .replace(/[\uFB00-\uFB06]/g, match => {
      // Ligatures
      const ligatures: Record<string, string> = {
        '\uFB00': 'ff',
        '\uFB01': 'fi',
        '\uFB02': 'fl',
        '\uFB03': 'ffi',
        '\uFB04': 'ffl',
      };
      return ligatures[match] || match;
    });
}

/**
 * Collapse hard-wrapped lines into paragraphs
 * Preserve list markers and explicit breaks
 */
function collapseWrappedLines(text: string): string {
  const lines = text.split('\n');
  const result: string[] = [];
  let currentParagraph: string[] = [];
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]?.trim() ?? '';
    const nextLine = i < lines.length - 1 ? lines[i + 1]?.trim() ?? '' : '';
    
    // Empty line = paragraph break
    if (line.length === 0) {
      if (currentParagraph.length > 0) {
        result.push(currentParagraph.join(' '));
        currentParagraph = [];
      }
      result.push(''); // Preserve the break
      continue;
    }
    
    // List markers = new paragraph
    if (/^[\-•\*]/.test(line) || /^\d+[\.\)]/.test(line) || /^[a-z][\.\)]/.test(line)) {
      if (currentParagraph.length > 0) {
        result.push(currentParagraph.join(' '));
        currentParagraph = [];
      }
      currentParagraph.push(line);
      
      // If next line is also a list item, close this one
      if (/^[\-•\*]/.test(nextLine) || /^\d+[\.\)]/.test(nextLine)) {
        result.push(currentParagraph.join(' '));
        currentParagraph = [];
      }
      continue;
    }
    
    // Heading-like (all caps, short)
    if (line === line.toUpperCase() && line.length < 60 && /[A-Z]/.test(line)) {
      if (currentParagraph.length > 0) {
        result.push(currentParagraph.join(' '));
        currentParagraph = [];
      }
      result.push(line);
      result.push(''); // Add break after heading
      continue;
    }
    
    // Normal line - add to current paragraph
    currentParagraph.push(line);
    
    // If line ends with sentence-ending punctuation and next line starts with capital,
    // it might be a new paragraph
    if (/[.!?:)]$/.test(line) && /^[A-Z]/.test(nextLine)) {
      result.push(currentParagraph.join(' '));
      currentParagraph = [];
    }
  }
  
  // Add final paragraph
  if (currentParagraph.length > 0) {
    result.push(currentParagraph.join(' '));
  }
  
  return result.join('\n');
}

/**
 * Remove common TOC and index pages
 */
export function isBoilerplatePage(page: CleanedPage): boolean {
  const text = page.text.toLowerCase();
  
  // Table of contents
  if (text.includes('table of contents') || text.includes('contents')) {
    // Check if it's mostly dots and page numbers
    const dotsAndNumbers = (text.match(/\.{3,}|\d+/g) || []).length;
    const words = text.split(/\s+/).length;
    if (dotsAndNumbers / words > 0.3) {
      return true;
    }
  }
  
  // Index page
  if (text.includes('index') && page.pageNumber > page.text.length / 2) {
    const hasAlphabeticalMarkers = /\n[A-Z]\n/.test(page.text);
    if (hasAlphabeticalMarkers) {
      return true;
    }
  }
  
  // Mostly blank
  if (page.text.trim().length < 50) {
    return true;
  }
  
  return false;
}
