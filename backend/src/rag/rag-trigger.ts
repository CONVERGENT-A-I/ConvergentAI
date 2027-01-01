/**
 * rag-trigger.ts
 * 3-gate system to determine when RAG retrieval should activate
 * 
 * Gates:
 * 1. Stage check - Only trigger in RAG_ELIGIBLE_STAGES (default: every stage, 0 through 5)
 * 2. Keyword regex - Must contain mortgage/guideline-related terms
 * 3. Length filter - Must be substantive (>10 chars, >2 words)
 * 
 * Goal: High precision, no false positives on greetings/small talk
 */

import { config } from './config.js';

// Gate 1: Eligible stages (from config)
const ELIGIBLE_STAGES = config.eligibleStages;

// ---------------------------------------------------------------------------
// Gate 2: Two-tier keyword system
//
// TIER 1 ("strong") — Domain-specific terms that almost never appear in casual
//   chat. Any match triggers RAG immediately, no question intent needed.
//
// TIER 2 ("weak") — Common words that overlap with everyday language (loan,
//   payment, credit, income, rate, property …). These only trigger RAG when
//   the message also contains a question signal (?, "what", "how", "can I" …).
//
// This avoids ~500ms latency on casual statements like "I made my payment"
// while still catching every real guideline question.
// ---------------------------------------------------------------------------

const TIER1_KEYWORDS = [
  // Derogatory credit — nobody says these casually
  'bankruptcy',
  'chapter 7',
  'chapter 11',
  'chapter 13',
  'foreclosures?',
  'short sale',
  'deed.?in.?lieu',
  'pre.?foreclosure',
  'waiting periods?',
  'extenuating',
  'derogatory',
  'charge.?offs?',
  'forbearance',
  'loan ?mod(?:ification)?',
  'written.?off',

  // Underwriting / compliance — clearly guideline territory
  'underwrit\\w*',
  'underwriting',
  'fannie',
  'freddie',
  'ginnie',
  'gse',
  'aus',
  'desktop underwriter',
  'loan prospector',
  'guidelines?',
  'eligibility',
  'compliance',
  'trid',
  'respa',
  'hmda',
  'ability.?to.?repay',
  'atr',
  'qm',
  'qualified mortgage',
  'non.?qm',
  'safe harbor',

  // Specific loan programs
  'conventional',
  'fha',
  'usda',
  'heloc',
  'home ?ready',
  'home ?style',
  'jumbo',
  'non.?conforming',
  'high.?balance',
  'reverse mortgage',
  'cash.?out',
  'rate.?and.?term',

  // Ratios & thresholds
  'dti',
  'debt.?to.?income',
  'ltv',
  'cltv',
  'hcltv',
  'pmi',
  'mortgage insurance',
  'mip',
  'llpa',

  // Credit-specific multi-word phrases
  'fico',
  'credit ?reports?',
  'credit ?history',
  'credit ?freeze',
  'credit ?dispute',
  'credit ?inquiry',
  'credit ?utilization',
  'credit ?scores?',
  'tradelines?',
  'authorized user',
  'no credit',
  'thin file',
  'non.?traditional credit',
  'credit ?bureau',

  // Documentation acronyms / specific terms
  'voe',
  'vod',
  'vor',
  'paystubs?',
  'pay ?stubs?',
  'w.?2s?',
  '1099s?',
  'k.?1s?',
  'schedule [a-e]',
  'profit.?(?:and|&).?loss',
  'p ?& ?l',
  'letter of explanation',

  // Property-specific terms (only terms unlikely to appear as short answers)
  'pud',
  'adu',
  'accessory.?(?:dwelling|unit)',
  'mixed.?use',
  'leasehold',
  'flood ?zone',

  // Borrower eligibility specifics (only terms unlikely to appear as short answers)
  'non.?citizen',
  'non.?permanent resident',
  'foreign national',
  'itin',
  'inter vivos',
  'first.?time.*(?:home ?buyer|buyer)',

  // Income specifics (only terms unlikely to appear as short answers)
  'gap in employment',
  'tip income',
  'capital gains',
  'trust income',

  // Asset specifics
  'gift ?funds?',
  'gift ?(?:of )?equity',
  'earnest money',
  'seller credits?',
  'seller concessions?',
  'cash.?on.?hand',
  'large deposits?',
  'down ?payment.*assist',
  'dpa',
  'bridge loans?',

  // Employment gap patterns
  'off work',
  'took.*off',
  'time off.*work',
  'work.*gap',
  'gap in employment',
  'employment gap',
  'leave of absence',

  // Closing & title specifics
  'title insurance',
  'title search',
  'closing disclosure',
  'loan estimate',
  'hud.?1',
  'power of attorney',

  // Buydown / pricing specifics
  'buydowns?',
  'origination',
];

const TIER2_KEYWORDS = [
  // Property terms that also appear as short answers to data-collection questions
  'condominium',
  'manufactured',
  'modular',
  'co.?op',
  'principal residence',
  'primary residence',
  'second home',
  'investment property',
  'owner.?occupied',
  'non.?occupant',

  // Borrower terms that also appear as short answers
  'co.?sign\\w*',
  'co.?borrow\\w*',
  'permanent resident',

  // Income terms that also appear as short answers
  'self.?employ\\w*',
  'rental income',
  'alimony',
  'child support',

  // Common words that need question context to trigger
  'loans?',
  'mortgages?',
  'credits?',
  'scores?',
  'payments?',
  'debt',
  'income',
  'ratios?',
  'rates?',
  'interest',
  'property',
  'propert\\w*',
  'appraisals?',
  'inspections?',
  'title',
  'closing',
  'equity',
  'escrow',
  'refinanc\\w*',
  'arms?',
  'adjustable',
  'fixed.?rate',
  'conforming',
  'construction',
  'renovation',
  'approval',
  'conditions?',
  'requirements?',
  'qualify\\w*',
  'eligible',

  // Generic financial
  'salary',
  'wages?',
  'commissions?',
  'business',
  'bonuse?s?',
  'overtime',
  'part.?time',
  'seasonal',
  'social security',
  'disability',
  'pension',
  'annuity',
  'dividends?',
  'freelanc\\w*',
  'employer',
  'employment',
  'military',
  'bah',

  // Generic debt
  'liabilit\\w*',
  'obligations?',
  'monthly ?payments?',
  'installments?',
  'revolving',
  'leases?',
  'charge ?cards?',
  'student loans?',
  'car ?loans?',
  'auto ?loans?',
  'personal ?loans?',
  'credit ?cards?',
  'contingent',
  'deferred',
  'collections?',
  'judgments?',
  'liens?',
  'disputes?',
  'default\\w*',
  'late payments?',
  'delinquen\\w*',
  'discharged?',

  // Generic assets
  'gifts?',
  'deposits?',
  'reserves?',
  'savings',
  '401.?k',
  'ira',
  'retirement',
  'assets?',
  'stocks?',
  'bonds?',
  'mutual funds?',
  'crypto',
  'closing costs?',
  'grants?',
  'down ?payments?',
  'assistance',
  'borrowed funds?',
  'unsecured',

  // Generic borrower terms
  'borrowers?',
  'applicants?',
  'guarantor',
  'homebuyers?',
  'first.?time',
  'citizenship',
  'green card',
  'visa',
  'trust',
  'llc',
  'vesting',

  // Generic property terms
  'condos?',
  'townho\\w*',
  'duplex',
  'triplex',
  'fourplex',
  'multi.?unit',
  'multi.?family',
  'single.?family',
  'rental',
  'vacation',
  'occupancy',
  'non.?owner',
  'rural',
  'hoa',
  'solar',
  'deed',

  // Generic docs
  'documents?',
  'documentation',
  'tax returns?',
  'bank statements?',
  'verification',
  'audited',
  'cpa',

  // Generic insurance / pricing
  'funding fee',
  'guarantee fee',
  'lender paid',
  'borrower paid',
  'premium',
  'upfront',
  'annual',
  'apr',
  'points?',
  'lock',
  'discount',
  'margin',
  'index',
  'caps?',
  'settlement',
  'impounds?',
  'notary',

  // Generic compliance
  'automated',
  'du',
  'lp',
  'stipulations?',
  'regulations?',
  'va',

  // General Q&A terms (only useful with question intent)
  'afford',
  'allowed',
  'minimum',
  'maximum',
  'limit',
  'threshold',
  'cap',
  'exception',
  'waiver',
  'exempt',
  'prohibited',
  'restriction',
  'permitted',
  'acceptable',
];

// Question-intent signals: present when the user is asking something, not stating
const QUESTION_SIGNALS = [
  '\\?',                    // explicit question mark
  '^(?:what|how|when|where|which|who|why|does|do|can|could|would|should|is|are|will|if)',
  'tell me',
  'explain',
  'what(?:\'s| is| are| does| do| if| about)',
  'how (?:much|many|long|does|do|can|is)',
  'can (?:i|we|you|my|someone)',
  'do (?:i|we|you|they)',
  'is (?:it|there|this|that|a|the|my)\\b',
  'are (?:there|they|these|the)',
  'does (?:it|this|that|the|my|a)',
  'should (?:i|we)',
  'would (?:i|it)',
  'qualify',
  'need to know',
  'wondering',
  'curious',
  'help (?:me|us)',
  'walk me through',
];

const tier1Pattern = new RegExp(
  `\\b(${TIER1_KEYWORDS.join('|')})\\b`,
  'i'
);

const tier2Pattern = new RegExp(
  `\\b(${TIER2_KEYWORDS.join('|')})\\b`,
  'i'
);

const questionPattern = new RegExp(
  `(${QUESTION_SIGNALS.join('|')})`,
  'i'
);

export interface TriggerDecision {
  shouldTrigger: boolean;
  reason: string;
  stage?: string;
  keywordMatch?: string;
}

/**
 * Determine if RAG retrieval should be triggered for a user message
 * 
 * @param userMessage - User's message text
 * @param currentStage - Current conversation stage (e.g., "2", "2.5", "3B")
 * @returns Decision object with trigger flag and reasoning
 */
export function shouldTriggerRAG(
  userMessage: string,
  currentStage: string
): TriggerDecision {
  // Gate 0: RAG disabled globally
  if (!config.enabled) {
    return {
      shouldTrigger: false,
      reason: 'RAG disabled (RAG_ENABLED=false)',
    };
  }

  // Gate 1: Stage check
  if (!ELIGIBLE_STAGES.includes(currentStage)) {
    return {
      shouldTrigger: false,
      reason: `Stage ${currentStage} not eligible for RAG`,
      stage: currentStage,
    };
  }

  // Gate 2: Length filter (substantive message)
  const trimmed = userMessage.trim();
  const wordCount = trimmed.split(/\s+/).length;

  if (trimmed.length < 10 || wordCount < 2) {
    return {
      shouldTrigger: false,
      reason: 'Message too short (likely greeting/acknowledgment)',
      stage: currentStage,
    };
  }

  // Gate 3: Two-tier keyword match

  // Tier 1: domain-specific terms — always trigger
  const tier1Match = trimmed.match(tier1Pattern);
  if (tier1Match) {
    return {
      shouldTrigger: true,
      reason: 'Tier-1 keyword (always trigger)',
      stage: currentStage,
      keywordMatch: tier1Match[0],
    };
  }

  // Tier 2: common terms — only trigger with question intent
  const tier2Match = trimmed.match(tier2Pattern);
  if (tier2Match) {
    const hasQuestionIntent = questionPattern.test(trimmed);
    if (hasQuestionIntent) {
      return {
        shouldTrigger: true,
        reason: 'Tier-2 keyword + question intent',
        stage: currentStage,
        keywordMatch: tier2Match[0],
      };
    }
    return {
      shouldTrigger: false,
      reason: `Tier-2 keyword "${tier2Match[0]}" but no question intent`,
      stage: currentStage,
    };
  }

  // No keywords matched at all
  return {
    shouldTrigger: false,
    reason: 'No guideline-related keywords detected',
    stage: currentStage,
  };
}

/**
 * Check if RAG is in shadow mode (logs only, doesn't inject context)
 */
export function isRAGShadowMode(): boolean {
  return config.shadowMode;
}

/**
 * Get RAG configuration from environment
 */
export function getRAGConfig() {
  return {
    enabled: config.enabled,
    shadowMode: config.shadowMode,
    topK: config.topK,
    minSimilarity: config.minSimilarity,
    maxContextTokens: config.maxContextTokens,
    eligibleStages: config.eligibleStages,
  };
}

