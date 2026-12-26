// Stage 6 — the conversation after a completed loan officer call: one welcome-back with one
// callback offer, then open questions; explicit requests still work; flag off changes nothing.
import 'dotenv/config';

import {
  POST_CALL_OFFER,
  POST_CALL_OPEN,
  POST_CALL_RETURN,
  POST_CALL_TASK,
  POST_CALL_WELCOME,
  POST_CALL_WELCOME_AGAIN,
  POST_CALL_WELCOME_REPEAT,
  POST_CALL_CALLBACK_UNAVAILABLE,
  POST_CALL_RESUME_OPENING,
  flowPositionToSave,
  resumeAfterCallLine,
  stripApology,
  buildPostCallInstructions,
  isPostCallField,
  postCallWelcomeStep,
  shouldClassifyPostCallTurn,
} from '../stage6/post-call.js';
import { buildDynamicContext, buildStaticInstructions } from '../prompts/ailana-system.js';
import { SessionContextManager } from '../context/session-context-manager.js';
import { timeZoneForState } from '../utils/state-timezones.js';

console.log('🧪 Stage 6 — after the loan officer call\n');

let total = 0;
function assert(cond: boolean, name: string, detail?: unknown) {
  total++;
  if (cond) console.log(`  ✅ ${total}. ${name}`);
  else { console.error(`  ❌ ${total}. FAILED: ${name}`, typeof detail === 'string' ? detail : JSON.stringify(detail ?? '')); process.exit(1); }
}

const saved = { s0: process.env.SECTION_0_ENABLED, s6: process.env.STAGE_6_ENABLED };
const flags = (s6: boolean) => {
  delete process.env.SECTION_0_ENABLED;
  if (s6) process.env.STAGE_6_ENABLED = 'true'; else delete process.env.STAGE_6_ENABLED;
};

// ── States ────────────────────────────────────────────────────────────────────────────────
assert([POST_CALL_RETURN, POST_CALL_OFFER, POST_CALL_OPEN].every(isPostCallField), 'the three post-call states are recognised');
assert(!isPostCallField('escalation_preference') && !isPostCallField(null) && !isPostCallField(''), 'other fields are not post-call states');

// ── Welcome-back: once with the one offer, then never again ──────────────────────────────
const first = postCallWelcomeStep(POST_CALL_RETURN);
assert(first?.text === POST_CALL_WELCOME && first.next === POST_CALL_OFFER && first.first, 'first return → full welcome-back, then the offer state');
assert(/how was your call with the loan officer/i.test(POST_CALL_WELCOME) && /schedule a callback/i.test(POST_CALL_WELCOME) && /another question/i.test(POST_CALL_WELCOME), 'welcome-back asks about the call and offers a callback or another question');
assert(!/connect you/i.test(POST_CALL_WELCOME), 'welcome-back does not offer another live connection');
for (const f of [POST_CALL_OFFER, POST_CALL_OPEN]) {
  const again = postCallWelcomeStep(f);
  assert(again?.text === POST_CALL_WELCOME_AGAIN && again.next === POST_CALL_OPEN && !again.first, `later return from ${f} → short welcome, open questions`);
}
assert(!/callback|call back|loan officer|connect|schedule/i.test(POST_CALL_WELCOME_AGAIN), 'the later welcome offers nothing');
assert(postCallWelcomeStep('escalation_preference') === null && postCallWelcomeStep(null) === null, 'no call took place → normal resume greeting');
const repeat = postCallWelcomeStep(POST_CALL_RETURN, true);
assert(repeat?.text === POST_CALL_WELCOME_REPEAT && repeat.next === POST_CALL_OPEN && !repeat.first, 'back from a second call after the offer was made → no second offer');
assert(!/callback|connect|schedule/i.test(POST_CALL_WELCOME_REPEAT), 'the repeat welcome offers nothing');

// ── When a turn is classified (latency gate) ─────────────────────────────────────────────
assert(shouldClassifyPostCallTurn(POST_CALL_OFFER, 'yes', POST_CALL_WELCOME), 'the reply to the one offer is always classified ("yes" = callback)');
assert(shouldClassifyPostCallTurn(POST_CALL_OFFER, 'it went great', POST_CALL_WELCOME), 'feedback about the call is classified too (the classifier says none)');
assert(!shouldClassifyPostCallTurn(POST_CALL_OPEN, 'what is PMI?', 'PMI is mortgage insurance.'), 'an ordinary question is not classified — no extra model call');
assert(!shouldClassifyPostCallTurn(POST_CALL_OPEN, 'thanks', 'Your loan officer is the right person for documents.'), 'a plain thanks after an answer is not classified');
assert(shouldClassifyPostCallTurn(POST_CALL_OPEN, 'actually can you book me a callback for Friday', null), 'an explicit callback request is classified');
assert(shouldClassifyPostCallTurn(POST_CALL_OPEN, 'connect me to the loan officer again', null), 'an explicit transfer request is classified');
assert(shouldClassifyPostCallTurn(POST_CALL_OPEN, 'yes please', 'Would you like me to schedule a callback with your loan officer?'), 'a yes to a callback question Ailana asked (after the borrower raised it) is classified');

// ── Prompts: post-call replaces Stage 5 escalation, only with the flag on ────────────────
flags(true);
const postL2 = buildStaticInstructions('5', { current_pending_field: POST_CALL_OPEN } as any);
assert(postL2.includes('After the loan officer call'), 'flag on + post-call → the post-call prompt');
assert(!postL2.includes("Whenever you're ready, I can connect you"), 'the Stage 5 "I can connect you" reminder is gone');
assert(!/Live transfer now, or schedule a time\?/.test(postL2), 'the rate gate no longer offers a transfer');
assert(/overrides any rule above that says to offer a connection/.test(postL2), 'post-call prompt overrides the general "offer to connect" rule');
assert(/Never quote, estimate or match a rate/.test(postL2) && /Never promise or imply approval/.test(postL2), 'compliance lines are in the post-call prompt');
assert(buildStaticInstructions('5', { current_pending_field: 'escalation_preference' } as any).includes('SAFE Act escalation'), 'flag on, no call yet → normal Stage 5 prompt');
const postL3 = buildDynamicContext({} as any, POST_CALL_OPEN, '5');
assert(postL3.includes(POST_CALL_TASK), 'flag on → post-call CURRENT TASK');
assert(!postL3.includes(`Collect ${POST_CALL_OPEN}`), 'the post-call state is never asked for as a field');

const withOverride = buildDynamicContext({} as any, POST_CALL_OPEN, '5', false, { taskOverride: 'CURRENT TASK:\nBefore anything else, ask ONE quick check' } as any);
assert(withOverride.includes(POST_CALL_TASK) && !withOverride.includes('ONE quick check'), 'Section 0 quick checks / handoff re-asks do not replace the post-call task');

flags(false);
assert(buildStaticInstructions('5', { current_pending_field: POST_CALL_OPEN } as any).includes('SAFE Act escalation'), 'flag off → Stage 5 prompt unchanged');
assert(!buildDynamicContext({} as any, POST_CALL_OPEN, '5').includes(POST_CALL_TASK), 'flag off → no post-call task');

// ── Compliance of every fixed line ───────────────────────────────────────────────────────
for (const line of [POST_CALL_WELCOME, POST_CALL_WELCOME_AGAIN, POST_CALL_WELCOME_REPEAT, POST_CALL_CALLBACK_UNAVAILABLE, buildPostCallInstructions()]) {
  assert(!/\d+(\.\d+)?\s*%|approved|you qualify|social security|SSN/i.test(line.replace(/Never promise or imply approval/, '')), `no rate, approval or SSN in: "${line.slice(0, 50)}…"`);
}
assert(!/booked|scheduled for/i.test(POST_CALL_CALLBACK_UNAVAILABLE) && /can't book/i.test(POST_CALL_CALLBACK_UNAVAILABLE), 'calendar unavailable → says nothing was booked');

// ── State survives the frontend snapshot and the workflow ────────────────────────────────
flags(true);
const scm = new SessionContextManager({} as any, {} as any);
scm.hydrateFromSnapshot('5', { escalation_preference: 'live_transfer', current_pending_field: POST_CALL_RETURN, mlo_call_zip: '37402' });
assert(scm.getPendingField() === POST_CALL_RETURN && scm.getActiveStage() === '5', 'restore keeps the post-call state (not the connect-or-callback question)');
assert((scm.getProfile() as any).mlo_call_zip === '37402', 'restore keeps the ZIP of the completed call (for a callback)');
scm.setCurrentPendingField(POST_CALL_OPEN);
scm.advanceWorkflow();
assert(scm.getPendingField() === POST_CALL_OPEN, 'the workflow does not move open questions on to session closing');

// ── Mid-application calls resume where the borrower left off ─────────────────────────────
assert(JSON.stringify(flowPositionToSave('2', 'gross_annual_income')) === '{"stage":"2","field":"gross_annual_income"}', 'a transfer mid-application saves the stage and the open question');
for (const st of ['0', '1', '2.5', '3', '3A', '3B']) assert(flowPositionToSave(st, 'x') !== null, `stage ${st} counts as mid-application`);
assert(flowPositionToSave('2.5', 'affordability_panel_active', true) === null, 'affordability panel already submitted → the review is running, nothing to resume');
for (const st of ['4', '5']) assert(flowPositionToSave(st, 'escalation_preference') === null, `stage ${st} is after the application — nothing to resume`);
assert(flowPositionToSave('2', null) === null && flowPositionToSave('2', POST_CALL_OPEN) === null, 'no open question / post-call state → nothing saved');
assert(stripApology('I apologize for the interruption. What is your gross annual household income before taxes?') === 'What is your gross annual household income before taxes?', 'apology opener removed ("for the interruption")');
assert(stripApology('I apologize — it seems there was a brief interruption. Could you tell me your name?') === 'Could you tell me your name?', 'apology opener removed ("— it seems…")');
assert(stripApology('What is your timeline?') === 'What is your timeline?', 'a question without an apology is untouched');
assert(stripApology('I apologize — which one would you like to fix: your name, email, or mobile number?') === 'Which one would you like to fix: your name, email, or mobile number?', 'apology and question in one sentence → only the apology is removed');
const resume = resumeAfterCallLine('I apologize for that. What is your gross annual household income before taxes?');
assert(resume === `${POST_CALL_RESUME_OPENING} What is your gross annual household income before taxes?`, 'resume line = welcome back + the saved question');
assert(!!resume && !/apologi|callback|connect/i.test(resume), 'the resume line has no apology and offers nothing');
assert(resumeAfterCallLine(undefined) === null, 'no fixed re-ask line → the model words the resume');

flags(true);
const mid = new SessionContextManager({} as any, {} as any);
mid.setActiveStage('2');
mid.setCurrentPendingField('monthly_debt');
mid.rememberFlowPosition();
mid.setActiveStage('5'); // what the transfer does next
mid.setCurrentPendingField(null);
mid.rememberFlowPosition(); // a second call from Stage 5 keeps the saved position
assert((mid.getProfile() as any).resume_stage === '2' && (mid.getProfile() as any).resume_field === 'monthly_debt', 'position saved before the Stage 5 jump and kept');
const restored = new SessionContextManager({} as any, {} as any);
restored.hydrateFromSnapshot('5', { ...mid.getProfile(), current_pending_field: POST_CALL_RETURN });
const pos = restored.takeFlowPosition();
assert(pos?.stage === '2' && pos.field === 'monthly_debt', 'the saved position survives the frontend snapshot');
assert(restored.takeFlowPosition() === null && !('resume_stage' in restored.getProfile()), 'the saved position is used once, then cleared');
flags(false);
const off = new SessionContextManager({} as any, {} as any);
off.setActiveStage('2');
off.setCurrentPendingField('monthly_debt');
off.rememberFlowPosition();
assert(!('resume_stage' in off.getProfile()), 'flag off → nothing saved (demo build unchanged)');

// ── A call back that could only be noted closes the handoff without "booked" ─────────────
{
  const prev = process.env.SECTION_0_ENABLED;
  process.env.SECTION_0_ENABLED = 'true';
  const cm = new SessionContextManager({} as any, {} as any);
  cm.onHandoffResult('noted');
  assert(!cm.isHandoffActive() && cm.getHandoffMode() !== 'booked', 'noted → handoff closed, never marked booked');
  if (prev === undefined) delete process.env.SECTION_0_ENABLED; else process.env.SECTION_0_ENABLED = prev;
}

// ── Shared time-zone table ───────────────────────────────────────────────────────────────
assert(timeZoneForState('tn') === 'America/New_York' && timeZoneForState('AZ') === 'America/Phoenix' && timeZoneForState('ZZ') === null, 'state → time zone');

if (saved.s0 === undefined) delete process.env.SECTION_0_ENABLED; else process.env.SECTION_0_ENABLED = saved.s0;
if (saved.s6 === undefined) delete process.env.STAGE_6_ENABLED; else process.env.STAGE_6_ENABLED = saved.s6;

console.log(`\n✅ All ${total} Stage 6 post-call checks passed`);
process.exit(0);
