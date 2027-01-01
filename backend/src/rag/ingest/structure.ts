/**
 * Structure Detection
 * 
 * Detects hierarchical structure (Parts, Chapters, Sections) from guideline documents.
 * Per-source configuration for Fannie Mae and Freddie Mac patterns.
 */

import type { CleanedPage } from './clean.js';

export type GuidelineSource = 'fannie_mae' | 'freddie_mac';

export interface HeadingPattern {
  regex: RegExp;
  level: number; // 1=Part, 2=Chapter, 3=Section, 4=Subsection
  extract: (match: RegExpMatchArray) => { id: string; title: string };
}

export interface DetectedSection {
  sectionId: string;
  headingPath: string; // e.g. "Part B > Subpart B3 > Chapter B3-6 > B3-6-02 Debt-to-Income Ratios"
  level: number;
  pageStart: number;
  pageEnd?: number;
  text: string;
  headingStack: string[]; // For building paths
  lowConfidence?: boolean;
}

/**
 * Source-specific heading patterns
 * Updated based on actual Fannie Mae Selling Guide format
 */
const SOURCE_PATTERNS: Record<GuidelineSource, HeadingPattern[]> = {
  fannie_mae: [
    // Part (e.g., "Part B. Origination Through Closing")
    {
      regex: /^\s*Part ([A-Z])[.\s]+(.+)$/im,
      level: 1,
      extract: (m) => ({ id: `Part ${m[1] || ''}`, title: (m[2] || '').trim() }),
    },
    // Chapter heading (e.g., "Chapter A4-1, Maintaining Seller/Servicer Eligibility: Overview")
    {
      regex: /^\s*Chapter ([A-Z]\d+-\d+)[,.\s]+(.+)$/im,
      level: 2,
      extract: (m) => ({ id: m[1] || '', title: (m[2] || '').trim() }),
    },
    // Section – standard: ID + optional title + optional date, end of line
    // Matches standalone headings like: "B3-5.1-01, General Requirements (10/05/2022)"
    {
      regex: /^\s*([A-Z]\d+-\d+(?:\.\d+)?-\d+)(?:[,\s]+(.+?)(?:\s*\(\d{2}\/\d{2}\/\d{4}\))?)?$/im,
      level: 3,
      extract: (m) => ({ id: m[1] || '', title: (m[2] || '').trim() }),
    },
    // Section – concatenated: ID + title terminated by date (no $ required)
    // Catches headings merged with body text by PDF extraction, e.g.:
    // "B3-5.1-01, General Requirements for Credit Scores (10/05/2022) This topic contains..."
    {
      regex: /^\s*([A-Z]\d+-\d+(?:\.\d+)?-\d+)[,\s]+([^(\n]{1,200}?)\s*\(\d{2}\/\d{2}\/\d{4}\)/im,
      level: 3,
      extract: (m) => ({ id: m[1] || '', title: (m[2] || '').trim() }),
    },
  ],
  
  freddie_mac: [
    // Chapter (e.g., "Chapter 5401: Income and Employment")
    {
      regex: /^Chapter (\d{4})[:\s]+(.+)$/im,
      level: 1,
      extract: (m) => ({ id: m[1] || '', title: (m[2] || '').trim() }),
    },
    // Section (e.g., "Section 5401.1: Calculating Income")
    {
      regex: /^Section (\d{4}\.\d+)[:\s]+(.+)$/im,
      level: 2,
      extract: (m) => ({ id: m[1] || '', title: (m[2] || '').trim() }),
    },
    // Subsection (e.g., "5401.1(a) Wage Income")
    {
      regex: /^(\d{4}\.\d+\([a-z]\))[:\s]+(.+)$/im,
      level: 3,
      extract: (m) => ({ id: m[1] || '', title: (m[2] || '').trim() }),
    },
  ],
};

// Words that indicate a section ID is a cross-reference, not a heading boundary
const REFERENCE_LAST_WORDS = new Set([
  'see', 'refer', 'note', 'per', 'from', 'under', 'and', 'or', 'to',
  'in', 'as', 'for', 'of', 'by', 'via', 'including', 'within', 'at',
]);

/**
 * Split a line at section ID boundaries, but NOT at cross-reference positions.
 * Handles PDF extraction quirk where chapter headers + section IDs + body text
 * get merged onto a single line.
 */
function splitOnSectionBoundaries(line: string): string[] {
  const sectionIdRe = /[A-Z]\d+-\d+(?:\.\d+)?-\d+/g;
  const splitPositions: number[] = [];
  let match;

  while ((match = sectionIdRe.exec(line)) !== null) {
    if (match.index === 0) continue; // already at line start — no split needed
    const before = line.slice(0, match.index).trimEnd().toLowerCase();
    // Strip trailing punctuation like "(" to find the real last word
    // e.g. "guidelines (see B3-5.3-07" → lastWord should be "see", not "("
    const stripped = before.replace(/[\s(]+$/, '');
    const lastWord = stripped.split(/\s+/).pop() ?? '';
    // Only split if not a cross-reference context
    if (!REFERENCE_LAST_WORDS.has(lastWord)) {
      splitPositions.push(match.index);
    }
  }

  if (splitPositions.length === 0) return [line];

  const parts: string[] = [];
  let start = 0;
  for (const pos of splitPositions) {
    const part = line.slice(start, pos).trim();
    if (part) parts.push(part);
    start = pos;
  }
  const last = line.slice(start).trim();
  if (last) parts.push(last);
  return parts;
}

/**
 * Detect structure in cleaned pages
 * Updated to handle Fannie Mae's actual format better
 */
export function detectStructure(
  pages: CleanedPage[],
  source: GuidelineSource
): DetectedSection[] {
  const patterns = SOURCE_PATTERNS[source];
  const sections: DetectedSection[] = [];
  let currentHeadingStack: string[] = [];
  let currentSection: Partial<DetectedSection> | null = null;
  let textBuffer: string[] = [];
  
  for (const page of pages) {
    // Pre-process: split lines that have section IDs embedded mid-line
    // (PDF extraction sometimes merges chapter headers, section IDs, and body text onto one line)
    const rawLines = page.text.split('\n');
    const lines: string[] = [];
    for (const rawLine of rawLines) {
      lines.push(...splitOnSectionBoundaries(rawLine));
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const trimmed = line.trim();
      
      if (trimmed.length === 0) {
        textBuffer.push('');
        continue;
      }
      
      // Skip "Published [date]" lines
      if (/^Published\s+\w+\s+\d+,\s+\d{4}/i.test(trimmed)) {
        continue;
      }
      
      // Try to match heading patterns
      let matched = false;
      for (const pattern of patterns) {
        const match = trimmed.match(pattern.regex);
        if (match) {
          // Validate that this looks like a real heading
          // (not a reference in the middle of text like "see B3-5.1-01")
          const isLineStart = !line.match(/^\s{4,}/); // reject deeply-indented inline references
          // Check the matched portion length, not the full line — collapseWrappedLines
          // can merge a heading with the body text that follows it
          const matchedLength = match[0].length;
          const isShortEnough = matchedLength < 300;

          if (isLineStart && isShortEnough) {
            // Extract heading info before title lookahead
            const { id, title: rawTitle } = pattern.extract(match);

            // Reject cross-references: if the matched text or extracted title ends
            // with ")", ").", ")," but NOT a date like "(08/07/2019)"
            const matchEnd = match[0].trimEnd();
            const titleEnd = (rawTitle || '').trimEnd();
            const looksLikeCrossRef =
              (/\)[.;,]?$/.test(matchEnd) || /\)[.;,]?$/.test(titleEnd)) &&
              !/\(\d{2}\/\d{2}\/\d{4}\)[.;,]?$/.test(matchEnd);
            if (looksLikeCrossRef) {
              continue; // skip — this is a cross-reference, not a heading
            }

            // If no title on this line, peek at the next non-empty line
            let cleanTitle = rawTitle;
            if (!cleanTitle || cleanTitle.trim().length === 0) {
              let j = i + 1;
              while (j < lines.length && !lines[j]?.trim()) j++;
              const nextLine = lines[j]?.trim();
              if (nextLine && nextLine.length < 200 &&
                  !/^Published/i.test(nextLine) &&
                  !/^[A-Z]\d+-/.test(nextLine)) {
                // Strip trailing date like "(06/01/2022)"
                cleanTitle = nextLine.replace(/\s*\(\d{2}\/\d{2}\/\d{4}\)\s*$/, '').trim();
                i = j; // skip the consumed title line
              }
            }

            // Still no title — use the section ID itself as a fallback title
            if (!cleanTitle || cleanTitle.trim().length === 0) {
              cleanTitle = id;
            }

            // Save previous section
            if (currentSection && textBuffer.length > 0) {
              sections.push({
                ...currentSection,
                text: textBuffer.join('\n').trim(),
                pageEnd: page.pageNumber - 1,
              } as DetectedSection);
              textBuffer = [];
            }

            // Clean up title (remove trailing "Introduction" if it's just that)
            if (cleanTitle.toLowerCase().trim() === 'introduction') {
              // Look ahead for the real title
              if (i + 1 < lines.length) {
                const nextLine = lines[i + 1]?.trim();
                if (nextLine && nextLine.length < 150 && !/^Published/i.test(nextLine)) {
                  cleanTitle = nextLine;
                  i++; // Skip next line since we used it
                }
              }
            }
            
            // Update heading stack
            currentHeadingStack = currentHeadingStack.slice(0, pattern.level - 1);
            if (pattern.level > 0) {
              currentHeadingStack[pattern.level - 1] = cleanTitle
                ? `${id} ${cleanTitle}`
                : id;
            }

            // Start new section
            currentSection = {
              sectionId: id,
              headingPath: currentHeadingStack.join(' > '),
              level: pattern.level,
              pageStart: page.pageNumber,
              headingStack: [...currentHeadingStack],
            };
            
            matched = true;
            break;
          }
        }
      }
      
      // If no heading matched, add to text buffer
      if (!matched) {
        textBuffer.push(trimmed);
      }
    }
  }
  
  // Save final section
  if (currentSection && textBuffer.length > 0 && pages.length > 0) {
    const lastPage = pages[pages.length - 1];
    if (lastPage) {
      sections.push({
        ...currentSection,
        text: textBuffer.join('\n').trim(),
        pageEnd: lastPage.pageNumber,
      } as DetectedSection);
    }
  }
  
  // Flag sections with no sectionId (couldn't parse structure)
  return sections.map(section => {
    if (!section.sectionId || section.sectionId.length === 0) {
      return { ...section, lowConfidence: true };
    }
    return section;
  });
}

/**
 * Extract cross-references from text
 * e.g., "see B3-6-02", "refer to Section 5401.1"
 */
export function extractCrossReferences(
  text: string,
  source: GuidelineSource
): string[] {
  const refs = new Set<string>();
  
  if (source === 'fannie_mae') {
    // Match Fannie Mae section IDs
    const matches = text.matchAll(/\b([A-Z]\d+-\d+-\d+)\b/g);
    for (const match of matches) {
      if (match[1]) refs.add(match[1]);
    }
  } else if (source === 'freddie_mac') {
    // Match Freddie Mac section IDs
    const matches = text.matchAll(/\b(\d{4}\.\d+(?:\([a-z]\))?)\b/g);
    for (const match of matches) {
      if (match[1]) refs.add(match[1]);
    }
  }
  
  return Array.from(refs);
}

/**
 * Validate structure quality
 */
export function validateStructure(sections: DetectedSection[]): {
  valid: boolean;
  warnings: string[];
  stats: {
    totalSections: number;
    lowConfidence: number;
    noSectionId: number;
    averageLength: number;
  };
} {
  const warnings: string[] = [];
  let lowConfidence = 0;
  let noSectionId = 0;
  let totalLength = 0;
  
  for (const section of sections) {
    if (section.lowConfidence) {
      lowConfidence++;
    }
    if (!section.sectionId) {
      noSectionId++;
      warnings.push(`Section starting on page ${section.pageStart} has no ID`);
    }
    totalLength += section.text.length;
  }
  
  const avgLength = sections.length > 0 ? Math.round(totalLength / sections.length) : 0;
  
  // Quality checks
  const lowConfidenceRate = sections.length > 0 ? lowConfidence / sections.length : 0;
  if (lowConfidenceRate > 0.1) {
    warnings.push(`${Math.round(lowConfidenceRate * 100)}% of sections have low confidence structure`);
  }
  
  return {
    valid: lowConfidenceRate < 0.2, // Fail if >20% are low confidence
    warnings,
    stats: {
      totalSections: sections.length,
      lowConfidence,
      noSectionId,
      averageLength: avgLength,
    },
  };
}
