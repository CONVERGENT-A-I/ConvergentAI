// Re-asking an unanswered question (David's test, session RM_KVirQZDUqggm, Dec 28, 2026): the same
// existing-relationship question was asked four times word for word while the borrower was cut off
// mid-answer. Now: longer end-of-turn wait; a re-ask is never the same sentence; after two
// unanswered replies code offers a loan officer or skipping the question; its answer settles it.
import { ailanaConfig } from '../config/ailana-config.js';
import { STUCK_FIELD_TRANSFER_OFFER, rephraseTaskOnReask, transferOfferApplies } from '../context/reask.js';
import { SessionContextManager } from '../context/session-context-manager.js';
import { isContextualLoanOfficerTransferConfirmation } from '../lib/mlo-transfer-intent.js';

console.log('🧪 Re-ask wording, loan officer offer after two unanswered replies, turn timing\n');

let total = 0;
function assert(cond: boolean, name: string, detail?: unknown) {
  total++;
  if (cond) console.log(`  ✅ ${total}. ${name}`);
  else { console.error(`  ❌ ${total}. FAILED: ${name}`, typeof detail === 'string' ? detail : JSON.stringify(detail ?? '')); process.exit(1); }
}

const ER_QUESTION = 'Have you worked with your lending institution before for a mortgage, or is this your first time exploring this with us?';

// ── turn timing: LiveKit's turn-detector defaults, overridable ──
{
  const saved = { min: process.env.TURN_MIN_DELAY_MS, max: process.env.TURN_MAX_DELAY_MS };
  delete process.env.TURN_MIN_DELAY_MS; delete process.env.TURN_MAX_DELAY_MS;
  assert(ailanaConfig.turnMinDelayMs === 300 && ailanaConfig.turnMaxDelayMs === 2500, 'default end-of-turn wait is 300–2500 ms (was a 500 ms ceiling)');
  process.env.TURN_MAX_DELAY_MS = '3000';
  assert(ailanaConfig.turnMaxDelayMs === 3000, 'TURN_MAX_DELAY_MS overrides the ceiling');
  process.env.TURN_MAX_DELAY_MS = '100';
  assert(ailanaConfig.turnMaxDelayMs === 300, 'the ceiling is never below the floor');
  if (saved.min === undefined) delete process.env.TURN_MIN_DELAY_MS; else process.env.TURN_MIN_DELAY_MS = saved.min;
  if (saved.max === undefined) delete process.env.TURN_MAX_DELAY_MS; else process.env.TURN_MAX_DELAY_MS = saved.max;
}

// ── the re-ask task never tells the model to say the same sentence again ──
{
  const task = `CURRENT TASK:\nCollect existing_relationship\n\nAsk: "${ER_QUESTION}"\nDO NOT ASK FOR ANY OTHER FIELD.`;
  const again = rephraseTaskOnReask(task);
  assert(!again.includes(`Ask: "${ER_QUESTION}"`), 'the scripted Ask: line is removed', again);
  assert(again.includes('You already asked') && again.includes('new, shorter words'), 'replaced by "ask again in new words"', again);
  assert(again.includes('DO NOT ASK FOR ANY OTHER FIELD'), 'the rest of the task stays');
  const exact = rephraseTaskOnReask('CURRENT TASK:\nCollect military_rural\n\nAsk EXACTLY this: "Do you have any military service history?"');
  assert(!/Ask EXACTLY this/.test(exact), '"Ask EXACTLY this" is also replaced');
  const plain = rephraseTaskOnReask('CURRENT TASK:\nCollect monthly_debt\n\nDO NOT ASK FOR ANY OTHER FIELD.');
  assert(/has not answered this yet/.test(plain), 'a task with no scripted line gets the rule appended');
}

// ── where the offer applies ──
assert(transferOfferApplies('1', 'existing_relationship') && transferOfferApplies('2', 'gross_annual_income'), 'intake stages 1 and 2');
assert(!transferOfferApplies('0', 'intent') && !transferOfferApplies('2.5', 'affordability_panel_active') && !transferOfferApplies('3A', 'contact_email'), 'not the opening, the panel or account setup');
assert(!transferOfferApplies('1', 'mortgage_goal') && !transferOfferApplies('2', 'stage2_closing_offer'), 'not fields with their own scripted flow');

/** A Stage 1 manager with every LLM call stubbed: `fill` decides what the "extractor" captures. */
function stage1Manager(fill: (cm: SessionContextManager, text: string) => void = () => {}) {
  const cm = new SessionContextManager({} as any, {} as any);
  const p: any = cm.getProfile();
  p.Q9_confirmed = true;
  p.mortgage_goal = 'purchase'; p.mortgage_goal_confirmed = true; p.transaction_type = 'TT-PUR';
  p.occupancy = 'primary'; p.occupancy_confirmed = true;
  cm.setActiveStage('1');
  cm.setCurrentPendingField('existing_relationship');
  const anyCm = cm as any;
  anyCm.turnCount = 5; // past the opening turn
  anyCm.handleGlobalConfirmation = async () => false;
  anyCm.checkForGlobalCorrections = async () => false;
  anyCm.saveConversationTurn = async () => {};
  anyCm.syncToDatabase = async () => {};
  anyCm.runStage1Extraction = async (text: string) => fill(cm, text);
  return { cm, p };
}

// ── 1 unanswered reply → new words; 2 → the offer (made once); its answer settles the field ──
{
  const { cm, p } = stage1Manager();
  assert(cm.getDynamicContext().includes(`Ask: "${ER_QUESTION}"`), 'first ask: the scripted question');
  await cm.onUserTurn('so it is being sold by a builder');
  assert(cm.getFieldAttemptCount('existing_relationship') === 1, 'one unanswered reply counted');
  const second = cm.getDynamicContext();
  assert(!second.includes(`Ask: "${ER_QUESTION}"`) && second.includes('You already asked'), 'second ask: told to use new words, not the same sentence');
  assert(!cm.isTransferOfferDue(), 'no offer after one unanswered reply');

  await cm.onUserTurn('in Location City and I make 80,000');
  assert(cm.isTransferOfferDue(), 'two unanswered replies → the offer is due');
  assert(cm.getDynamicContext().includes('Do NOT ask it again'), 'the model is told not to ask a third time (code adds the offer)');
  (cm as any).currentUserText = 'wait, why does that matter?';
  assert(!cm.isTransferOfferDue(), 'a question that turn is answered first — the offer waits');
  (cm as any).currentUserText = 'in Location City and I make 80,000';

  cm.markTransferOffered();
  assert(!cm.isTransferOfferDue() && cm.isTransferOfferOpen(), 'offer made once, now open for the next reply');
  assert(/licensed loan officer/.test(STUCK_FIELD_TRANSFER_OFFER) && /skip that question/.test(STUCK_FIELD_TRANSFER_OFFER) && /\?$/.test(STUCK_FIELD_TRANSFER_OFFER), 'offer: loan officer or skip, as a question');

  await cm.onUserTurn('what would the loan officer do?');
  assert(cm.isTransferOfferOpen() && cm.getPendingField() === 'existing_relationship', 'a question about the offer keeps it open (nothing skipped)');

  await cm.onUserTurn("let's just keep going");
  assert(cm.takeTransferOfferAnswered(), 'this reply answered the offer');
  assert(!cm.isTransferOfferOpen(), 'the offer closes');
  assert(p.existing_relationship_confirmed === true && cm.getPendingField() !== 'existing_relationship', 'not answered → the question is skipped and the flow moves on', cm.getPendingField());
  assert(!cm.isTransferOfferDue(), 'never offered twice');
}

// ── answering the question in reply to the offer keeps the answer ──
{
  const { cm, p } = stage1Manager((m, text) => {
    if (/first time/.test(text)) {
      const prof: any = m.getProfile();
      prof.existing_relationship = 'no'; prof.existing_relationship_confirmed = true;
      m.advanceWorkflow();
    }
  });
  await cm.onUserTurn('hmm'); await cm.onUserTurn('well');
  cm.markTransferOffered();
  await cm.onUserTurn("oh it's my first time with you");
  assert(p.existing_relationship === 'no' && cm.getPendingField() !== 'existing_relationship', 'the answer is captured, not skipped');
}

// ── the try limit: never throws away an answer given on the last try ──
{
  const { cm, p } = stage1Manager((m, text) => {
    if (/yes/.test(text)) {
      const prof: any = m.getProfile();
      prof.existing_relationship = 'yes'; prof.existing_relationship_confirmed = true;
      m.advanceWorkflow();
    }
  });
  (cm as any).fieldAttempts.existing_relationship = 3; // offer never got said (backstop at 4)
  await cm.onUserTurn('yes, I had my last mortgage with you');
  assert(p.existing_relationship === 'yes', 'answer on the last try is kept (it used to be replaced by the "no" default)', p.existing_relationship);
}
{
  const { cm, p } = stage1Manager();
  (cm as any).fieldAttempts.existing_relationship = 3;
  await cm.onUserTurn('uh');
  assert(p.existing_relationship_confirmed === true && cm.getPendingField() !== 'existing_relationship', 'still unanswered at the limit → skipped');
}

// ── a short reply to the offer ──
assert(isContextualLoanOfficerTransferConfirmation('yes', true) && isContextualLoanOfficerTransferConfirmation('connect me', true), '"yes" / "connect me" → transfer');
assert(!isContextualLoanOfficerTransferConfirmation("sure, let's skip it", true) && !isContextualLoanOfficerTransferConfirmation('no, keep going', true), '"skip it" / "keep going" → no transfer');

console.log(`\n✨ ALL ${total} RE-ASK / OFFER TESTS PASSED`);
