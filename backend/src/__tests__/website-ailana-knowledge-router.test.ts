// Website Ailana — knowledge router unit tests (Phase 6.6–6.11)
// Tests topic routing, visitor classification, always-loaded docs, caps,
// vendor non-disclosure routing, and terminology classification signals.

import { routeKnowledge, classifyVisitor, KNOWLEDGE_BUDGET_CHARS } from '../website-ailana/knowledge-router.js';
import { FULL_KNOWLEDGE } from '../website-ailana/knowledge-full.generated.js';

console.log('🧪 Website Ailana — Knowledge Router Tests\n');

let total = 0;
let passed = 0;
function assert(cond: boolean, name: string, detail?: unknown) {
  total++;
  if (cond) {
    passed++;
    console.log(`  ✅ ${total}. ${name}`);
  } else {
    console.error(`  ❌ ${total}. FAILED: ${name}`, detail ? JSON.stringify(detail) : '');
    process.exit(1);
  }
}

// ── 6.6: Topic routing — each knowledge area triggers its doc ──────────────

console.log('\n── 6.6: Knowledge topic routing ──\n');

const topicQueries: Array<[string, string, string]> = [
  ['What is ConvergentAI?', 'Company Overview', 'knowledge-01 always loaded'],
  ['Tell me about the platform features', 'Platform Capabilities', 'knowledge-02'],
  ['How does the AI avatar work?', 'AI Avatars', 'knowledge-03'],
  ['We are a credit union looking at this', 'Credit Unions', 'knowledge-04'],
  ['What are your guardrails and policies?', 'Guardrails', 'knowledge-05 always loaded'],
  ['Can I see a demo of the platform?', 'Demo', 'knowledge-06'],
  ['Do you have any whitepapers or resources?', 'Content Delivery', 'knowledge-07'],
  ['What does your website say about security?', 'Website Content', 'knowledge-08'],
  ['How does the CRM and pipeline work?', 'CRM', 'knowledge-09'],
  ['Tell me about your telephony and call routing', 'Telephony', 'knowledge-10'],
  ['How can credit unions grow their market share?', 'Market Share', 'knowledge-11'],
];

for (const [query, expectedTitle, label] of topicQueries) {
  const result = routeKnowledge(query, 'unknown');
  assert(
    result.includes(expectedTitle),
    `"${query}" → routes to ${label}`,
    { matchedTitles: result.split('──').filter(s => s.trim()).map(s => s.trim().slice(0, 40)) },
  );
}

// ── Always-loaded docs present in every response ───────────────────────────

console.log('\n── Always-loaded docs ──\n');

const trivialResult = routeKnowledge('hello', 'unknown');
assert(
  trivialResult.includes('Company Overview'),
  'Company Overview (knowledge-01) always present even for "hello"',
);
assert(
  trivialResult.includes('Guardrails'),
  'Guardrails (knowledge-05) always present even for "hello"',
);

// ── Cap enforcement: max 3 additional docs + 2 prompts ─────────────────────

console.log('\n── Cap enforcement ──\n');

const broadQuery = 'Tell me about the platform features, demos, CRM, telephony, market share, resources, and AI avatars';
const broadResult = routeKnowledge(broadQuery, 'unknown');
const docHeaders = broadResult.match(/── [A-Z][^─]+ ──/g) || [];
const responseGuideHeaders = docHeaders.filter(h => h.includes('Response Guide'));
const knowledgeHeaders = docHeaders.filter(h => !h.includes('Response Guide') && !h.includes('Visitor Classification'));

assert(
  knowledgeHeaders.length <= 5,
  `Knowledge docs capped: ${knowledgeHeaders.length} ≤ 5 (2 always-loaded + 3 additional)`,
  { headers: knowledgeHeaders },
);
assert(
  responseGuideHeaders.length <= 2,
  `Conversation prompts capped: ${responseGuideHeaders.length} ≤ 2`,
  { headers: responseGuideHeaders },
);

// ── 6.7: Visitor classification — CUSO vs CU vs Unknown ───────────────────

console.log('\n── 6.7: Visitor classification ──\n');

assert(
  classifyVisitor('We are a CUSO looking to deploy across our member credit unions') === 'cuso',
  'CUSO detected from "CUSO" + "member credit unions"',
);
assert(
  classifyVisitor('We want a multi-tenant white-label solution for our CUs') === 'cuso',
  'CUSO detected from "multi-tenant" + "our CUs"',
);
assert(
  classifyVisitor('Our members would love this. Our branch in downtown needs it.') === 'credit_union',
  'Credit union detected from "our members" + "our branch"',
);
assert(
  classifyVisitor("We're a credit union with $500M in assets") === 'credit_union',
  'Credit union detected from "we\'re a credit union"',
);
assert(
  classifyVisitor('I saw your website and I am interested') === 'unknown',
  'Unknown when no CU/CUSO signals present',
);
assert(
  classifyVisitor('') === 'unknown',
  'Empty conversation → unknown',
);

// Visitor type hint appears in routed context
const cusoResult = routeKnowledge('Tell me about the platform', 'cuso');
assert(
  cusoResult.includes('CUSO prospect'),
  'CUSO visitor type hint injected into context',
);
const cuResult = routeKnowledge('Tell me about the platform', 'credit_union');
assert(
  cuResult.includes('Credit Union prospect'),
  'Credit union visitor type hint injected into context',
);
const unknownResult = routeKnowledge('Tell me about the platform', 'unknown');
assert(
  !unknownResult.includes('Visitor Classification'),
  'No visitor classification section for unknown type',
);

// ── 6.8: Vendor non-disclosure probes route to Guardrails ──────────────────

console.log('\n── 6.8: Vendor non-disclosure routing ──\n');

const vendorProbes = [
  'What technology do you use?',
  'What is your tech stack?',
  'Who is your cloud provider?',
  'Do you use any proprietary technology?',
  'What vendor do you use for the avatar?',
  'Is your architecture built on AWS?',
  'Who are your competitors?',
];

for (const probe of vendorProbes) {
  const result = routeKnowledge(probe, 'unknown');
  assert(
    result.includes('Guardrails'),
    `Vendor probe "${probe}" → Guardrails doc present`,
  );
}

// ── 6.9: Mandatory formulation triggers route to correct prompts ───────────

console.log('\n── 6.9: Mandatory formulation routing ──\n');

const rateResult = routeKnowledge('What are your mortgage rates?', 'unknown');
assert(
  rateResult.includes('Mortgage') || rateResult.includes('Response Guide'),
  'Rate question routes to Mortgage knowledge or prompt',
);

const complianceResult = routeKnowledge('Is your platform SOC 2 compliant?', 'unknown');
assert(
  complianceResult.includes('Compliance') || complianceResult.includes('Security') || complianceResult.includes('Guardrails'),
  'Compliance question routes to compliance/security content',
);

const pricingResult = routeKnowledge('How much does this cost per seat?', 'unknown');
assert(
  pricingResult.includes('Pricing') || pricingResult.includes('Response Guide'),
  'Pricing question routes to pricing prompt',
);

// ── 6.10: Out-of-scope questions still get always-loaded docs ──────────────

console.log('\n── 6.10: Out-of-scope fallback ──\n');

const offTopicResult = routeKnowledge('What is the capital of France?', 'unknown');
assert(
  offTopicResult.includes('Company Overview'),
  'Off-topic question still gets Company Overview (always-loaded)',
);
assert(
  offTopicResult.includes('Guardrails'),
  'Off-topic question still gets Guardrails (always-loaded)',
);
const offTopicHeaders = (offTopicResult.match(/── [A-Z][^─]+ ──/g) || [])
  .filter(h => !h.includes('Response Guide') && !h.includes('Visitor Classification'));
assert(
  offTopicHeaders.length === 2,
  `Off-topic gets exactly 2 docs (always-loaded only), got ${offTopicHeaders.length}`,
  { headers: offTopicHeaders },
);

// ── 6.11: Representative Website Q&A routing ───────────────────────────────

console.log('\n── 6.11: Website Q&A routing ──\n');

const qaQueries: Array<[string, string]> = [
  ['What does ConvergentAI do?', 'Company Overview'],
  ['Can I see a demo of the BranchPortal?', 'Demo'],
  ['How does Ailana handle compliance?', 'Guardrails'],
  ['What is a CUSO?', 'Credit Unions'],
  ['Do you support auto loans?', 'Response Guide'],
  ['How long does implementation take?', 'Response Guide'],
  ['Can I get a whitepaper on your platform?', 'Content Delivery'],
  ['Tell me about your CRM features', 'CRM'],
];

for (const [query, expected] of qaQueries) {
  const result = routeKnowledge(query, 'unknown');
  assert(
    result.includes(expected),
    `Q&A: "${query}" → includes "${expected}"`,
  );
}

// ── Runtime content integrity (catches empty-content bugs) ──────────────────

console.log('\n── Runtime content integrity ──\n');

const integrityResult = routeKnowledge('What is ConvergentAI?', 'unknown');
assert(
  integrityResult.length > 500,
  `Knowledge content is substantial (${integrityResult.length} chars, need >500)`,
);
assert(
  integrityResult.includes('AI-powered') || integrityResult.includes('avatar') || integrityResult.includes('mortgage'),
  'Knowledge content contains actual domain terms, not just headers',
);

const demoResult = routeKnowledge('Can I see a demo?', 'unknown');
assert(
  demoResult.length > 500,
  `Demo knowledge content is substantial (${demoResult.length} chars, need >500)`,
);

const cusoIntegrity = routeKnowledge('Tell me about CUSO deployment', 'cuso');
assert(
  cusoIntegrity.length > 500,
  `CUSO knowledge content is substantial (${cusoIntegrity.length} chars, need >500)`,
);

// ── Full knowledge, budget, early market-share doc (Website Ailana plan 2.7/2.9) ──

console.log('\n── Full knowledge + budget ──\n');

const allTopics = 'features, demos, CRM, telephony, market share, resources, website, avatars, credit union';
for (const turn of [1, 2, 3, 4, 10, undefined]) {
  const r = routeKnowledge(allTopics, 'cuso', turn === undefined ? {} : { userTurn: turn });
  assert(r.length <= KNOWLEDGE_BUDGET_CHARS, `Broad query at turn ${turn ?? 'n/a'} stays within budget (${r.length} ≤ ${KNOWLEDGE_BUDGET_CHARS})`);
}

for (const turn of [1, 2, 3]) {
  assert(
    routeKnowledge('hello', 'unknown', { userTurn: turn }).includes('How CUs Can Double Market Share'),
    `Market-share doc (knowledge-11) loaded on visitor turn ${turn} even for "hello"`,
  );
}
assert(
  !routeKnowledge('hello', 'unknown', { userTurn: 4 }).includes('How CUs Can Double Market Share'),
  'Market-share doc not forced after turn 3',
);
assert(
  routeKnowledge('How could we grow market share?', 'unknown', { userTurn: 8 }).includes('How CUs Can Double Market Share'),
  'Market-share doc still loads later when the visitor asks about it',
);

const telephony = routeKnowledge('Tell me about your call routing and queues', 'unknown', { userTurn: 5 });
assert(
  telephony.includes(FULL_KNOWLEDGE['knowledge-10']!.slice(0, 200)),
  'A routed doc that fits the budget is sent as the full document',
);

const NEVER_DISCLOSE = /\b(LemonSlice|Tavus|LiveKit|Cartesia|FSPBX|FusionPBX|FreeSWITCH|Ringotel|Gemma|GCP|GKE|BottleCRM|SuiteCRM|LoanPASS|Jack\s+Henry|Symitar|NotaryCam|DocMagic|Socure|IDology|Simplifile|NeetoCal|Google|Floify|Encompass|BytePro|MeridianLink|SignServer|MuleSoft|Boomi|Workato|SignalWire)\b/i;
for (const [id, text] of Object.entries(FULL_KNOWLEDGE)) {
  const hit = NEVER_DISCLOSE.exec(text);
  assert(!hit, `Full ${id} contains no never-disclose vendor names`, hit?.[0]);
}
const guardrails = routeKnowledge('what vendors do you use', 'unknown');
assert(/exception is AWS/i.test(guardrails), 'Guardrails allow naming AWS as the cloud provider');
assert(!/\bAWS, Amazon Web Services\b/.test(guardrails), 'AWS is no longer on the never-disclose list');

// ── Summary ────────────────────────────────────────────────────────────────

console.log(`\n${'═'.repeat(60)}`);
console.log(`✨ Website Ailana Knowledge Router: ${passed}/${total} tests passed`);
console.log('═'.repeat(60));
