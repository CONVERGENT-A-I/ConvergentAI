// Stage 6 — the borrower confirms the ZIP (and its area) before a loan officer transfer rings.
import {
  ZIP_ASK,
  ZIP_ASK_AFTER_NO,
  ZIP_NO_QUEUE_GIVE_UP,
  lowestDigitConfidence,
  zipNoQueuePrompt,
  zipReadBackPrompt,
  zipReadBackReason,
  classifyZipConfirmReply,
  isLiveConnectRequest,
  stateCodeForZip,
  statedZipIn,
  zipConfirmPrompt,
  zipConfirmRepeat,
  zipCorrectionIn,
  zipPlace,
} from '../stage6/transfer-zip.js';
import { normalizeSpokenZip } from '../lib/mlo-transfer-intent.js';
import { SessionContextManager } from '../context/session-context-manager.js';

console.log('🧪 Stage 6 — transfer ZIP confirmation\n');

let total = 0;
function assert(cond: boolean, name: string, detail?: unknown) {
  total++;
  if (cond) console.log(`  ✅ ${total}. ${name}`);
  else { console.error(`  ❌ ${total}. FAILED: ${name}`, typeof detail === 'string' ? detail : JSON.stringify(detail ?? '')); process.exit(1); }
}

// ── ZIP → state ──
const states: Array<[string, string | null]> = [
  ['37402', 'TN'], ['78242', 'TX'], ['90001', 'CA'], ['10001', 'NY'], ['02108', 'MA'], ['20001', 'DC'],
  ['20101', 'VA'], ['73301', 'TX'], ['33101', 'FL'], ['99501', 'AK'], ['96813', 'HI'], ['54000', 'WI'],
  ['00901', null], ['09001', null], ['96201', null], ['3740', null], ['abcde', null],
];
for (const [zip, want] of states) assert(stateCodeForZip(zip) === want, `ZIP ${zip} → ${want ?? 'no state'}`, stateCodeForZip(zip));

// ── the area named in the question ──
assert(zipPlace('37402') === 'Tennessee', 'a stated ZIP names its state');
assert(zipPlace('54000', { zip: '54000', place: 'Lahore, Punjab' }) === 'Lahore, Punjab', 'the IP-detected ZIP names the place the lookup returned (not the US prefix guess)');
assert(zipPlace('54000', { zip: '54000', place: '' }) === null, 'IP-detected ZIP without a place names nothing (never a guessed state)');
assert(zipPlace('37402', { zip: '54000', place: 'Lahore, Punjab' }) === 'Tennessee', 'a different (stated) ZIP still names its own state');
assert(zipPlace('37402', { zip: '37402', place: '<script>' }) === null, 'an odd place string is not spoken');

// ── wording ──
const ask = zipConfirmPrompt('37402', 'Tennessee');
assert(ask.includes('37402') && ask.includes('Tennessee') && ask.trim().endsWith('?'), 'the question names the ZIP and the area and asks', ask);
assert(zipConfirmPrompt('37402', null) === 'Before I connect you, I have the ZIP code 37402. Is that the right area for your loan officer?', 'no area → the ZIP alone');
assert(zipConfirmRepeat('37402', 'Tennessee') !== ask, 'the re-ask is not the same question verbatim');
for (const line of [ask, zipConfirmRepeat('37402', 'Tennessee'), ZIP_ASK, ZIP_ASK_AFTER_NO]) {
  assert(!/\b(rate|approv|qualif|guarantee)/i.test(line), `no rate / approval wording: "${line.slice(0, 40)}…"`);
}

// ── the borrower's reply ──
const replies: Array<[string, string]> = [
  ['Yes', 'yes'], ['yeah that is correct', 'yes'], ["that's right", 'yes'], ['Sure, go ahead', 'yes'],
  ['No problem, go ahead', 'yes'], ['ok', 'yes'],
  ['No', 'no'], ['no that is not right', 'no'], ["that's wrong", 'no'], ['use a different one', 'no'],
  ['yes but not that one', 'no'], ['nope', 'no'],
  ['hmm', 'unclear'], ['what is a zip code', 'unclear'], ['', 'unclear'],
];
for (const [text, want] of replies) assert(classifyZipConfirmReply(text) === want, `"${text}" → ${want}`, classifyZipConfirmReply(text));

// ── a live connection request during callback scheduling ──
assert(isLiveConnectRequest('Connect me to a loan officer.'), '"Connect me to a loan officer" → ring again');
assert(isLiveConnectRequest('No, I would like to connect with the loan officer in that zip code.'), 'the request from the test chat → ring again');
assert(isLiveConnectRequest('can I talk to a loan officer now'), '"talk to a loan officer now" → ring again');
assert(!isLiveConnectRequest('have a loan officer call me tomorrow at 9'), 'a callback request stays in scheduling');
assert(!isLiveConnectRequest('schedule a meeting with a loan officer'), '"schedule a meeting" stays in scheduling');
assert(!isLiveConnectRequest('yes, 2 PM works'), 'a slot choice stays in scheduling');

// ── a ZIP correction during scheduling ──
const fix = (t: string) => zipCorrectionIn(t, normalizeSpokenZip(t));
assert(fix('Uh, no, actually the zip code was 37402.') === '37402', 'the correction from the test chat is picked up');
assert(fix('the zip is three seven four zero two') === '37402', 'a spoken ZIP after "zip" is picked up');
assert(fix('my number is 324 870 1012') === null, 'a phone number is not a ZIP');
assert(fix('plus 9. 324-870-1012') === null, 'a dashed phone number is not a ZIP');
assert(fix('93248701012') === null, 'a run of phone digits is not a ZIP');
assert(fix('Schedule a meeting for tomorrow 9 AM Eastern') === null, 'a time is not a ZIP');
assert(fix('yes, I will go with 2 PM EST') === null, 'a slot choice is not a ZIP');

// ── more ways to say yes / no ──
const moreReplies: Array<[string, string]> = [
  ['uh huh', 'yes'], ['mm-hmm', 'yes'], ['yup that is the one', 'yes'], ['absolutely', 'yes'], ["that's the one", 'yes'],
  ['it is', 'yes'], ['it is not', 'no'], ["that isn't right", 'no'], ['not quite', 'no'], ["I'm not sure", 'unclear'],
];
for (const [text, want] of moreReplies) assert(classifyZipConfirmReply(text) === want, `"${text}" → ${want}`, classifyZipConfirmReply(text));

// ── a ZIP stated outright at any point (self-correction) ──
const said = (t: string, purchase = true) => statedZipIn(t, normalizeSpokenZip(t), purchase);
assert(said('actually the zip code is 37403') === '37403', '"actually the zip code is 37403" → 37403');
assert(said('my zip is three seven four zero three') === '37403', 'a spoken ZIP after "zip" is picked up');
assert(said('I want to close in 30 to 45 days and I make 80000') === null, 'a number without the word "zip" is never a ZIP');
assert(said('the zip where I live now is 78242') === null, 'purchase: the ZIP of where they live now is not the search ZIP');
assert(said('my current address zip is 78242') === null, 'purchase: a current-address ZIP is ignored');
assert(said('the zip where I live now is 78242', false) === '78242', 'refinance / HELOC: the home they live in is the property');
assert(said('zip code please') === null, 'the word "zip" alone sets nothing');

// ── speech-recognition confidence of the digits ──
const words = (pairs: Array<[string, number | undefined]>) => pairs.map(([text, confidence]) => ({ text, confidence }));
assert(lowestDigitConfidence({ confidence: 0.95, words: words([['zip', 0.99], ['3', 0.9], ['7', 0.42], ['4', 0.88]]) }) === 0.42, 'the least certain digit counts, not the sentence');
assert(lowestDigitConfidence({ confidence: 0.6, words: words([['three', 0.8], ['seven', 0.9]]) }) === 0.8, 'spoken digit words count as digits');
assert(lowestDigitConfidence({ confidence: 0.66, words: words([['hello', 0.2]]) }) === 0.66, 'no digit words → the transcript confidence');
assert(lowestDigitConfidence({ confidence: 0, words: words([['3', 0], ['7', undefined]]) }) === null, 'not reported (0 / missing) → unknown, never "low"');
assert(lowestDigitConfidence(null) === null, 'no transcript → unknown');

// ── when a ZIP given in reply gets one more check ──
const reason = (o: Partial<Parameters<typeof zipReadBackReason>[0]>) =>
  zipReadBackReason({ typed: false, confidence: 0.95, minConfidence: 0.7, zipState: 'TN', statedState: null, ...o });
assert(reason({}) === null, 'clear, known area, no conflict → dial at once');
assert(reason({ confidence: 0.5 }) === 'low_confidence', 'unsure digits → read back');
assert(reason({ confidence: null }) === null, 'confidence not reported → dial (no false alarms)');
assert(reason({ statedState: 'TN' }) === null, 'same state as they named → dial');
assert(reason({ statedState: 'OH' }) === 'state_mismatch', 'different state from the one they named → check');
assert(reason({ zipState: null }) === 'unknown_area', 'spoken ZIP in no known state → check');
assert(reason({ typed: true, confidence: 0.1 }) === null, 'typed: a low score is irrelevant (nothing misheard)');
assert(reason({ typed: true, zipState: null }) === null, 'typed ZIP in no known state → dial (the queue lookup decides)');
assert(reason({ typed: true, statedState: 'OH' }) === 'state_mismatch', 'typed ZIP in another state than named → still check');

const rbVoice = zipReadBackPrompt({ zip: '37403', spoken: true, reason: 'low_confidence', place: 'Tennessee', zipStateName: 'Tennessee', statedStateName: null });
assert(rbVoice.includes('3 7 4 0 3') && rbVoice.includes('Tennessee') && rbVoice.endsWith('?'), 'voice read-back spaces the digits and names the area', rbVoice);
const rbText = zipReadBackPrompt({ zip: '37403', spoken: false, reason: 'low_confidence', place: null, zipStateName: null, statedStateName: null });
assert(rbText.includes('37403') && !rbText.includes('3 7 4'), 'text read-back keeps the ZIP as typed', rbText);
const rbMismatch = zipReadBackPrompt({ zip: '43004', spoken: false, reason: 'state_mismatch', place: 'Ohio', zipStateName: 'Ohio', statedStateName: 'Tennessee' });
assert(rbMismatch.includes('Ohio') && rbMismatch.includes('Tennessee') && rbMismatch.endsWith('?'), 'mismatch read-back names both states', rbMismatch);
assert(rbVoice !== zipConfirmPrompt('37403', 'Tennessee'), 'the read-back is not the first question verbatim');
assert(zipNoQueuePrompt('00901').includes('00901') && zipNoQueuePrompt('00901').endsWith('?'), 'no licensed team → names the ZIP and asks for another');
for (const line of [rbVoice, rbMismatch, zipNoQueuePrompt('00901'), ZIP_NO_QUEUE_GIVE_UP]) {
  assert(!/\b(rate|approv|qualif|guarantee)/i.test(line), `no rate / approval wording: "${line.slice(0, 40)}…"`);
}

// ── the context manager applies it (flag on) and leaves the demo build alone (flag off) ──
const savedS6 = process.env.STAGE_6_ENABLED;
const savedS0 = process.env.SECTION_0_ENABLED;
process.env.SECTION_0_ENABLED = 'false';
process.env.STAGE_6_ENABLED = 'true';
const cm = new SessionContextManager({} as any, {} as any);
cm.getProfile().zip_code = '37402';
cm.noteStatedZip('sorry, actually the zip code is 37403');
assert(cm.getProfile().zip_code === '37403', 'flag on: a stated ZIP replaces the earlier one');
cm.setCurrentPendingField('prefill_name_address');
cm.noteStatedZip('yes but the zip is 78245');
assert(cm.getProfile().zip_code === '37403', 'flag on: a ZIP said during the soft-pull address check is not the search ZIP');
cm.setCurrentPendingField(null);

cm.setActiveStage('2');
cm.getProfile().zip_code = '37402';
const fields = (cm as any).buildStage2ExtractionFields().allFields as Array<{ name: string }>;
assert(fields.some(f => f.name === 'zip_code'), 'flag on: Stage 2 extraction also reads a corrected location when a ZIP is already known');
(cm as any).applyStage2ExtractionResults({ zip_code: { value: '37403' } }, false, 'actually it is 37403');
assert(cm.getProfile().zip_code === '37403', 'flag on: an extracted different ZIP replaces the earlier one');
(cm as any).applyStage2ExtractionResults({ zip_code: { value: 'Chattanooga, TN' } }, false, 'Chattanooga is lovely');
assert(cm.getProfile().zip_code === '37403', 'flag on: a city named in passing does not erase a ZIP');

process.env.STAGE_6_ENABLED = 'false';
const off = new SessionContextManager({} as any, {} as any);
off.getProfile().zip_code = '37402';
off.noteStatedZip('actually the zip code is 37403');
off.setActiveStage('2');
const offFields = (off as any).buildStage2ExtractionFields().allFields as Array<{ name: string }>;
(off as any).applyStage2ExtractionResults({ zip_code: { value: '37403' } }, false, 'actually it is 37403');
assert(off.getProfile().zip_code === '37402' && !offFields.some(f => f.name === 'zip_code'), 'flag off: nothing changes (demo build)');

if (savedS6 === undefined) delete process.env.STAGE_6_ENABLED; else process.env.STAGE_6_ENABLED = savedS6;
if (savedS0 === undefined) delete process.env.SECTION_0_ENABLED; else process.env.SECTION_0_ENABLED = savedS0;

console.log(`\n✅ All ${total} Stage 6 transfer-ZIP checks passed`);
