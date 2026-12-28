import { ailanaConfig } from '../config/ailana-config.js';
import { isPostCallField, POST_CALL_TASK } from '../stage6/post-call.js';
import { rephraseTaskOnReask } from '../context/reask.js';
export interface BorrowerProfile {
  current_pending_field?: string | null;

  // ── Stage 1 ──────────────────────────────────────────────────────────────
  borrower_name?: string | null;
  borrower_name_confirmed?: boolean;

  transaction_type?: 'TT-PUR' | 'TT-REF' | 'TT-HEL' | 'TT-HEQ' | 'TT-CON' | 'TT-HECM' | null;
  mortgage_goal?: string | null;
  mortgage_goal_confirmed?: boolean;

  // ── Section 0 — Routing State (Layer 0) ──────────────────────────────────
  Q9_confirmed?: boolean;               // true = routing complete, Stage 1 can fire
  Q9_MULTI_delivered?: boolean;         // prevents Q9-MULTI from re-firing
  q9_multi_delivered_text?: string | null;     // verbatim text rendered for delivered Q9-MULTI template
  secondary_intent?: string | null;     // unchosen goal in mixed-intent case → passed to MLO
  trid_gate_fired?: boolean;            // true = Q9-TRID-GATE already delivered
  trid_gate_required?: boolean;         // true = SSN or property address detected in opening msg
  equity_disambig_delivered?: boolean;  // true = HELOC vs HEQ disambiguation question delivered
  fallback_routing_delivered?: boolean; // true = fallback routing question already delivered
  holdout_routed?: boolean;             // true = TT-CON/TT-HECM MLO handoff completed
  holdout_formulation_delivered?: boolean; // true = TT-CON/TT-HECM holdout formulation delivered
  holdout_contact_captured?: boolean;      // true = contact info captured after holdout

  // ── Section 0 — Front-Loading Extraction Fields ───────────────────────────
  signals_found?: string[];             // e.g. ['TT-PUR', 'veteran', 'co_borrower']
  pre_stated_income?: number | null;    // annual income, from opening message
  pre_stated_savings?: number | null;   // savings/down payment, from opening message
  pre_stated_location?: string | null;  // city/state (NOT property address)
  pre_stated_property_type?: string | null; // condo/townhome/single-family etc.
  Q42_partial?: boolean;                // true if property type or location pre-stated
  context_current_rate?: number | null; // refi context only — MLO reference, NEVER echoed to borrower
  veteran_flagged?: boolean;            // true if military / veteran signal extracted
  Q13_answered?: boolean;               // true if co-borrower pre-stated (skip Q13)
  Q35_answered?: boolean;               // true if income pre-stated (skip Q35)
  Q38_answered?: boolean;               // true if savings pre-stated (skip Q38)
  Q43_answered?: boolean;               // true if veteran pre-stated (skip Q43)

  occupancy?: 'primary' | 'secondary' | 'investment' | null;
  occupancy_confirmed?: boolean;

  existing_relationship?: 'yes' | 'no' | null;
  existing_relationship_confirmed?: boolean;

  timeline?: string | null;
  timeline_confirmed?: boolean;

  co_borrower?: 'yes' | 'no' | null;
  co_borrower_confirmed?: boolean;

  // ── Stage 2 ──────────────────────────────────────────────────────────────
  gross_annual_income?: number | null;
  gross_annual_income_confirmed?: boolean;

  monthly_debt?: number | null;
  monthly_debt_confirmed?: boolean;

  credit_range?: string | null;
  credit_range_confirmed?: boolean;
  credit_score?: number | null;
  stated_credit_score?: number | null;
  verified_credit_score?: number | null;

  down_payment?: number | null;
  down_payment_confirmed?: boolean;

  rent_own?: 'rent' | 'own' | 'own_selling' | 'other' | null;
  rent_own_confirmed?: boolean;
  rent_own_sell_intent_confirmed?: boolean;

  realtor_status?: 'yes' | 'no' | 'other' | null;
  realtor_status_confirmed?: boolean;

  refinance_type?: 'cash_out' | 'rate_term' | 'other' | null;
  refinance_type_confirmed?: boolean;

  property_value?: number | null;
  property_value_confirmed?: boolean;

  first_mortgage_balance?: number | null;
  first_mortgage_balance_confirmed?: boolean;

  current_mortgage_rate?: number | null;
  current_mortgage_payment?: number | null;
  current_mortgage_type?: 'conventional' | 'fha' | 'va' | 'usda' | 'unknown' | null;
  preferred_program?: 'conventional' | 'fha' | 'va' | 'usda' | null;
  remaining_term_years?: number | null;
  closing_costs_preference?: 'out_of_pocket' | 'rolled_in' | null;

  cash_out_amount?: number | null;
  cash_out_amount_confirmed?: boolean;
  cash_out_use?: string | null;
  refinance_subtrack?: 'va' | 'fha' | 'usda' | 'conventional' | null;
  va_subsequent_use?: boolean | null;
  prior_refinance?: 'yes' | 'no' | 'unknown' | null;
  prior_refinance_confirmed?: boolean;
  stay_duration_years?: number | string | null;
  stay_duration_years_confirmed?: boolean;

  heloc_line_amount?: number | null;
  heloc_line_amount_confirmed?: boolean;
  heloc_draw_use?: string | null;
  heloc_prior?: 'yes' | 'no' | 'unknown' | null;
  heloc_prior_confirmed?: boolean;
  heloc_timeline?: string | null;
  heloc_timeline_confirmed?: boolean;
  heloc_risk_acknowledged?: boolean;
  heloc_rate_comfort?: 'variable' | 'fixed' | 'either' | null;
  heloc_rate_comfort_confirmed?: boolean;
  heloc_draw_period_understood?: boolean;
  heloc_repayment_period_understood?: boolean;

  target_price?: number | null;
  target_price_confirmed?: boolean;

  property_type?: 'single_family' | 'condo' | 'townhome' | 'multi_family' | 'other' | null;
  property_type_confirmed?: boolean;

  military_rural?: 'military' | 'rural' | 'both' | 'neither' | null;
  military_rural_confirmed?: boolean;

  job_tenure_type?: string | null;
  job_tenure_type_confirmed?: boolean;

  // When a Stage 2 field is extracted but NOT yet confirmed by the borrower,
  // these hold the raw extracted values so the LLM can issue the confirmation ask.
  pending_confirm_field?: string | null;
  pending_confirm_value?: string | null;

  // Active transition bridge phrase to output next response
  bridge_to_say?: 'stage1_to_stage2' | 'stage2_to_stage3' | 'stage3A_to_stage3B' | null;

  // ── Stage 3 / 3A ─────────────────────────────────────────────────────────
  eligible_products?: string[] | null;
  program_comparison_interest?: 'yes' | 'no' | null;
  program_comparison_interest_confirmed?: boolean;
  financial_priority?: 'low_payment' | 'faster_payoff' | 'balanced' | null;
  financial_priority_confirmed?: boolean;
  home_horizon?: 'long_term' | 'short_term' | null;
  home_horizon_confirmed?: boolean;
  legal_name?: string | null;
  legal_name_confirmed?: boolean;
  physical_address?: string | null;
  physical_address_confirmed?: boolean;
  soft_pull_consent?: 'pending' | 'accepted' | 'declined' | null;
  soft_pull_disclosure_delivered?: boolean;
  employer?: string | null;
  prefilled_fields_confirmed?: {
    name_address?: boolean;
    employer?: boolean;
    accounts?: boolean;
    credit_range?: boolean;
  };

  // ── Stage 3B ──────────────────────────────────────────────────────────────
  marital_status?: 'married' | 'separated' | 'unmarried' | null;
  marital_status_confirmed?: boolean;
  dependents?: number | null;
  dependents_confirmed?: boolean;
  employment_position?: string | null;
  employment_years?: number | null;
  self_employed?: boolean | null;
  employment_confirmed?: boolean;
  checking_savings_balance?: number | null;
  checking_savings_confirmed?: boolean;
  declarations_bankruptcy?: boolean | null;
  declarations_foreclosure?: boolean | null;
  declarations_confirmed?: boolean;
  ready_to_submit?: boolean;


  // ── Stage 2.5 (Affordability Panel) ──────────────────────────────────────
  affordability_panel_rendered?: boolean;
  affordability_mode?: 'stated' | 'verified' | null;
  affordability_purchase_price?: number | null;
  affordability_down_payment?: number | null;
  affordability_income_band?: 'within' | 'above' | null;
  affordability_dti_band?: 'within' | 'above' | null;
  affordability_submitted?: boolean;
  affordability_aus_status?: 'pending' | 'approve_eligible' | 'refer' | null;
  affordability_prequel_letter_sent?: boolean;
  session_login_complete?: boolean;
  contact_on_file?: boolean;
  contact_name?: string | null;
  contact_name_confirmed?: boolean;
  contact_email?: string | null;
  contact_mobile?: string | null;
  otp_verified?: boolean;
  zip_code?: string | null;

  // ── Stage 2.5 Compliance Disclosures & Flags ──────────────────────────────
  eligibility_review_explained?: boolean;
  credit_impact_stated?: boolean;
  pmi_explained?: boolean;
  transition_pitch_delivered?: boolean;
  dti_above_hard_ceiling?: boolean;

  // ── Stage 4 ──────────────────────────────────────────────────────────────
  aus_status?: 'waiting' | 'approve' | 'approve_eligible' | 'approve_with_conditions' | 'refer' | 'suspend' | 'timeout' | null;
  aus_confirmed?: boolean;
  checklist_discussed?: boolean;

  // ── Stage 5 (Escalation) ─────────────────────────────────────────────────
  escalation_preference?: 'live_transfer' | 'scheduled_call' | 'declined' | null;
  scheduled_call_time?: string | null;

  // ── Anti-redundancy (injected by session-context-manager) ───────────────
  _recentAssistantQuestions?: string[];
  _fieldAttempts?: Record<string, number>;
}

const FIELD_LABELS: Record<string, string> = {
  borrower_name: 'name',
  mortgage_goal: 'mortgage goal',
  occupancy: 'occupancy type',
  existing_relationship: 'existing relationship status',
  timeline: 'timeline',
  co_borrower: 'co-borrower status',
  gross_annual_income: 'gross annual household income',
  monthly_debt: 'total monthly debt payments',
  credit_range: 'credit score',
  legal_name: 'full legal name',
  refinance_type: 'refinance type',
  physical_address: 'physical address',
  down_payment: 'down payment amount',
  rent_own: 'housing status',
  realtor_status: 'real estate agent connection status',
  target_price: 'target purchase price',
  property_type: 'property type',
  military_rural: 'military service history (VA loan eligibility check)',
  job_tenure_type: 'employment tenure and income type',
  marital_status: 'marital status',
  dependents: 'number of dependents',
  employment_details: 'employment details',
  checking_savings: 'checking and savings balance',
  declarations: 'declarations',
  submit_confirmation: 'submission confirmation',
  program_comparison_interest: 'program comparison interest',
  financial_priority: 'financial priority',
  home_horizon: 'home horizon status',
  aus_status: 'automated underwriting status',
  checklist_discussed: 'documentation checklist confirmation',
  affordability_purchase_price: 'target purchase price (affordability panel)',
  affordability_down_payment: 'down payment (affordability panel)',
  affordability_aus_status: 'AUS eligibility review result',
  prior_refinance: 'prior refinance history on this property',
  stay_duration_years: 'planned duration to stay in the home',
  contact_name: 'full name for account setup',
  contact_full_name: 'full name for account setup',
  contact_email: 'email address for secure login',
  contact_mobile: 'mobile phone number for OTP verification',
  otp_verification: 'one-time verification code',
  contact_confirm_display: 'contact information confirmation display',
  escalation_preference: 'preference for live transfer or scheduled callback',
  scheduled_call_time: 'preferred date and time for the callback',
};

/** Section 0 additions to Layer 3 (only passed when SECTION_0_ENABLED is on). */
export interface Section0TurnExtras {
  /** KNOWN FACTS block built from the Fact Ledger. */
  knownFacts: string;
  /** CURRENT TASK chosen by the Section 0 router (stage "0" only). */
  section0Task?: string;
  /** Stages ≥ 1: a task line built by code from what is already known (replaces the generic one). */
  taskOverride?: string;
}

export function buildLayer3TurnContext(
  profile: BorrowerProfile,
  pendingField: string | null,
  stage: string = '1',
  isLowConfidence: boolean = false,
  section0?: Section0TurnExtras,
): string {
  // ── Section 0 — Routing State Block (Active only while Q9_confirmed is false and section0 is enabled) ──
  // SR-1 (clarifying question) is available during Section 0 routing
  // when transaction type cannot be determined after the fallback
  // routing question. Output ROUTE: UNCLEAR to trigger SR-1.
  let section0Block = '';
  if (ailanaConfig.section0Enabled && !profile.Q9_confirmed && (stage === '1' || stage === '0' || !profile.transaction_type)) {
    const signalsStr = profile.signals_found && profile.signals_found.length > 0
      ? `[${profile.signals_found.join(', ')}]`
      : '(empty)';
    section0Block = [
      '=== SECTION 0 — ROUTING STATE ===',
      `Q9 Confirmed:               ${!!profile.Q9_confirmed}`,
      `Signals Found:              ${signalsStr}`,
      `Q9-MULTI Delivered:         ${!!profile.Q9_MULTI_delivered}`,
      `Equity Disambig Delivered:  ${!!profile.equity_disambig_delivered}`,
      `Fallback Delivered:         ${!!profile.fallback_routing_delivered}`,
      `Secondary Intent:           ${profile.secondary_intent || '(none)'}`,
      'SR-1 Availability:          SR-1 (clarifying question) is available during Section 0 routing when transaction type cannot be determined after the fallback routing question.',
      '=== END SECTION 0 ===',
    ].join('\n');
  }

  // ── Stage 1 profile block ─────────────────────────────────────────────────
  const stage1Block = [
    '=== BORROWER PROFILE (Stage 1 — Discovery) ===',
    `Name:                  ${profile.borrower_name ?? 'not yet collected'} (Confirmed: ${!!profile.borrower_name_confirmed})`,
    `Goal:                  ${profile.mortgage_goal ?? 'not yet collected'} (Confirmed: ${!!profile.mortgage_goal_confirmed})`,
    `Occupancy:             ${profile.occupancy ?? 'not yet collected'} (Confirmed: ${!!profile.occupancy_confirmed})`,
    `Existing Relationship: ${profile.existing_relationship ?? 'not yet collected'} (Confirmed: ${!!profile.existing_relationship_confirmed})`,
    `Timeline:              ${profile.timeline ?? 'not yet collected'} (Confirmed: ${!!profile.timeline_confirmed})`,
    `Co-Borrower:           ${profile.co_borrower ?? 'not yet collected'} (Confirmed: ${!!profile.co_borrower_confirmed})`,
    '=== END STAGE 1 ===',
  ].join('\n');

  const fmt = (val?: number | null) =>
    val != null ? `$${val.toLocaleString()}` : 'not yet collected';

  const isRefinanceGoal = profile.mortgage_goal === 'refinance' || profile.transaction_type === 'TT-REF';

  const stage2Block = isRefinanceGoal ? [
    '=== BORROWER PROFILE (Stage 2 — Pre-Qualification Discovery) ===',
    `Gross annual income:   ${fmt(profile.gross_annual_income)} (Confirmed: ${!!profile.gross_annual_income_confirmed})`,
    `Monthly debt:          ${fmt(profile.monthly_debt)} (Confirmed: ${!!profile.monthly_debt_confirmed})`,
    `Credit score:          ${profile.credit_range ?? 'not yet collected'} (Confirmed: ${!!profile.credit_range_confirmed})`,
    `Current loan type:     ${profile.current_mortgage_type ?? 'not yet collected'}`,
    `Refinance type:        ${profile.refinance_type ?? 'not yet collected'} (Confirmed: ${!!profile.refinance_type_confirmed})`,
    `Est property value:    ${fmt(profile.property_value ?? profile.target_price)} (Confirmed: ${!!profile.property_value_confirmed || !!profile.target_price_confirmed})`,
    `First mortgage balance:${fmt(profile.first_mortgage_balance)} (Confirmed: ${!!profile.first_mortgage_balance_confirmed})`,
    `Current interest rate: ${profile.current_mortgage_rate ? profile.current_mortgage_rate + '%' : 'not yet collected'}`,
    `Current monthly payment:${fmt(profile.current_mortgage_payment)}`,
    `Remaining term years:  ${profile.remaining_term_years ?? 'not yet collected'}`,
    `Closing costs pref:    ${profile.closing_costs_preference ?? 'not yet collected'}`,
    profile.refinance_type === 'cash_out' ? `Cash out amount:       ${fmt(profile.cash_out_amount)} (Confirmed: ${!!profile.cash_out_amount_confirmed})` : '',
    `Prior refinance:       ${profile.prior_refinance ?? 'not yet collected'} (Confirmed: ${!!profile.prior_refinance_confirmed})`,
    `Stay duration:         ${profile.stay_duration_years ?? 'not yet collected'} (Confirmed: ${!!profile.stay_duration_years_confirmed})`,
    `Job tenure/type:       ${profile.job_tenure_type ?? 'not yet collected'} (Confirmed: ${!!profile.job_tenure_type_confirmed})`,
    '=== END STAGE 2 ===',
  ].filter(Boolean).join('\n') : [
    '=== BORROWER PROFILE (Stage 2 — Pre-Qualification Discovery) ===',
    `Gross annual income:   ${fmt(profile.gross_annual_income)} (Confirmed: ${!!profile.gross_annual_income_confirmed})`,
    `Monthly debt:          ${fmt(profile.monthly_debt)} (Confirmed: ${!!profile.monthly_debt_confirmed})`,
    `Credit score:          ${profile.credit_range ?? 'not yet collected'} (Confirmed: ${!!profile.credit_range_confirmed})`,
    `Down payment:          ${fmt(profile.down_payment)} (Confirmed: ${!!profile.down_payment_confirmed})`,
    `Rent/Own status:       ${profile.rent_own ?? 'not yet collected'} (Confirmed: ${!!profile.rent_own_confirmed})`,
    `Realtor status:        ${profile.realtor_status ?? 'not yet collected'} (Confirmed: ${!!profile.realtor_status_confirmed})`,
    `Target price:          ${fmt(profile.target_price)} (Confirmed: ${!!profile.target_price_confirmed})`,
    `Property type:         ${profile.property_type ?? 'not yet collected'} (Confirmed: ${!!profile.property_type_confirmed})`,
    `Military/Rural status: ${profile.military_rural ?? 'not yet collected'} (Confirmed: ${!!profile.military_rural_confirmed})`,
    `Job tenure/type:       ${profile.job_tenure_type ?? 'not yet collected'} (Confirmed: ${!!profile.job_tenure_type_confirmed})`,
    '=== END STAGE 2 ===',
  ].join('\n');

  // ── Stage 3 eligibility & consent block ──────────────────────────────────
  const productsList = profile.eligible_products && profile.eligible_products.length > 0
    ? profile.eligible_products.join(', ')
    : 'None / Not determined';

  // Get credit score category text based on the numeric score confirmed in Stage 2
  let creditScoreNum = 700;
  if (profile.credit_range) {
    const m = profile.credit_range.match(/\d+/);
    if (m) creditScoreNum = parseInt(m[0], 10);
  }
  let creditRangeCategory = 'Good';
  let creditRangeLimits = '670 to 739';
  if (creditScoreNum >= 740) {
    creditRangeCategory = 'Excellent';
    creditRangeLimits = '740 to 850';
  } else if (creditScoreNum >= 670) {
    creditRangeCategory = 'Good';
    creditRangeLimits = '670 to 739';
  } else if (creditScoreNum >= 580) {
    creditRangeCategory = 'Fair';
    creditRangeLimits = '580 to 669';
  } else {
    creditRangeCategory = 'Poor';
    creditRangeLimits = '300 to 579';
  }

  const stage3Block = [
    '=== BORROWER PROFILE (Stage 3 — Eligibility & Consent) ===',
    `Eligible products:           ${productsList}`,
    `Comparison Walkthrough:     ${profile.program_comparison_interest ?? 'not yet collected'}`,
    `Financial priority:          ${profile.financial_priority ?? 'not yet collected'}`,
    `Home horizon:                ${profile.home_horizon ?? 'not yet collected'}`,
    `Contact Name:                ${(profile as any).contact_name ?? 'not yet collected'}`,
    `Contact Email:               ${profile.contact_email ?? 'not yet collected'}`,
    `Contact Mobile:              ${profile.contact_mobile ?? 'not yet collected'}`,
    `OTP Verified:                ${!!profile.otp_verified}`,
    `Legal Name:                  ${profile.legal_name ?? 'not yet collected'} (Confirmed: ${!!profile.legal_name_confirmed})`,
    `Physical Address:            ${profile.physical_address ?? 'not yet collected'} (Confirmed: ${!!profile.physical_address_confirmed})`,
    `Soft pull consent:           ${profile.soft_pull_consent ?? 'not yet asked'}`,
    profile.soft_pull_consent === 'accepted' ? [
      `PRE-FILLED DATA RETRIEVED VIA SOFT PULL (CRS API):`,
      `  - Full Name & Address to confirm: ${profile.contact_name || profile.legal_name || profile.borrower_name || 'Valued Borrower'}, ${profile.physical_address || (profile.zip_code ? ('address on file in zip code ' + profile.zip_code) : 'address on file')}`,
      `  - Employer to confirm: ${profile.employer || 'information on file'}`,
      `  - Accounts Summary to confirm: ${(profile as any).crs_open_accounts !== undefined ? `${(profile as any).crs_open_accounts} open ${(profile as any).crs_open_accounts === 1 ? 'account' : 'accounts'}, ${(profile as any).crs_late_payments === 0 ? 'no late payments' : (profile as any).crs_late_payments + ' late ' + ((profile as any).crs_late_payments === 1 ? 'payment' : 'payments')} in the last 24 months` : '2 open active credit cards, 1 auto loan, no negative accounts'}`,
      `  - Credit Range Category to confirm: ${profile.credit_range ? (creditRangeCategory + ' range (' + profile.credit_range + ')') : (creditRangeCategory + ' range (' + creditRangeLimits + ')')}`,
    ].join('\n') : '',
    `Prefilled fields confirmed:`,
    `  - Name & Address: ${!!profile.prefilled_fields_confirmed?.name_address}`,
    `  - Employer:       ${!!profile.prefilled_fields_confirmed?.employer}`,
    `  - Accounts:       ${!!profile.prefilled_fields_confirmed?.accounts}`,
    `  - Credit range:   ${!!profile.prefilled_fields_confirmed?.credit_range}`,
    '=== END STAGE 3 ===',
  ].filter(Boolean).join('\n');

  // ── Stage 3B application completion block ─────────────────────────────────
  const stage3BBlock = [
    '=== BORROWER PROFILE (Stage 3B — Application Completion) ===',
    `Marital status:      ${profile.marital_status ?? 'not yet collected'}`,
    `Spouse co-borrower:  ${profile.co_borrower ?? 'not yet collected'}`,
    `Dependents count:    ${profile.dependents !== undefined && profile.dependents !== null ? profile.dependents : 'not yet collected'}`,
    `Employment Title:    ${profile.employment_position ?? 'not yet collected'}`,
    `Employment Years:    ${profile.employment_years !== undefined && profile.employment_years !== null ? profile.employment_years : 'not yet collected'}`,
    `Self Employed:       ${profile.self_employed !== undefined && profile.self_employed !== null ? (profile.self_employed ? 'Yes' : 'No') : 'not yet collected'}`,
    `Checking/Savings:    ${profile.checking_savings_balance !== undefined && profile.checking_savings_balance !== null ? `$${profile.checking_savings_balance.toLocaleString()}` : 'not yet collected'}`,
    `Bankruptcy:          ${profile.declarations_bankruptcy !== undefined && profile.declarations_bankruptcy !== null ? (profile.declarations_bankruptcy ? 'Yes' : 'No') : 'not yet collected'}`,
    `Foreclosure:         ${profile.declarations_foreclosure !== undefined && profile.declarations_foreclosure !== null ? (profile.declarations_foreclosure ? 'Yes' : 'No') : 'not yet collected'}`,
    `Ready to Submit:     ${profile.ready_to_submit ? 'Yes' : 'No'}`,
    '=== END STAGE 3B ===',
  ].join('\n');

  // ── Stage 4 automated underwriting block ──────────────────────────────────
  const stage4Block = [
    '=== BORROWER PROFILE (Stage 4 — Underwriting & Checklist) ===',
    `AUS Status:          ${profile.aus_status ?? 'not yet submitted'}`,
    `Checklist Discussed: ${profile.checklist_discussed ? 'Yes' : 'No'}`,
    '=== END STAGE 4 ===',
  ].join('\n');

  // ── Stage 5 escalation block ──────────────────────────────────────────────
  const stage5Block = [
    '=== BORROWER PROFILE (Stage 5 — Escalation & Handoff) ===',
    `Escalation Pref:     ${profile.escalation_preference ?? 'not yet collected'}`,
    `Scheduled Time:      ${profile.scheduled_call_time ?? 'not yet collected'}`,
    '=== END STAGE 5 ===',
  ].join('\n');

  // ── Current task line ─────────────────────────────────────────────────────
  const isRef = profile.mortgage_goal === 'refinance';
  let taskLine = '';

  // Only generate the generic CURRENT TASK line when there is no specific override block.
  // If stage2_closing_offer, OTP, or consent instructions take over, skip the generic task.
  const hasSpecificOverride =
    pendingField === 'stage2_closing_offer' ||
    pendingField === 'contact_full_name' ||
    pendingField === 'contact_email' ||
    pendingField === 'contact_mobile' ||
    pendingField === 'contact_confirm_display' ||
    pendingField === 'contact_confirm_correction' ||
    pendingField === 'otp_verification' ||
    profile.soft_pull_consent === 'pending';

  if (!hasSpecificOverride) {
    if (ailanaConfig.section0Enabled && !profile.Q9_confirmed && (stage === '1' || stage === '0' || !profile.transaction_type)) {
      taskLine = `CURRENT TASK:\nSection 0 Transaction Type Routing: Determine the borrower's intent (purchase, refinance, HELOC, or home equity loan). Deliver the appropriate Section 0 routing formulation and output the ROUTE signal. Do NOT ask Stage 1 discovery questions.`;
    } else if (profile.pending_confirm_field && profile.pending_confirm_value) {
      let label = FIELD_LABELS[profile.pending_confirm_field] ?? profile.pending_confirm_field;
      if (isRef && profile.pending_confirm_field === 'target_price') {
        label = 'estimated property value';
      }
      taskLine = `CURRENT TASK:\nConfirm the value of "${profile.pending_confirm_value}" for ${label}. Do NOT ask for the next field yet.`;
    } else if (pendingField === 'prefill_name_address') {
      const name = profile.contact_name || profile.legal_name || profile.borrower_name || 'Valued Borrower';
      const address = profile.physical_address || (profile.zip_code ? `address on file in zip code ${profile.zip_code}` : 'address on file');
      taskLine = `CURRENT TASK:\nPrefill walkthrough: Name and Address\n\nAsk: "Thank you. I've processed that soft pull. First, I have your name listed as ${name}, and your physical address as ${address}. Does that sound right, or is anything out of date?"\nDO NOT ASK FOR ANY OTHER FIELD.`;
    } else if (pendingField === 'prefill_employer') {
      const employer = profile.employer || 'Convergent AI';
      taskLine = `CURRENT TASK:\nPrefill walkthrough: Employer\n\nAsk: "Great. Next, I have your employer listed as ${employer}. Does that sound correct, or has anything changed?"\nDO NOT ASK FOR ANY OTHER FIELD.`;
    } else if (pendingField === 'prefill_accounts') {
      const openAccounts = (profile as any).crs_open_accounts ?? 3;
      const latePayments = (profile as any).crs_late_payments ?? 0;
      const accountWord = openAccounts === 1 ? 'account' : 'accounts';
      const paymentWord = latePayments === 1 ? 'payment' : 'payments';
      const lateText = latePayments === 0 ? 'no late payments' : `${latePayments} late ${paymentWord}`;
      taskLine = `CURRENT TASK:\nPrefill walkthrough: Accounts Summary\n\nAsk: "Perfect. For your accounts summary, I have ${openAccounts} open ${accountWord} and ${lateText} in the last 24 months. Does that match what you know, or is anything off?"\nDO NOT ASK FOR ANY OTHER FIELD.`;
    } else if (pendingField === 'prefill_credit_range') {
      let creditScoreNum = 700;
      if (profile.credit_range) {
        const m = profile.credit_range.match(/\d+/);
        if (m) creditScoreNum = parseInt(m[0], 10);
      }
      let creditCategory = 'Good';
      if (creditScoreNum >= 740) creditCategory = 'Excellent';
      else if (creditScoreNum >= 670) creditCategory = 'Good';
      else if (creditScoreNum >= 580) creditCategory = 'Fair';
      else creditCategory = 'Poor';
      taskLine = `CURRENT TASK:\nPrefill walkthrough: Credit Category Rating\n\nAsk: "Lastly, we retrieved your credit profile showing a category rating in the ${creditCategory} range. Does that match what you expect or is anything out of date?"\nNEVER quote exact numeric credit score. Only the range category. DO NOT ASK FOR ANY OTHER FIELD.`;
    } else if (pendingField === 'property_type') {
      if (section0 && !profile.property_type && profile.zip_code) {
        // Section 0 already knows the area — ask only for the property type.
        taskLine = `CURRENT TASK:\nCollect property_type (the area is already known: ${profile.zip_code})\n\nAsk: "What type of home are you looking for — such as a single-family home, condo, townhome, or multi-family?"\nDO NOT ask for the city or zip code again.`;
      } else if (profile.property_type && !profile.zip_code) {
        taskLine = `CURRENT TASK:\nCollect zip_code (borrower already specified ${profile.property_type})\n\nAsk: "What city or zip code are you looking in?"\nDO NOT repeat the property type choices.`;
      } else {
        const questionText = isRef
          ? 'What type of home is this — such as a single-family home, condo, townhome, or multi-family — and in what city or zip code?'
          : 'What type of home are you looking for — such as a single-family home, condo, townhome, or multi-family — and what city or zip code are you looking in?';
        taskLine = `CURRENT TASK:\nCollect property_type and zip_code\n\nAsk: "${questionText}"\nDO NOT ASK FOR ANY OTHER FIELD.`;
      }
    } else if (pendingField === 'military_rural') {
      const hasCoBorrower = profile.co_borrower === 'yes';
      const coBorrowerPhrase = hasCoBorrower ? (ailanaConfig.section0Enabled ? 'you or your co-borrower' : 'you or a co-borrower') : 'you';
      taskLine = `CURRENT TASK:\nCollect military_rural\n\nAsk EXACTLY this: "Now, do ${coBorrowerPhrase} have any military service history — such as being on active duty, a veteran, or in the Reserve or National Guard?"\nDO NOT ASK FOR ANY OTHER FIELD.`;
    } else if (pendingField === 'fd1_delivery') {
      taskLine = `CURRENT TASK:\nDeliver the Automated Underwriting System (AUS) findings. The system has applied a current representative rate from our rate sheet and generated a conditional eligibility result along with an estimated payment range. Tell the borrower their formal eligibility review is complete.`;
    } else if (pendingField === 'escalation_preference') {
      taskLine = `CURRENT TASK:\nIf the borrower asks general questions about the review findings, loan programs, documents, or the mortgage process, answer them thoroughly and helpfully, then gently offer live transfer or scheduling a callback. If they choose to schedule or connect, handle their preference accordingly.`;
    } else if (ailanaConfig.stage6Enabled && isPostCallField(pendingField)) {
      taskLine = POST_CALL_TASK;
    } else if (pendingField === 'scheduled_call_time') {
      taskLine = `CURRENT TASK:\nCollect the borrower's preferred date and time for the scheduled callback. Once they provide it, confirm it warmly.`;

    } else if (pendingField === 'occupancy') {
      const trans = profile.transaction_type === 'TT-REF'
        ? "Got it — let's look at your refinance options."
        : profile.transaction_type === 'TT-HEL' || profile.transaction_type === 'TT-HEQ'
          ? "Great — accessing your equity is a smart move."
          : "Wonderful — let's explore your home purchase together.";
      const hasCoBorrower = profile.co_borrower === 'yes' && profile.co_borrower_confirmed;
      const occupancyQ = hasCoBorrower
        ? `${trans} Who will be living in the home — and will it be a primary residence, a second home, or an investment property?`
        : `${trans} Are you looking for a primary residence, a second home, or an investment property?`;
      taskLine = `CURRENT TASK:\nCollect occupancy\n\nTransition warmly and ask: "${occupancyQ}"\nDO NOT ASK FOR ANY OTHER FIELD.`;
    } else if (pendingField === 'existing_relationship') {
      taskLine = `CURRENT TASK:\nCollect existing_relationship\n\nAsk: "Have you worked with your lending institution before for a mortgage, or is this your first time exploring this with us?"\nDO NOT ASK FOR ANY OTHER FIELD.`;
    } else if (pendingField === 'timeline') {
      const notBuying = ailanaConfig.section0Enabled && !!profile.transaction_type && profile.transaction_type !== 'TT-PUR';
      const timelineQ = notBuying
        ? 'What is your target timeline — are you hoping to get this done in the next few months, or are you earlier in the planning stage?'
        : 'What is your target timeline — are you hoping to buy in the next few months, or are you earlier in the planning stage?';
      taskLine = `CURRENT TASK:\nCollect timeline\n\nAsk: "${timelineQ}"\nDO NOT ASK FOR ANY OTHER FIELD.`;
    } else if (pendingField === 'co_borrower') {
      taskLine = `CURRENT TASK:\nCollect co_borrower\n\nAsk: "Will anyone else be applying with you on this loan, such as a spouse or co-borrower?"\nDO NOT ASK FOR ANY OTHER FIELD.`;
    } else if (pendingField === 'rent_own') {
      taskLine = `CURRENT TASK:\nCollect rent_own\n\nAsk: "Do you currently rent, or do you own your home?"\nDO NOT ask about selling. DO NOT ASK FOR ANY OTHER FIELD.`;
    } else if (pendingField === 'rent_own_sell_intent') {
      taskLine = `CURRENT TASK:\nCollect rent_own_sell_intent\n\nAsk: "Are you planning to sell your current home as part of this purchase, or will you be keeping it?"\nDO NOT ASK FOR ANY OTHER FIELD.`;
    } else if (pendingField) {
      taskLine = `CURRENT TASK:\nCollect ${pendingField}\n\nDO NOT ASK FOR ANY OTHER FIELD.`;
    } else if (stage === '5') {
      taskLine = 'CURRENT TASK:\nStage 5 complete. Answer any questions the borrower has about their scenario, loan programs, next steps, documents to prepare, or general mortgage topics warmly and conversationally.';
    } else {
      taskLine = 'CURRENT TASK:\nAll fields for this stage collected.';
    }
  }

  // ── Stage transition bridge instruction ───────────────────────────────────
  let bridgeBlock = '';
  const financesAlreadyKnown = !!(profile.gross_annual_income_confirmed || profile.monthly_debt_confirmed || profile.credit_range_confirmed);
  if (profile.bridge_to_say === 'stage1_to_stage2' && section0 && financesAlreadyKnown) {
    // Section 0: some finances are already known — don't announce we're going to ask for them.
    bridgeBlock = `\n\n*** MANDATORY TRANSITION — DO NOT SKIP ***\nYour response for this turn MUST follow this exact structure:\n1. One brief sentence acknowledging what the borrower just said.\n2. Then say this transition phrase VERBATIM:\n"That gives me a great starting point. I just need a few more details so I can map out the loan programs that may be most relevant to your situation."\n3. Then immediately ask for ${pendingField} — and nothing listed in KNOWN FACTS.`;
  } else if (profile.bridge_to_say === 'stage1_to_stage2') {
    bridgeBlock = `\n\n*** MANDATORY TRANSITION — DO NOT SKIP ***\nYour response for this turn MUST follow this exact structure:\n1. One brief sentence acknowledging what the borrower just said (e.g. "Got it." or "Understood, thank you.").\n2. Then say the following transition phrase VERBATIM, word-for-word:\n"That gives me a great starting point. Now I would like to spend a few minutes exploring your financial picture — income, current debts, credit profile, and a few other details — so I can map out the loan programs that may be most relevant to your situation."\n3. Then immediately ask for ${pendingField}.\nDo NOT skip this transition regardless of what the borrower just said. Do NOT replace the verbatim phrase with your own words.`;
  } else if (profile.bridge_to_say === 'stage2_to_stage3') {
    bridgeBlock = `\n\n*** MANDATORY TRANSITION — DO NOT SKIP ***\nYour response for this turn MUST follow this exact structure:\n1. One brief sentence acknowledging what the borrower just said.\n2. Then say the following transition phrase VERBATIM, word-for-word:\n"Based on what you have shared, I can walk you through the loan programs that may be most relevant to your situation and answer any questions you have about the process."\nDo NOT skip this transition regardless of what the borrower just said. Do NOT replace the verbatim phrase with your own words.`;
  } else if (profile.bridge_to_say === 'stage3A_to_stage3B') {
    bridgeBlock = `\n\n*** MANDATORY TRANSITION — DO NOT SKIP ***\nYour response for this turn MUST follow this exact structure:\n1. One brief sentence acknowledging what the borrower just confirmed (e.g. "Great, your soft pull details are confirmed!").\n2. Then say the following transition phrase VERBATIM, word-for-word:\n"To finalize the remaining application questions for our underwriting check, I just have a few quick questions."\n3. Then immediately ask for their marital status: "First, what is your current marital status?"\nDo NOT skip this transition regardless of what the borrower just said. Do NOT replace the verbatim phrase with your own words.`;
  }

  // ── Stage 2 Closing Offer Instruction ──────────────────────────────────────
  let stage2ClosingBlock = '';
  if (pendingField === 'stage2_closing_offer') {
    stage2ClosingBlock = `
================================================================================
CRITICAL OVERRIDE: STAGE 2 CLOSING OFFER (v8.7 TWO-PATH CHOICE)
================================================================================
STOP. Do NOT generate any loan program information, estimated payments, or rate discussions.
Do NOT say "based on your profile" or explain FHA/conventional/VA options.
Do NOT ask for contact information or anything else.
The two-path offer text has already been delivered to the borrower via the system.
Your ONLY job right now is to LISTEN for which path the borrower chooses:
  PATH A = soft credit review (they say "yes", "review", "eligibility review", etc.)
  PATH B = explore without review (they say "no review", "explore first", etc.)
If they ask what the review involves, explain briefly and ONLY that.
If you absolutely must speak, say ONLY:
"Which would you prefer — the soft credit review, or building the summary from what you shared?"
NEVER quote payment amounts. NEVER mention loan programs. NEVER say "FHA" or "conventional".
================================================================================`;
  }

  // ── Verbatim Consent Instruction ──────────────────────────────────────────
  let consentBlock = '';
  if (profile.soft_pull_consent === 'pending') {
    consentBlock = `\n\nCONSENT INSTRUCTION:\nYou MUST speak the following disclosure EXACTLY word-for-word, do NOT paraphrase or change anything:\n"Before we proceed — this is a soft pull, not a hard inquiry. It will not affect your credit score in any way. You are the one authorizing it — not us pulling it on our behalf. Your data is used only to pre-fill your mortgage application. Do you authorize the soft credit inquiry on that basis?"`;
  }

  // ── Low Confidence Instruction ────────────────────────────────────────────
  let lowConfidenceBlock = '';
  if (isLowConfidence) {
    lowConfidenceBlock = `\n\nLOW CONFIDENCE DETECTED:\nThe borrower's last speech was recorded with low audio recognition confidence and was likely garbled or misheard.\nSay EXACTLY: "I'm sorry, I didn't quite catch that. Could you please repeat?"\nDo NOT ask any other question, do NOT confirm fields, do NOT advance stages. Simply prompt for repeat and stop.`;
  }

  // ── OTP Gate Instruction Blocks (v8.7) ────────────────────────────────────
  let otpBlock = '';
  if (pendingField === 'contact_full_name') {
    otpBlock = `\n\n*** CRITICAL TURN INSTRUCTION: COLLECT FULL NAME ***
You MUST ask for the borrower's full name to set up their secure login.
Say EXACTLY: "Perfect. Before we run your review, I'll need a few details to set up your secure account. First — what's your full name?"
Do NOT ask for email or mobile yet. Do NOT mention the soft pull until after OTP is verified.`;
  } else if (pendingField === 'contact_email') {
    otpBlock = profile.contact_mobile
      ? `\n\n*** CRITICAL TURN INSTRUCTION: COLLECT EMAIL ***
The mobile number was already captured. Ask ONLY for the borrower's email address.
Say EXACTLY: "I have your mobile number. Could you also share the email address you'd like to use for your account?"
Do NOT ask for anything else. Do NOT mention the soft pull until after OTP is verified.`
      : `\n\n*** CRITICAL TURN INSTRUCTION: COLLECT EMAIL ***
You MUST ask ONLY for the borrower's email address on this turn.
Say EXACTLY: "Great. Now, what email address would you like to use for your account?"
NEVER ask for their mobile number in this turn — mobile is a SEPARATE turn that comes AFTER you receive the email.
NEVER combine email and mobile into one question. Ask ONLY for email right now.
Do NOT ask for anything else. Do NOT mention the soft pull until after OTP is verified.`;
  } else if (pendingField === 'contact_mobile') {
    otpBlock = profile.contact_email
      ? `\n\n*** CRITICAL TURN INSTRUCTION: COLLECT MOBILE ***
The email was captured. Now ask ONLY for their mobile number.
Say EXACTLY: "I have your email. Could you also share the mobile number you'd like to use?"
Do NOT ask for anything else.`
      : `\n\n*** CRITICAL TURN INSTRUCTION: COLLECT MOBILE ***
Ask ONLY for their mobile number.
Say EXACTLY: "Could you share the mobile number you'd like to use for your account?"
Do NOT ask for anything else.`;
  } else if (pendingField === 'contact_confirm_display') {
    const fullName = profile.contact_name || 'your name';
    const email = profile.contact_email || 'your email';
    const phone = profile.contact_mobile || 'your phone number';
    otpBlock = `\n\n*** CRITICAL TURN INSTRUCTION: CONTACT CONFIRMATION DISPLAY ***
The borrower's details are on screen.
Read back all values: "I have ${fullName}, ${email}, and ${phone}. Your details are on screen — do they all look correct? If not, please manually update your name, email, or phone number directly on the screen."
If they say yes, advance to OTP.
If they say no with a correction inline, acknowledge the correction.
If they say no without a correction, ask which one to update.
Do NOT mention OTP yet.`;
  } else if (pendingField === 'contact_confirm_correction') {
    otpBlock = `\n\n*** CRITICAL: CONTACT CORRECTION TURN ***
The borrower said something was incorrect on the confirmation. Ask EXACTLY:
"No problem — which one would you like to update: your name, email, or mobile number? You can also update them directly on screen."
If they also gave you the corrected value in the same sentence, acknowledge it.
If the borrower says they have ALREADY made corrections on screen (e.g. "I've already fixed it", "everything is good now", "I made my changes", "all done"), acknowledge warmly and move on. Do NOT re-ask which field to update. Do NOT loop.
Do NOT ask for anything else.`;
  } else if (pendingField === 'otp_verification') {
    otpBlock = `\n\n*** CRITICAL TURN INSTRUCTION: VERIFY CODE VIA MODAL ***
A one-time verification code has been sent to the borrower's email and mobile. You must instruct them to use the secure popup modal.
Say EXACTLY: "I've sent a one-time code to confirm your email and mobile number — please go ahead and enter it securely when it arrives, and you're all set."
Do NOT ask them to read the code out loud. Do NOT ask for anything else. Wait for the borrower to enter the code in the modal.`;
  } else if (pendingField === 'session_closing') {
    otpBlock = `\n\n*** SESSION CLOSING ***
The session is wrapping up. Ask the borrower if there is anything else you can help with.
If they say no or indicate they are done, deliver the closing:
"It was great speaking with you today! To prepare for your call, you may want to have your recent pay stubs, W-2s, and bank statements handy. You can close this window whenever you are ready — everything from our conversation has been saved. Take care!"
If they have a follow-up question, answer it helpfully, then offer the closing again.
Do NOT offer to schedule another callback or transfer. Do NOT go silent.`;
  }


  // ── Stage 2.5 affordability panel block ───────────────────────────────────
  const stage25Block = [
    '=== BORROWER PROFILE (Stage 2.5 — Affordability Panel) ===',
    `Panel Rendered:            ${!!profile.affordability_panel_rendered}`,
    `Affordability Mode:        ${profile.affordability_mode ?? 'stated'}`,
    `Submitted for Review:      ${!!profile.affordability_submitted}`,
    `AUS Review Result:         ${profile.affordability_aus_status ?? 'not yet submitted'}`,
    `Pre-Qual Letter Emailed:   ${!!profile.affordability_prequel_letter_sent}`,
    '',
    '--- Initial Targets ---',
    `Purchase Price (Stated):   ${profile.affordability_purchase_price || profile.target_price ? `$${(profile.affordability_purchase_price || profile.target_price || 0).toLocaleString()}` : 'not set'}`,
    `Down Payment (Stated):     ${profile.affordability_down_payment || profile.down_payment ? `$${(profile.affordability_down_payment || profile.down_payment || 0).toLocaleString()}` : 'not set'}`,
    '=== END STAGE 2.5 ===',
  ].filter(Boolean).join('\n');

  const blocks: string[] = [];
  if (section0Block) {
    blocks.push(section0Block);
  }
  blocks.push(stage1Block);
  if (stage === '2' || stage === '2.5' || stage === '3' || stage === '3A' || stage === '3B' || stage === '4' || stage === '5') {
    blocks.push(stage2Block);
  }
  if (stage === '2.5' || stage === '3' || stage === '3A' || stage === '3B' || stage === '4' || stage === '5') {
    blocks.push(stage25Block);
  }
  if (stage === '3' || stage === '3A' || stage === '3B' || stage === '4' || stage === '5') {
    blocks.push(stage3Block);
  }
  if (stage === '3B' || stage === '4' || stage === '5') {
    blocks.push(stage3BBlock);
  }
  if (stage === '4' || stage === '5') {
    blocks.push(stage4Block);
  }
  if (stage === '5') {
    blocks.push(stage5Block);
  }
  let circleBackInstruction = '';
  if (pendingField) {
    circleBackInstruction = `\n\nCIRCLE-BACK RULE:\nIf you answered a question, explanation request, or educational inquiry in this turn, you MUST conclude your response by naturally guiding the borrower back to the flow and re-asking the pending question (${pendingField}). Never end your turn without a clear next step or question for the borrower.`;
  }

  // ── Anti-Redundancy Rules ─────────────────────────────────────────────────
  let antiRedundancyBlock = '';

  // Stage 2.5 affordability-specific
  if (stage === '2.5') {
    antiRedundancyBlock = `\n\n*** ANTI-REDUNDANCY RULES (STAGE 2.5 AFFORDABILITY) ***\n- Do NOT repeat the initial affordability summary explanation on subsequent turns.\n- If the borrower is just adjusting targets/sliders without asking a question, keep your response extremely brief (1 short sentence) and conversational (e.g. "Got it, your summary is updated.").\n- Do NOT repeatedly recite full Q48 scripts like "That sounds like a comfortable spot" or "With those targets, your total debt ratio..." every single time they change a number.\n- Once the initial panel is explained, adopt a concise, listening posture.`;
  }

  // Global anti-redundancy: confirmed fields + recent questions
  const confirmedItems: string[] = [];
  if (profile.borrower_name_confirmed) confirmedItems.push('borrower name');
  if (profile.mortgage_goal_confirmed) confirmedItems.push('mortgage goal / transaction type');
  if (profile.occupancy_confirmed) confirmedItems.push('occupancy type');
  if (profile.gross_annual_income_confirmed) confirmedItems.push('gross annual income');
  if (profile.monthly_debt_confirmed) confirmedItems.push('monthly debt');
  if (profile.credit_range_confirmed || profile.prefilled_fields_confirmed?.credit_range) confirmedItems.push('credit score / credit range');
  if (profile.down_payment_confirmed) confirmedItems.push('down payment');
  if (profile.rent_own_confirmed) confirmedItems.push('rent/own status');
  if (profile.rent_own_sell_intent_confirmed) confirmedItems.push('whether selling current home');
  if (profile.realtor_status_confirmed) confirmedItems.push('realtor status');
  if (profile.co_borrower_confirmed) confirmedItems.push('co-borrower status');
  if (profile.timeline_confirmed) confirmedItems.push('timeline');
  if (profile.contact_email) confirmedItems.push('email address');
  if (profile.contact_mobile) confirmedItems.push('mobile number');
  if (profile.otp_verified) confirmedItems.push('OTP verification');
  if (profile.soft_pull_consent === 'accepted') confirmedItems.push('soft pull consent');
  if (profile.prefilled_fields_confirmed?.name_address) confirmedItems.push('name & address (prefill confirmed)');
  if (profile.prefilled_fields_confirmed?.employer) confirmedItems.push('employer (prefill confirmed)');
  if (profile.prefilled_fields_confirmed?.accounts) confirmedItems.push('accounts (prefill confirmed)');
  if (profile.prefilled_fields_confirmed?.credit_range) confirmedItems.push('credit rating/range (prefill confirmed)');

  if (confirmedItems.length > 0) {
    antiRedundancyBlock += `\n\n*** CRITICAL: DO NOT RE-ASK CONFIRMED INFORMATION ***
The following items have ALREADY been collected and confirmed by the borrower. Do NOT ask about them again under any circumstances:
${confirmedItems.map(item => `- ${item}`).join('\n')}
If conversation history was summarized and you are unsure whether you already asked something, check this list. If it appears here, you DID already ask and the borrower DID already answer. Move on to the NEXT uncollected item only.`;
  }

  // Recent assistant utterances guard
  const recentQs = profile._recentAssistantQuestions;
  if (recentQs && recentQs.length > 0) {
    const last3 = recentQs.slice(-3).map((q, i) => `  ${i + 1}. "${q.length > 120 ? q.slice(0, 120) + '...' : q}"`).join('\n');
    antiRedundancyBlock += `\n\n*** YOUR RECENT STATEMENTS (do not repeat) ***
These are your most recent responses. NEVER repeat the same question or statement verbatim or in paraphrase:
${last3}
If the borrower has already answered, acknowledge briefly and move to the next topic.`;
  }

  // Field already-asked guard — fires when the LLM would re-ask the same pending field
  const fieldAttempts = profile._fieldAttempts;
  if (fieldAttempts && pendingField && (fieldAttempts[pendingField] ?? 0) >= 1) {
    antiRedundancyBlock += `\n\n*** FIELD ALREADY ASKED — DO NOT REPEAT ***
You asked for "${pendingField}" in a previous turn. The borrower is likely responding to that question right now.
- If their current message answers it (even partially), extract the value and move on.
- If their message is still unclear, ask in COMPLETELY different words — never reuse the same phrasing.
- Do NOT open with the same question you just asked. Acknowledge what they said first, then follow up if needed.`;
  }

  // ── Section 0 (SECTION_0_ENABLED only) ────────────────────────────────────
  if (section0) {
    if (stage === '0') {
      // In Section 0 the router (code) chooses the task; the field-based task line doesn't apply.
      taskLine = section0.section0Task ?? '';
      circleBackInstruction = '';
    } else if (section0.taskOverride && !(ailanaConfig.stage6Enabled && isPostCallField(pendingField))) {
      // (Stage 6: after a completed loan officer call the post-call task stands — no quick checks,
      // follow-ups or handoff re-asks.)
      taskLine = section0.taskOverride;
    }
    if (section0.knownFacts) blocks.push(section0.knownFacts);
  }

  // Re-ask (code decides): this field was asked and the borrower's reply did not answer it, so the
  // scripted question is not said again word for word — the model asks in new words.
  if (pendingField && (fieldAttempts?.[pendingField] ?? 0) >= 1 && taskLine.startsWith(`CURRENT TASK:\nCollect `)) {
    taskLine = rephraseTaskOnReask(taskLine);
  }

  blocks.push(taskLine + bridgeBlock + stage2ClosingBlock + consentBlock + otpBlock + lowConfidenceBlock + circleBackInstruction + antiRedundancyBlock);

  const vaEligibilityReferenceBlock = `
=== VA ELIGIBILITY DETAIL — PROMPT REFERENCE ===
[This section is background knowledge for you. Draw from it conversationally only when the borrower asks a relevant follow-up after the default Q31 response.]
Active duty: 90 continuous days on active duty.
Veterans — wartime: 90 days active duty during a designated wartime period.
Veterans — peacetime: 181 days of continuous active duty.
Discharge character: Must be other than dishonorable. General, under honorable conditions, and other-than-honorable discharges may qualify through a VA character of discharge determination process.
Service-connected disability: Discharge due to service-connected disability qualifies regardless of time-in-service.
National Guard and Reserve: Six years of Selected Reserve or National Guard service, or federal active duty under Title 10 orders for 90+ days.
Surviving spouses: Unremarried surviving spouse of veteran who died in service or from a service-connected disability. Spouses of MIA/POW service members may also be eligible.
VA Funding Fee: Varies by down payment, first vs. subsequent use, and military category. Veterans with service-connected disability rating of 10%+ or active-duty Purple Heart recipients are exempt.
Entitlement: Full entitlement = no loan limit, no down payment required regardless of purchase price, subject to lender guidelines. Partial entitlement applies if prior VA loan is outstanding.
Certificate of Eligibility (COE): Confirmed electronically by licensed advisor during application or DD-214.
=== END VA ELIGIBILITY REFERENCE ===
`.trim();

  blocks.push(vaEligibilityReferenceBlock);

  return blocks.filter(Boolean).join('\n\n');
}
