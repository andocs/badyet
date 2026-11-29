import type { Parsed } from './parsers';

/** What the phone saw recently: enough to tell that two messages describe the same money movement. No text is kept. */
export interface Recent {
  origin: 'notification' | 'import';
  source: Parsed['source'];
  direction: Parsed['direction'];
  amount: number;
  at: number;
  /** The account it was placed on, when known. */
  accountId?: string | null;
  /** When the phone saw it. An email can be about something much earlier. */
  seenAt?: number;
}

/** The duplicate rule. Stored per user in dedupe_rules (rev-29); these are the defaults when no row exists. */
export interface DedupeRule {
  windowMin: number;
  /** True: the source (bank or wallet) must match too. False: amount and direction are enough, whichever app reported it. */
  matchSource: boolean;
}

export const DEFAULT_DEDUPE: DedupeRule = { windowMin: 30, matchSource: false };

/** An email can trail the phone alert by many minutes. */
export const REPEAT_WINDOW_MS = DEFAULT_DEDUPE.windowMin * 60_000;
/** Two of the same kind (two alerts, or two emails) are only the same movement when they come this close together. */
export const SAME_KIND_WINDOW_MS = 3 * 60_000;
const KEEP_MS = 60 * 60_000;
const MAX_RECENT = 300;

/**
 * True when this movement was already seen: the same direction and amount (and the same source, if the rule asks), and either
 * - the other kind of capture (a notification for an email, an email for a notification) within the rule's window, 30 minutes by
 *   default, whether that one was placed, held or dropped; or
 * - for a notification, one from a different source on the same account within 3 minutes (a shop's app and your bank's app both
 *   announcing one payment).
 * Two notifications from the same app never match, so two real purchases of the same amount are both kept.
 */
export function isRepeat(recent: Recent[], origin: Recent['origin'], p: Parsed, at: number, rule: DedupeRule = DEFAULT_DEDUPE, accountId: string | null = null): boolean {
  const windowMs = rule.windowMin * 60_000;
  return recent.some((r) => {
    if (r.direction !== p.direction || r.amount !== p.amount || (rule.matchSource && r.source !== p.source)) return false;
    const gap = Math.abs(r.at - at);
    if (r.origin !== origin) return gap <= windowMs;
    return origin === 'notification' && r.source !== p.source && accountId !== null && r.accountId === accountId && gap <= Math.min(windowMs, SAME_KIND_WINDOW_MS);
  });
}

/** Keeps what was seen for as long as the rule's window (an hour at least). */
export function remember(recent: Recent[], origin: Recent['origin'], p: Parsed, at: number, now = Date.now(), extra: { accountId?: string | null; windowMin?: number } = {}): Recent[] {
  const keep = Math.max(KEEP_MS, (extra.windowMin ?? DEFAULT_DEDUPE.windowMin) * 60_000);
  const fresh = recent.filter((r) => now - (r.seenAt ?? r.at) <= keep);
  fresh.push({ origin, source: p.source, direction: p.direction, amount: p.amount, at, accountId: extra.accountId ?? null, seenAt: now });
  return fresh.slice(-MAX_RECENT);
}

/** One of the two sample messages on the Rules page. */
export interface Arrival {
  origin: Recent['origin'];
  source: Parsed['source'];
  direction: Parsed['direction'];
  amount: number;
  accountId: string | null;
}

const minutes = (n: number) => (n >= 60 && n % 60 === 0 ? `${n / 60} hour${n === 60 ? '' : 's'}` : `${n} minute${n === 1 ? '' : 's'}`);

/**
 * Whether two messages that arrive close together count once, and why, for the Rules page. null = they are not the same movement at
 * all (different direction or amount), so there is nothing to say about repeats.
 */
export function repeatVerdict(first: Arrival, second: Arrival, rule: DedupeRule = DEFAULT_DEDUPE): { once: boolean; why: string } | null {
  if (first.direction !== second.direction || first.amount !== second.amount) return null;
  if (rule.matchSource && first.source !== second.source) return { once: false, why: 'Your duplicate rule only counts messages from the same source as one, and these are from two sources.' };
  const short = minutes(Math.min(rule.windowMin, SAME_KIND_WINDOW_MS / 60_000));
  if (first.origin !== second.origin) return { once: true, why: `One is an email and one a notification with the same amount. Counted once when they are within ${minutes(rule.windowMin)} (your duplicate rule).` };
  const sameAccount = first.accountId !== null && first.accountId === second.accountId;
  if (first.origin === 'import') {
    return sameAccount
      ? { once: true, why: 'Two emails for the same account and amount count once when they are within 3 minutes and the first is already saved.' }
      : { once: false, why: 'Two emails only count once when both are for the same known account.' };
  }
  if (first.source === second.source) return { once: false, why: 'Two notifications from the same source are both kept, so two real payments are not merged.' };
  return sameAccount
    ? { once: true, why: `Two apps notifying about the same amount on the same account count once when they are within ${short}.` }
    : { once: false, why: 'Two notifications only count once when both are for the same known account.' };
}
