// LiveAgent R1 — transfer card + compliance filter (no database needed).
import { complianceFilter, isRestricted } from '../liveagent/compliance.js';
import { buildRecap, buildTransferCard, cityStateOf, firstNameOf, productLabel } from '../liveagent/recap.js';

console.log('🧪 LiveAgent R1 — transfer card & compliance filter\n');

let total = 0;
function assert(cond: boolean, name: string, detail?: unknown) {
  total++;
  if (cond) console.log(`  ✅ ${total}. ${name}`);
  else { console.error(`  ❌ ${total}. FAILED: ${name}`, detail ?? ''); process.exit(1); }
}

// ── compliance filter ──────────────────────────────────────────────────────
assert(complianceFilter("You're approved!") === '', 'approval wording removed');
assert(complianceFilter('Can you beat 6.25%?') === '', 'percentages (rates) removed');
assert(complianceFilter('What would my monthly payment be?') === '', 'payment questions removed');
assert(complianceFilter('My credit score is 720.') === '', 'credit score removed');
assert(complianceFilter('My SSN is 123-45-6789.') === '', 'SSN-like numbers removed');
assert(complianceFilter('The house is at 123 Main Street.') === '', 'street address removed');
assert(complianceFilter('It is 4821 Oak Ridge Dr') === '', 'street address with suffix removed');
assert(complianceFilter('We like 77 W Elm') === '', 'directional address removed');
assert(complianceFilter('Send it to 123 Oak') === '', 'bare number + street name removed');
assert(complianceFilter('Apt 4 is ours.') === '', 'apartment number removed');
assert(complianceFilter('Do I qualify for FHA?') === '', '"qualify for" removed');
assert(complianceFilter('We want to close in 3 months.') === 'We want to close in 3 months.', 'timelines are kept');
assert(complianceFilter('We have 2 kids and a dog.') === 'We have 2 kids and a dog.', 'counts are kept');
assert(complianceFilter('We are moving for work. My rate today is 7%.') === 'We are moving for work.', 'only the restricted clause is dropped');
assert(complianceFilter('I am interested in a condo.') === 'I am interested in a condo.', '"interested" is not "interest"');
assert(complianceFilter('a'.repeat(700), 600).length === 600, 'length capped');
assert(isRestricted('APR') && isRestricted('fico'), 'case-insensitive');

// ── card ───────────────────────────────────────────────────────────────────
const risky = {
  borrower_name: 'jordan smith',
  transaction_type: 'TT-PUR',
  target_price: 350_000,
  down_payment: 35_000,
  stated_credit_score: 720,
  mortgage_goal: 'get my rate under 6%',
  pre_stated_location: '123 Main Street',
  timeline: 'within 3 months',
  contact_mobile: '(423) 555-4821',
  co_borrower: 'yes',
  veteran_flagged: true,
} as any;
const card = buildTransferCard({ transferId: 't1', profile: risky, zip: '37402', stateCode: 'TN', queueName: 'TN Queue' });
const all = JSON.stringify(card);
for (const bad of ['720', 'rate', '6%', 'Main Street', '123 Main']) assert(!all.includes(bad), `card never contains "${bad}"`, all);
assert(card.recap.startsWith('Looking to buy a home around $350,000 with about 10 percent down.'), 'purchase recap: price + percent down', card.recap);
assert(card.recap.includes('Timeline: within 3 months.'), 'timeline kept', card.recap);
assert(card.recap.includes('co-borrower') && card.recap.includes('Military or veteran'), 'co-borrower and military noted');
assert(card.firstName === 'Jordan', 'first name capitalised');
assert(card.callbackLastFour === '4821', 'callback last four digits');
assert(card.product === 'Purchase' && card.specialistTitle === 'loan officer', 'product + default specialist title');
assert(card.cityState !== '123 Main Street' && !/\d/.test(card.cityState), 'address-like location never used as city/state', card.cityState);
assert(card.recap.length <= 600, 'recap ≤ 600 chars');

assert(firstNameOf({} as any) === 'Customer', 'missing name → Customer');
assert(firstNameOf({ borrower_name: '123' } as any) === 'Customer', 'non-name → Customer');
assert(buildTransferCard({ transferId: 't', profile: {} as any, zip: '', stateCode: null, queueName: null }).callbackLastFour === null, 'no phone → null last four');
assert(cityStateOf({ pre_stated_location: 'Chattanooga, TN' } as any, '37402', 'TN') === 'Chattanooga, TN', 'volunteered city/state used');
assert(cityStateOf({} as any, '', 'TN') === 'TN', 'falls back to state');
assert(buildRecap({ transaction_type: 'TT-PUR', target_price: 300_000, down_payment: 400_000 } as any).includes('$400,000 down'), 'down ≥ price → dollar amount, not a percentage');
assert(buildRecap({ transaction_type: 'TT-REF' } as any) === 'Looking to refinance their current mortgage.', 'refinance recap');
assert(productLabel('TT-HEL') === 'HELOC' && productLabel(null) === 'Mortgage', 'product labels');

console.log(`\n✨ ALL ${total} LIVEAGENT RECAP & COMPLIANCE TESTS PASSED!`);
