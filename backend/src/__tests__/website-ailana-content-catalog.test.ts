// Website Ailana — content catalog & suggestion engine tests (Phase 7)
// Tests resource inventory, panel filtering, trigger matching, session caps,
// audience filtering, and delivery scripts.

import {
  CONTENT_CATALOG,
  getPanelResources,
  ContentSuggestionEngine,
  DELIVERY_SCRIPTS,
} from '../website-ailana/content-catalog.js';

console.log('🧪 Website Ailana — Content Catalog & Delivery Tests\n');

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

// ── Resource inventory ─────────────────────────────────────────────────────

console.log('\n── Resource inventory ──\n');

assert(
  CONTENT_CATALOG.length >= 17,
  `Catalog has at least 17 resources (got ${CONTENT_CATALOG.length})`,
);

const generalCount = CONTENT_CATALOG.filter(r => r.audience === 'general').length;
const cusoCount = CONTENT_CATALOG.filter(r => r.audience === 'cuso').length;
const cuCount = CONTENT_CATALOG.filter(r => r.audience === 'credit_union').length;

assert(generalCount === 6, `6 general resources (got ${generalCount})`);
assert(cusoCount === 5, `5 CUSO-specific resources (got ${cusoCount})`);
assert(cuCount === 6, `6 CU-specific resources (got ${cuCount})`);

const ids = CONTENT_CATALOG.map(r => r.id);
assert(new Set(ids).size === ids.length, 'All resource IDs are unique');

assert(
  CONTENT_CATALOG.filter(r => r.status === 'available').map(r => r.id).join() === 'CTN-01,CTN-02,CTN-03,CTN-04,CTN-05,CTN-06',
  'Exactly CTN-01 to CTN-06 are published (David, 29 Dec)',
);

// ── Panel filtering by visitor type ────────────────────────────────────────

console.log('\n── Panel filtering ──\n');

const cusoPanelResources = getPanelResources('cuso');
const cuPanelResources = getPanelResources('credit_union');
const unknownPanelResources = getPanelResources('unknown');

assert(
  cusoPanelResources.length > 0,
  `CUSO panel has resources (got ${cusoPanelResources.length})`,
);
assert(
  !cusoPanelResources.some(r => r.id === 'CTN-U02' || r.id === 'CTN-U03' || r.id === 'CTN-U04'),
  'CUSO panel hides CU-specific operational docs (CTN-U02, U03, U04)',
);
assert(
  cusoPanelResources[0]?.id === 'CTN-C01',
  `CUSO panel first item is CTN-C01 (got ${cusoPanelResources[0]?.id})`,
);

assert(
  cuPanelResources.length > 0,
  `CU panel has resources (got ${cuPanelResources.length})`,
);
assert(
  !cuPanelResources.some(r => r.id === 'CTN-C01' || r.id === 'CTN-C02' || r.id === 'CTN-C03'),
  'CU panel hides CUSO-specific docs (CTN-C01, C02, C03)',
);
assert(
  cuPanelResources[0]?.id === 'CTN-U01',
  `CU panel first item is CTN-U01 (got ${cuPanelResources[0]?.id})`,
);

assert(
  unknownPanelResources.length >= 4,
  `Unknown panel has at least 4 general resources (got ${unknownPanelResources.length})`,
);
assert(
  !unknownPanelResources.some(r => r.audience === 'cuso' || r.audience === 'credit_union'),
  'Unknown panel hides all CUSO and CU-specific resources',
);
assert(
  unknownPanelResources[0]?.id === 'CTN-01',
  `Unknown panel first item is CTN-01 Phygital Imperative (got ${unknownPanelResources[0]?.id})`,
);

// ── Content suggestion engine ──────────────────────────────────────────────

console.log('\n── Suggestion engine ──\n');

const engine = new ContentSuggestionEngine();

assert(engine.canOffer === true, 'Engine starts with offers available');
assert(engine.offersRemaining === 3, 'Engine starts with 3 offers remaining');

const suggestion1 = engine.checkForSuggestion('Tell me about compliance and SAFE Act', 'unknown');
assert(
  suggestion1 !== null && suggestion1.resource.id === 'CTN-03',
  `Compliance query triggers CTN-03 (got ${suggestion1?.resource.id})`,
);
assert(
  typeof suggestion1!.script === 'string' && suggestion1!.script.length > 20,
  'Suggestion includes a delivery script',
);

assert(engine.offersRemaining === 2, 'After 1 offer, 2 remaining');

const suggestion1b = engine.checkForSuggestion('More about compliance please', 'unknown');
assert(
  suggestion1b === null || suggestion1b.resource.id !== 'CTN-03',
  'Same topic (CTN-03) not re-offered',
);

const suggestion2 = engine.checkForSuggestion('What about ROI and business case?', 'unknown');
assert(
  suggestion2 !== null && suggestion2.resource.id === 'CTN-04',
  `ROI query triggers CTN-04 (got ${suggestion2?.resource.id})`,
);

const suggestion3 = engine.checkForSuggestion('Tell me about eClosing digital closing', 'unknown');
assert(
  suggestion3 !== null,
  'Third offer still available',
);
assert(engine.offersRemaining === 0, 'After 3 offers, 0 remaining');

const suggestion4 = engine.checkForSuggestion('What about integration capabilities?', 'unknown');
assert(
  suggestion4 === null,
  'Fourth offer blocked — session cap reached',
);
assert(engine.canOffer === false, 'canOffer is false after cap reached');

// ── Audience filtering in suggestions ──────────────────────────────────────

console.log('\n── Audience filtering in suggestions ──\n');

const cusoEngine = new ContentSuggestionEngine();
const cusoSuggestion = cusoEngine.checkForSuggestion(
  'How do we deploy across our member credit unions?',
  'cuso',
);
assert(
  cusoSuggestion !== null && cusoSuggestion.resource.audience === 'cuso',
  `CUSO visitor gets CUSO resource (${cusoSuggestion?.resource.id})`,
);

const cuEngine = new ContentSuggestionEngine();
const cuSuggestion = cuEngine.checkForSuggestion(
  'How does BranchPortal work in our branches?',
  'credit_union',
);
assert(
  cuSuggestion !== null && cuSuggestion.resource.audience === 'credit_union',
  `CU visitor gets CU resource (${cuSuggestion?.resource.id})`,
);

const unknownEngine = new ContentSuggestionEngine();
const unknownCusoAttempt = unknownEngine.checkForSuggestion(
  'How do we deploy across our member credit unions?',
  'unknown',
);
assert(
  unknownCusoAttempt === null || unknownCusoAttempt.resource.audience === 'general',
  'Unknown visitor does NOT get CUSO-specific resource',
);

// ── CUSO-specific delivery scripts ─────────────────────────────────────────

console.log('\n── Delivery scripts ──\n');

const cusoDeployEngine = new ContentSuggestionEngine();
(cusoDeployEngine as any)._visitorType = 'cuso';
const deployOffer = cusoDeployEngine.checkForSuggestion(
  'How does the multi-tenant deployment work?',
  'cuso',
);
assert(
  deployOffer !== null && deployOffer.script.includes('member credit unions'),
  'CUSO CTN-C01 uses CUSO-specific script mentioning "member credit unions"',
);

assert(
  typeof DELIVERY_SCRIPTS.emailConfirmImmediate('Platform Overview') === 'string',
  'emailConfirmImmediate script generates correctly',
);
assert(
  typeof DELIVERY_SCRIPTS.contentNotAvailable === 'string' && DELIVERY_SCRIPTS.contentNotAvailable.length > 20,
  'contentNotAvailable script is defined',
);
assert(
  typeof DELIVERY_SCRIPTS.deliveryPreferenceAsk === 'string',
  'deliveryPreferenceAsk script is defined',
);

// ── Delivery preference ────────────────────────────────────────────────────

console.log('\n── Delivery preference tracking ──\n');

const prefEngine = new ContentSuggestionEngine();
assert(prefEngine.getDeliveryPreference() === null, 'No preference initially');
prefEngine.setDeliveryPreference('immediate');
assert(prefEngine.getDeliveryPreference() === 'immediate', 'Preference set to immediate');
prefEngine.setDeliveryPreference('queued');
assert(prefEngine.getDeliveryPreference() === 'queued', 'Preference updated to queued');

// ── Summary ────────────────────────────────────────────────────────────────

console.log(`\n${'═'.repeat(60)}`);
console.log(`✨ Website Ailana Content Catalog: ${passed}/${total} tests passed`);
console.log('═'.repeat(60));
