/**
 * PDF Parser with ESM compatibility using unpdf
 * 
 * Extracts text page-by-page for structure-aware chunking.
 */

import * as fs from 'fs';
import { getDocumentProxy } from 'unpdf';

export interface ParsedPage {
  pageNumber: number;
  text: string;
  rawText: string; // Keep original for debugging
}

export interface ParsedDocument {
  pages: ParsedPage[];
  totalPages: number;
  metadata: {
    title?: string;
    author?: string;
    creationDate?: Date;
  };
}

/**
 * Extract text from PDF, page by page using unpdf
 * Preserves line structure based on Y-coordinates
 */
export async function parsePdf(pdfPath: string): Promise<ParsedDocument> {
  const dataBuffer = fs.readFileSync(pdfPath);
  
  // Convert Buffer to Uint8Array for unpdf
  const uint8Array = new Uint8Array(dataBuffer);
  
  // Get PDF document proxy
  const pdf = await getDocumentProxy(uint8Array);
  const totalPages = pdf.numPages;
  
  const pages: ParsedPage[] = [];
  
  // Extract text from each page
  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    
    // Group text items by Y-coordinate to preserve line structure
    const itemsWithPos = textContent.items.map((item: any) => ({
      str: item.str || '',
      x: item.transform?.[4] || 0,
      y: item.transform?.[5] || 0,
    }));
    
    // Sort by Y (descending, as PDF coordinates go bottom-up) then X
    itemsWithPos.sort((a, b) => {
      const yDiff = b.y - a.y;
      if (Math.abs(yDiff) > 2) return yDiff > 0 ? 1 : -1; // Different lines
      return a.x - b.x; // Same line, sort by X
    });
    
    // Group into lines based on Y-coordinate
    const lines: string[] = [];
    let currentY = -1;
    let currentLine: string[] = [];
    
    for (const item of itemsWithPos) {
      if (Math.abs(item.y - currentY) > 2) { // New line threshold (2 points)
        if (currentLine.length > 0) {
          lines.push(currentLine.join(' '));
        }
        currentLine = [item.str];
        currentY = item.y;
      } else {
        currentLine.push(item.str);
      }
    }
    if (currentLine.length > 0) {
      lines.push(currentLine.join(' '));
    }
    
    // Join lines with newlines
    const pageText = lines.join('\n');
    
    pages.push({
      pageNumber: pageNum,
      text: pageText,
      rawText: pageText,
    });
  }
  
  // Get metadata
  const metadata = await pdf.getMetadata();
  const info = metadata?.info as Record<string, any> | undefined;
  
  return {
    pages,
    totalPages,
    metadata: {
      ...(info?.Title && { title: info.Title as string }),
      ...(info?.Author && { author: info.Author as string }),
      ...(info?.CreationDate && { creationDate: new Date(info.CreationDate as string) }),
    },
  };
}

/**
 * Calculate SHA-256 hash of file for deduplication
 */
export async function calculateFileHash(filePath: string): Promise<string> {
  const { createHash } = await import('crypto');
  const fileBuffer = fs.readFileSync(filePath);
  const hashSum = createHash('sha256');
  hashSum.update(fileBuffer);
  return hashSum.digest('hex');
}

/**
 * Detect if we need better parser
 * Returns issues found that suggest we need a better PDF library
 */
export function detectParsingIssues(pages: ParsedPage[]): string[] {
  const issues: string[] = [];
  
  // Check for common parsing problems
  for (const page of pages) {
    // Interleaved columns (repeated words in short intervals)
    if (/(\w{4,})\s+\1/.test(page.text)) {
      issues.push(`Page ${page.pageNumber}: Possible column interleaving detected`);
    }
    
    // Missing spaces between words
    if (/[a-z][A-Z]/.test(page.text)) {
      issues.push(`Page ${page.pageNumber}: Possible missing spaces detected`);
    }
    
    // Very low text density (might be image-based)
    if (page.text.trim().length < 100) {
      issues.push(`Page ${page.pageNumber}: Very low text content (OCR needed?)`);
    }
  }
  
  // Deduplicate issues
  return Array.from(new Set(issues)).slice(0, 10); // Limit to first 10 unique issues
}
