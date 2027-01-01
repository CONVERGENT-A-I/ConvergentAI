// Transfer card for the officer's screen (LA-206). Built from an allow-list of profile fields;
// free-text parts go through the compliance filter. No rates, payments, credit, SSN or address.
import type { BorrowerProfile } from '../prompts/layer3-context.js';
import { lookupZipData } from '../utils/zip-lookup.js';
import { complianceFilter } from './compliance.js';

export interface TransferCard {
  transferId: string;
  firstName: string;
  product: string;
  cityState: string;
  recap: string;
  callbackLastFour: string | null;
  queueName: string | null;
  specialistTitle: string;
}

const PRODUCT: Record<string, string> = {
  'TT-PUR': 'Purchase',
  'TT-REF': 'Refinance',
  'TT-HEL': 'HELOC',
  'TT-HEQ': 'Home equity',
  'TT-CON': 'Construction',
  'TT-HECM': 'Reverse mortgage',
};

export const productLabel = (transactionType: string | null | undefined): string =>
  PRODUCT[transactionType || ''] ?? 'Mortgage';

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

export function firstNameOf(p: BorrowerProfile): string {
  const raw = String(p.borrower_name || p.legal_name || '').trim();
  const first = raw.split(/\s+/)[0] ?? '';
  return /^[A-Za-z][A-Za-z'-]{0,30}$/.test(first) ? first[0]!.toUpperCase() + first.slice(1) : 'Customer';
}

export function cityStateOf(p: BorrowerProfile, zip: string, stateCode: string | null): string {
  // City/state the prospect volunteered (never a property address); anything address-like is filtered out.
  const said = complianceFilter(String(p.pre_stated_location || ''), 60).replace(/[.!?]+$/, '');
  if (said && !/\d/.test(said)) return said;
  const z = zip ? lookupZipData(zip) : null;
  if (z?.city && (z.state || stateCode)) return `${z.city}, ${z.state || stateCode}`;
  return stateCode || 'Unknown';
}

export function buildRecap(p: BorrowerProfile): string {
  const parts: string[] = [];
  const t = p.transaction_type;
  if (t === 'TT-PUR' || !t) {
    let s = 'Looking to buy a home';
    if (positive(p.target_price)) s += ` around ${usd(p.target_price)}`;
    if (positive(p.down_payment)) {
      s += positive(p.target_price) && p.down_payment < p.target_price
        ? ` with about ${Math.round((p.down_payment / p.target_price) * 100)} percent down`
        : ` with about ${usd(p.down_payment)} down`;
    }
    parts.push(`${s}.`);
  } else if (t === 'TT-REF') parts.push('Looking to refinance their current mortgage.');
  else if (t === 'TT-HEL') parts.push('Interested in a home equity line.');
  else if (t === 'TT-HEQ') parts.push('Interested in a home equity loan.');
  else if (t === 'TT-CON') parts.push('Interested in a construction loan.');
  else parts.push('Interested in a mortgage.');

  const extra: string[] = [];
  if (p.property_type && p.property_type !== 'other') extra.push(`Property type: ${p.property_type.replace('_', '-')}.`);
  if (p.timeline) extra.push(`Timeline: ${p.timeline}.`);
  if (p.co_borrower === 'yes') extra.push('Applying with a co-borrower.');
  if (p.veteran_flagged) extra.push('Military or veteran.');
  if (p.mortgage_goal) extra.push(`Goal: ${p.mortgage_goal}.`);
  // The first sentence is built by code from numbers (the one allowed "percent"); the rest is filtered.
  return [parts[0], complianceFilter(extra.join(' '), 450)].filter(Boolean).join(' ').slice(0, 600);
}

export function buildTransferCard(args: {
  transferId: string;
  profile: BorrowerProfile;
  zip: string;
  stateCode: string | null;
  queueName: string | null;
  specialistTitle?: string;
}): TransferCard {
  const phone = String(args.profile.contact_mobile || '').replace(/\D/g, '');
  return {
    transferId: args.transferId,
    firstName: firstNameOf(args.profile),
    product: productLabel(args.profile.transaction_type),
    cityState: cityStateOf(args.profile, args.zip, args.stateCode),
    recap: buildRecap(args.profile),
    callbackLastFour: phone.length >= 4 ? phone.slice(-4) : null,
    queueName: args.queueName,
    specialistTitle: args.specialistTitle ?? 'loan officer',
  };
}
