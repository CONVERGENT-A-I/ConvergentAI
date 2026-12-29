// Affordability panel → account setup → soft pull (test of Dec 28, 2026): no setup restart loop,
// corrections asked as corrections, "submit" asks before setup starts, answer-first on the panel,
// and Ailana's panel script knows the layout (purchase) without any live values.
import {
  ACCOUNT_SETUP_FIELDS,
  PREFILL_FIELDS,
  SOFT_PULL_DISCLOSURE_SCRIPT,
  SOFT_PULL_ONLY_OFFER_SCRIPT,
  UPGRADE_OFFER_SCRIPT,
  UPGRADE_START_SCRIPT,
  hasVerifiedAccount,
  upgradeOfferScript,
  prefillReadBackAgain,
  buildContactCorrectionPrompt,
  inAccountSetup,
  isSubmitRequest,
  lastQuestionOf,
} from '../stage25/panel-flow.js';
import { buildStage25Instructions } from '../prompts/stage25-affordability.js';
import { SessionContextManager } from '../context/session-context-manager.js';

console.log('🧪 Stage 2.5 — affordability panel, account setup and soft pull flow\n');

let total = 0;
function assert(cond: boolean, name: string, detail?: unknown) {
  total++;
  if (cond) console.log(`  ✅ ${total}. ${name}`);
  else { console.error(`  ❌ ${total}. FAILED: ${name}`, typeof detail === 'string' ? detail : JSON.stringify(detail ?? '')); process.exit(1); }
}

// ── account setup is never treated as "on the panel" (the loop that ended the test call) ──
for (const f of ['contact_confirm_display', 'otp_verification', 'soft_pull_authorization', 'prefill_name_address', 'prefill_credit_range']) {
  assert(inAccountSetup('2.5', f) && ACCOUNT_SETUP_FIELDS.has(f), `${f} is account setup (a "yes please" there answers setup)`);
}
assert(inAccountSetup('3A', null), 'stage 3A is account setup');
assert(!inAccountSetup('2.5', 'affordability_panel_active'), 'the panel itself is not account setup');

// ── "submit": explicit always; a plain agreement only after a question about submitting ──
const SUBMIT = /\b(?:submit\s*(?:for\s*me|it|review|my\s*review|this|now)?|can\s+you\s+submit|please\s+submit|go\s+ahead\s+(?:and\s+)?submit|run\s+the\s+review|proceed\s+with\s+review|send\s+my\s+scenario|do\s+it\s+for\s+me|send\s+it|yes\s+submit|let'?s\s+submit|go\s+ahead|let'?s\s+go|proceed|ready\s+to\s+submit|i'?m\s+ready|yes\s+please|sounds\s+good|looks\s+good(?:.*?)\bsubmit\b)\b/i;
const walkThrough = "One important note: you can submit for the formal eligibility review at any time. Shall we walk through it together?";
const submitQ = "Whenever you feel ready, you can submit this. Would you like to submit now?";
assert(!isSubmitRequest('sounds good', walkThrough, SUBMIT), '"sounds good" to "Shall we walk through it together?" is not a submit (even though the intro mentions submitting)');
assert(isSubmitRequest('sounds good', submitQ, SUBMIT), '"sounds good" to "Would you like to submit now?" is a submit');
assert(isSubmitRequest('yes please', 'Would you like me to submit that now for you?', SUBMIT), '"yes please" after the submit question');
assert(isSubmitRequest('please submit it', walkThrough, SUBMIT), 'saying "submit" is always a submit');
assert(!isSubmitRequest('what does this mean', submitQ, SUBMIT), 'a question is not a submit');
assert(lastQuestionOf('No question here.') === '', 'no question → empty');
assert(/soft credit check/.test(UPGRADE_OFFER_SCRIPT) && /\?$/.test(UPGRADE_OFFER_SCRIPT) && !/full name/.test(UPGRADE_OFFER_SCRIPT),
  'stated-mode submit explains the soft check and asks before setup starts (no name question yet)');

// ── contact corrections: only the flagged fields, worded as corrections ──
{
  const cm = new SessionContextManager({} as any, {} as any);
  const p: any = cm.getProfile();
  cm.setActiveStage('3A');
  p.contact_name = 'David Pattern';
  p.contact_email = 'dvid@gmail.com';
  p.contact_mobile = '+13264285201';
  cm.setCurrentPendingField('contact_confirm_display');
  const routed = cm.routeNamedContactFieldCorrection('my name is incorrect, spelled incorrectly, and the email is incorrect as well');
  assert(routed, 'name + email correction is routed');
  assert(p.contact_mobile === '+13264285201', 'the phone number is kept');
  assert(!p.contact_name && !p.contact_email, 'name and email are cleared for re-entry');
  assert(JSON.stringify(p._contactCorrectionFields) === '["name","email"]', 'the flagged fields are remembered in order', p._contactCorrectionFields);
  assert(cm.getPendingField() === 'contact_full_name', 'the name is asked first', cm.getPendingField());
  const nameAsk = buildContactCorrectionPrompt(cm.getPendingField(), p) || '';
  assert(nameAsk.startsWith("Got it — let's fix your name and email. First,") && /spell your full name/.test(nameAsk), 'name re-ask names both fixes', nameAsk);
  assert(!/set up your secure account|Before we run your review/.test(nameAsk), 'the re-ask is not the account-setup opener (no "starting over")');
  const emailAsk = buildContactCorrectionPrompt('contact_email', p) || '';
  assert(emailAsk.startsWith('Thank you. ') && /correct email address/.test(emailAsk), 'then the email is asked as a correction', emailAsk);
  assert(buildContactCorrectionPrompt('contact_mobile', p) === null, 'the mobile number is not re-asked');
  assert(buildContactCorrectionPrompt('contact_email', {}) === null, 'no correction in progress → normal question');
  cm.triggerUpgradeToVerifiedMode();
  assert(p._contactCorrectionFields === null && p._upgradeOfferOpen === false, 'a fresh setup clears correction and offer state');
}

// ── the panel script: purchase knows the layout, submit button, answer first ──
{
  const pur = buildStage25Instructions({ transaction_type: 'TT-PUR', affordability_mode: 'stated' } as any);
  const ref = buildStage25Instructions({ transaction_type: 'TT-REF' } as any);
  assert(pur.includes('SCREEN LAYOUT REFERENCE') && pur.includes('IN THE MIDDLE') && pur.includes('NEAR THE BOTTOM'), 'purchase: layout with positions');
  assert(pur.includes('a "Submit for review" button') && !pur.includes('No "Submit for review" button'), 'purchase: the submit button is on the panel (Item 12)');
  assert(!pur.includes('MUST reaffirm'), 'over-guideline narrations no longer must push submission');
  assert(!/brings? it down|to the left/.test(pur), 'no suggestion of which number to change (Item 11)');
  assert(pur.includes('You can submit for the formal review at any point either way, and if'), 'PR-5 restates that submission stays available (Item 12)');
  assert(!buildStage25Instructions({ transaction_type: 'TT-PUR', military_rural: 'military', credit_range: '590' } as any).includes('Q46 ADDENDUM'), 'no program auto-selection (Item 34)');
  assert(pur.includes('ANSWER FIRST') && pur.includes('CASH TO CLOSE IS MORE THAN THEY HAVE') && pur.includes('"OVER GUIDELINE"'), 'purchase: answer-first, cash shortfall and over-guideline guidance');
  assert(/never guess, read out or refer to a specific value/.test(pur), 'purchase: layout only — no live values');
  assert(!ref.includes('SCREEN LAYOUT REFERENCE') && /tapping the "Submit for review"/.test(ref), 'refinance: its own panel, not the purchase layout');
  for (const [name, text] of [['purchase', pur], ['refinance', ref]] as const) {
    assert(!/\b(you('| a)re approved|you will be approved|guaranteed)\b/i.test(text.replace(/NEVER use:[^\n]*/g, '')), `${name}: no approval wording`);
  }
}

// ── answer first: a question on the panel holds back the submit offer for that reply ──
{
  const cm = new SessionContextManager({} as any, {} as any);
  cm.setActiveStage('2.5');
  cm.setCurrentPendingField('affordability_panel_active');
  // (currentUserText: the live manager's copy of this turn — spoken turns are processed on a clone.)
  (cm as any).currentUserText = 'the amount of money necessary to close is 40000 and I only have 30000, why?';
  assert(cm.getDynamicContext().includes('Do NOT offer to submit for review in this reply'), 'question → answer first, no submit offer');
  (cm as any).currentUserText = 'okay';
  assert(!cm.getDynamicContext().includes('THIS TURN: the borrower asked'), 'no question → no note');
  cm.setActiveStage('2');
  (cm as any).currentUserText = 'why?';
  assert(!cm.getDynamicContext().includes('THIS TURN: the borrower asked'), 'only on the panel (stage 2.5)');
}

// ── a spoken turn updates the live manager's copy of the turn (the note was a turn late on voice) ──
{
  const cm = new SessionContextManager({} as any, {} as any);
  (cm as any).clone = () => ({ onUserTurn: async () => {} }); // no real extraction in this test
  (cm as any).applyCompletedExtractions = () => {};
  cm.triggerBackgroundExtraction('  why do I need forty thousand?  ');
  assert((cm as any).currentUserText === 'why do I need forty thousand?', 'spoken turn text is available to this reply', (cm as any).currentUserText);
}

// ── text chat: a question during the soft-pull read-back → answer, then the same read-back ──
{
  const prof = { contact_name: 'David Patten', zip_code: '37402', employer: 'Acme', crs_open_accounts: 1, crs_late_payments: 0, credit_range: '742' };
  const name = prefillReadBackAgain('prefill_name_address', prof) || '';
  assert(name.startsWith('Coming back to your results — I have your name listed as David Patten') && /\?$/.test(name), 'name/address read-back repeated', name);
  assert(/employer listed as Acme/.test(prefillReadBackAgain('prefill_employer', prof) || ''), 'employer read-back');
  assert(/1 open account and no late payments/.test(prefillReadBackAgain('prefill_accounts', prof) || ''), 'accounts read-back (singular)');
  const credit = prefillReadBackAgain('prefill_credit_range', prof) || '';
  assert(/Excellent range/.test(credit) && !/742/.test(credit), 'credit read-back: the category only, never the score', credit);
  assert(prefillReadBackAgain('contact_email', prof) === null, 'not on a read-back step → nothing');
  assert(PREFILL_FIELDS.size === 4 && [...PREFILL_FIELDS].every((f) => ACCOUNT_SETUP_FIELDS.has(f)), 'the four read-back steps are account setup');
}

// ── soft pull: the credit check runs once, and talking during it never declines it ──
{
  const { activateSimulation, getSimRecords } = await import('../section0/sim-mocks.js');
  activateSimulation({ userdata: () => ({}) } as any); // mocked bureau — never a real pull
  const savedS0 = process.env.SECTION_0_ENABLED;
  process.env.SECTION_0_ENABLED = 'false'; // same stage logic either way; avoids the universal extractor's LLM call
  const stub = (m: any) => {
    m.handleGlobalConfirmation = async () => false;
    m.checkForGlobalCorrections = async () => false;
    m.saveConversationTurn = async () => {};
    m.syncToDatabase = async () => {};
    return m as SessionContextManager;
  };
  const setup = () => {
    const cm = stub(new SessionContextManager({} as any, {} as any));
    const p: any = cm.getProfile();
    Object.assign(p, {
      mortgage_goal: 'purchase', transaction_type: 'TT-PUR', contact_name: 'David Patten', otp_verified: true,
      contact_email: 'david@example.com', contact_mobile: '5551234567',
      soft_pull_consent: 'pending', soft_pull_disclosure_delivered: true, soft_pull_disclosure_delivered_at: Date.now() - 20000,
    });
    cm.setActiveStage('3A');
    cm.setCurrentPendingField('soft_pull_authorization');
    (cm as any).turnCount = 20;
    return { cm, p };
  };

  {
    const { cm } = setup();
    const before = getSimRecords().crsPulls;
    const copy = stub(cm.clone());
    await copy.onUserTurn('yes go ahead');
    assert(getSimRecords().crsPulls === before, 'spoken "yes": the background copy orders no credit pull (the voice hook does, once)');
    assert(copy.getPendingField() === 'soft_pull_authorization' && copy.getProfile().soft_pull_consent === 'pending', 'spoken "yes": the copy does not move the step before the result is in');
  }
  {
    const { cm, p } = setup();
    const before = getSimRecords().crsPulls;
    await cm.onUserTurn('yes go ahead');
    assert(getSimRecords().crsPulls === before + 1 && p.soft_pull_consent === 'accepted', 'typed "yes": exactly one credit pull');
    assert(cm.getPendingField() === 'prefill_name_address' && !p.prefilled_fields_confirmed?.name_address && !p.prefill_name_address_delivered,
      'typed "yes": next is the name/address read-back — the "yes" does not confirm details not yet shown', { pending: cm.getPendingField() });
  }
  {
    const { cm, p } = setup();
    p.soft_pull_consent = 'accepted'; // the voice hook took the "yes"; the check is running
    (cm as any).fieldAttempts.soft_pull_authorization = 2; // one more counted try used to decline the soft pull
    const copy = stub(cm.clone());
    await copy.onUserTurn('okay it is taking a while');
    assert(copy.getProfile().soft_pull_consent === 'accepted' && copy.getFieldAttemptCount('soft_pull_authorization') === 2,
      'speech during the credit check is not counted as a try and never declines the soft pull', { consent: copy.getProfile().soft_pull_consent, attempts: copy.getFieldAttemptCount('soft_pull_authorization') });
  }
  // ── declined the soft pull (account and code already done) → stated panel; submit offers only the soft pull ──
  {
    const { cm, p } = setup();
    await cm.onUserTurn('no thanks, not right now');
    assert(p.soft_pull_consent === 'declined' && cm.getActiveStage() === '2.5' && p.affordability_mode === 'stated',
      'declined soft pull → the panel is stated mode (a verified code alone used to count as verified: "submit" gave findings with no credit check)', { stage: cm.getActiveStage(), mode: p.affordability_mode });
    assert(hasVerifiedAccount(p) && upgradeOfferScript(p) === SOFT_PULL_ONLY_OFFER_SCRIPT && !/setting up your secure account/.test(SOFT_PULL_ONLY_OFFER_SCRIPT),
      '"submit" then offers only the soft credit check — not account setup again');
    const said = cm.startVerifiedUpgrade(UPGRADE_START_SCRIPT);
    assert(said === SOFT_PULL_DISCLOSURE_SCRIPT && cm.getPendingField() === 'soft_pull_authorization' && cm.getActiveStage() === '3A',
      '"yes" → straight to the soft-pull disclosure', { said, pending: cm.getPendingField() });
    assert(p.contact_name === 'David Patten' && p.contact_email === 'david@example.com' && p.contact_mobile === '5551234567' && p.otp_verified === true,
      'contact details and the verified code are kept (they used to be wiped and setup restarted)');
    assert(p.soft_pull_consent === 'pending' && p.soft_pull_disclosure_delivered === true, 'consent asked again (disclosure marked as said)');
    p.soft_pull_disclosure_delivered_at = Date.now() - 20000; // the borrower answers after hearing it
    const before = getSimRecords().crsPulls;
    await cm.onUserTurn('yes go ahead');
    assert(getSimRecords().crsPulls === before + 1 && cm.getPendingField() === 'prefill_name_address', 'then "yes" → one credit pull and the read-backs');
  }
  {
    const fresh = stub(new SessionContextManager({} as any, {} as any));
    assert(!hasVerifiedAccount(fresh.getProfile()) && upgradeOfferScript(fresh.getProfile()) === UPGRADE_OFFER_SCRIPT, 'no account yet → the full setup offer, as before');
    assert(fresh.startVerifiedUpgrade(UPGRADE_START_SCRIPT) === UPGRADE_START_SCRIPT && fresh.getPendingField() === 'contact_full_name', 'no account yet → setup starts with the full name');
  }
  if (savedS0 === undefined) delete process.env.SECTION_0_ENABLED; else process.env.SECTION_0_ENABLED = savedS0;
}

console.log(`\n✨ ALL ${total} STAGE 2.5 PANEL FLOW TESTS PASSED`);
