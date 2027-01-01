import 'dotenv/config';
import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);


const testFiles = [
  'stage1-foundation.test.ts',
  'stage2-calculation-aus.test.ts',
  'stage3-prompts-findings.test.ts',
  'stage4-frontend-integration.test.ts',
  'stage5-audit-logging.test.ts',
  'stage6-prequal-letter.test.ts',
  'stage7-e2e-flow.test.ts',
  'stage8-v87-features.test.ts',
  'refinance-flow.test.ts',
  'heloc-flow.test.ts',
  'stage9-compliance-audit-gaps.test.ts',
  'stage10-edge-cases-boundaries.test.ts',
  'audit-fixes-verification.test.ts',
  'ui-field-correction.test.ts',
  'production-fixes.test.ts',
  'expressive-mode-e1-e2-e3.test.ts',
  'verbal-submit-flow.test.ts',
  'mlo-transfer-intent.test.ts',
  'contact-input.test.ts',
  'contact-sequence.test.ts',
  'security-hardening.test.ts',
  // Section 0 (generic intent & fact capture) — pure building blocks
  'section0-ledger.test.ts',
  'section0-normalize.test.ts',
  'section0-router.test.ts',
  'section0-safety-net.test.ts',
  // Section 0 — wiring: ledger → profile sync / no-repeat flow, and flag-off parity with the demo build
  'section0-sync.test.ts',
  'section0-sim-checks.test.ts',
  'section0-compliance.test.ts',
  'section0-handoff.test.ts',
  'section0-first-screen.test.ts',
  'section0-flag-off.test.ts',
  // Stage 6 Phase 1 — scripted transfer wait, answer detection, honest call-back booking
  'stage6-transfer.test.ts',
  'stage6-post-call.test.ts',
  'stage6-transfer-zip.test.ts',
  'stage25-panel-flow.test.ts',
  'reask-offer.test.ts',
  // LiveAgent UI R1 (LIVEAGENT_INTEGRATION_ENABLED). The DB suite skips unless LIVEAGENT_TEST_DATABASE_URL is set.
  'liveagent-unit.test.ts',
  'liveagent-recap.test.ts',
  'liveagent-flag-off.test.ts',
  'liveagent-db.test.ts',
];

console.log('🚀 Running Complete ConvergentAI Multi-Track Test Suite...\n');

let allPassed = true;

for (const file of testFiles) {
  const filePath = path.join(__dirname, file);
  try {
    execSync(`npx tsx "${filePath}"`, { stdio: 'inherit' });
  } catch (err) {
    console.error(`❌ Test Suite ${file} failed.`);
    allPassed = false;
    process.exit(1);
  }
}

if (allPassed) {
  console.log('\n======================================================');
  console.log(`✨ ALL ${testFiles.length} CONVERGENTAI UNIT & INTEGRATION TEST SUITES PASSED!`);
  console.log('======================================================\n');
  process.exit(0);
}
