import { decide, type Decision } from '@/lib/capture/decide';
import { canParse, matchText, parseNotification, type Parsed } from '@/lib/capture/parsers';
import { madeLegFor, type MadeLeg } from '@/lib/capture/claim';
import { placeCapture } from '@/lib/capture/place';
import { counterLeg } from '@/lib/capture/held';
import { buildRow, dedupeKey, type AccountLite, type TxnInsert } from '@/lib/capture/row';
import type { CapturePattern } from '@/lib/capture/patterns';
import { isRepeat, remember, type DedupeRule, type Recent } from '@/lib/capture/recent';
import { sourceForPackage, type CaptureRule, type SourceConfig, type SourceKey } from '@/lib/capture/sources';

/** One notification as the Android listener queued it. */
export interface CapturedNotification {
  package: string;
  title: string | null;
  text: string | null;
  bigText: string | null;
  postTime: number;
}

/** A capture that is understood and kept, but whose account is not known yet. Holds no raw notification text. */
export interface Held {
  parsed: Parsed;
  postTime: number;
  decision: Extract<Decision, { keep: true }>;
  hash: string;
  /** Where it came from: a phone notification (default) or an email. */
  origin?: 'notification' | 'import';
}

export interface RunContext {
  configs: SourceConfig[];
  rules: CaptureRule[];
  /** Your own notification patterns. */
  patterns?: CapturePattern[];
  /** When a notification and an email count as the same movement; the defaults apply when absent. */
  dedupe?: DedupeRule;
  accounts: AccountLite[];
}

const GMAIL_APP = 'com.google.android.gm';

export interface RunDeps {
  /** Your settings, accounts and rules, or null when they cannot be loaded and nothing is remembered. */
  loadContext: () => Promise<RunContext | null>;
  /** Everything the listener queued since the last call; this empties the queue. */
  drain: () => CapturedNotification[];
  readHeld: () => Held[];
  writeHeld: (held: Held[]) => void;
  /** Puts a row in the send queue. */
  enqueue: (row: TxnInsert) => Promise<void>;
  hash: (text: string) => Promise<string>;
  newId: () => string;
  /** The Transfer category, for rules that record a transfer or card payment. */
  transferCategoryId?: () => Promise<string | null>;
  /** True when the same money movement is already recorded (for example the same transfer seen in a notification and an email). */
  isDuplicate?: (row: TxnInsert) => Promise<boolean>;
  /** Entries the app itself made for the other side of a move, on this account and amount, that no message has claimed yet. */
  madeLegs?: (row: TxnInsert) => Promise<MadeLeg[]>;
  /** Marks such an entry as the one a message is about. */
  claimLeg?: (id: string, hash: string) => Promise<void>;
  /** What notifications and emails saw recently, so an alert is not added when its email came first. */
  readRecent?: () => Recent[];
  writeRecent?: (recent: Recent[]) => void;
  /** Halves this phone has made that later passes must not make again. */
  madeHere?: MadeLeg[];
  /** A bank or wallet alert was read. */
  onAlert?: () => void;
}

export interface RunSummary {
  /** Rows queued to send. */
  added: number;
  /** Understood and kept, but waiting for an account. */
  held: number;
  /** Dropped by your settings or rules, or a repeat. */
  skipped: number;
  /** Not a money movement, or from an app with no parser. */
  ignored: number;
}

const MAX_HELD = 200;

/**
 * Turns queued notifications into rows. Safe by design: if your settings cannot be read the queue is left alone, so nothing
 * is lost; a capture whose account is unknown is held (without its text) until you choose an account; a repeat is dropped.
 */
export async function runCapture(d: RunDeps): Promise<RunSummary> {
  const ctx = await d.loadContext();
  if (!ctx) return { added: 0, held: d.readHeld().length, skipped: 0, ignored: 0 };

  const sum: RunSummary = { added: 0, held: 0, skipped: 0, ignored: 0 };
  const seen = new Set<string>();
  let recent = d.readRecent?.() ?? [];
  const cfgOf = (s: SourceKey) => ctx.configs.find((c) => c.source === s);
  // Other sides made in this pass (or earlier in the same Gmail check), which the database may not have yet.
  const madeHere: MadeLeg[] = d.madeHere ?? [];
  const place = async (h: Held): Promise<boolean> => {
    const cfg = cfgOf(h.parsed.source);
    const { accountId, plan } = placeCapture(h.decision, h.parsed, cfg, ctx.accounts);
    if (!accountId) return false;
    let row = buildRow({ id: d.newId(), parsed: h.parsed, decision: h.decision, accountId, postTime: h.postTime, hash: h.hash, source: h.origin });
    if (plan) row = { ...row, kind: 'transfer', category_id: (await d.transferCategoryId?.()) ?? null };
    // Emails usually arrive after the phone alert for the same event. Only emails are checked, so two real purchases of the same amount in a row are both kept.
    if (h.origin === 'import' && d.isDuplicate && (await d.isDuplicate(row))) {
      sum.skipped += 1;
      return true;
    }
    // This account may already have the entry, made when the other side's message arrived first.
    const later = { accountId: row.account_id, amount: row.amount, at: Date.parse(row.occurred_at), counterparty: h.parsed.counterparty };
    const here = madeLegFor(later, madeHere, ctx.accounts);
    const made = here ?? madeLegFor(later, (await d.madeLegs?.(row).catch(() => [])) ?? [], ctx.accounts);
    if (made) {
      if (here) madeHere.splice(madeHere.indexOf(here), 1);
      else await d.claimLeg?.(made.id, h.hash).catch(() => {});
      sum.skipped += 1;
      return true;
    }
    await d.enqueue(row);
    // The other account gets its half too, sent right after (see counterLeg).
    if (plan) {
      const leg = counterLeg(row, row.account_id === plan.fromAccountId ? plan.toAccountId : plan.fromAccountId, d.newId());
      await d.enqueue(leg);
      madeHere.push({ id: leg.id, accountId: leg.account_id, amount: leg.amount, at: Date.parse(leg.occurred_at), peerAccountId: row.account_id });
    }
    sum.added += 1;
    return true;
  };

  // Earlier captures that were waiting for an account may be placeable now.
  const stillHeld: Held[] = [];
  for (const h of d.readHeld()) {
    seen.add(h.hash);
    if (!(await place(h))) stillHeld.push(h);
  }

  for (const n of d.drain()) {
    // An app a source lists, or one a rule names on its own (read by the rule's source, or by your patterns).
    const source = sourceForPackage(n.package, ctx.configs, ctx.rules);
    const cfg = source ? cfgOf(source) : undefined;
    // The Gmail app's own alert means the email is already there; a bank or wallet alert can arrive before its email.
    if (source && cfg && n.package !== GMAIL_APP) d.onAlert?.();
    if (!source || !cfg || !canParse(source, ctx.patterns)) {
      sum.ignored += 1;
      continue;
    }
    const parsed = parseNotification(source, n, ctx.patterns);
    if (!parsed) {
      sum.ignored += 1;
      continue;
    }
    const decision = decide({ source, amount: parsed.amount, direction: parsed.direction, text: matchText(n), channel: 'notification', from: n.package }, cfg, ctx.rules);
    if (!decision.keep) {
      sum.skipped += 1;
      continue;
    }
    const hash = await d.hash(dedupeKey(parsed, n.postTime));
    if (seen.has(hash)) {
      sum.skipped += 1;
      continue;
    }
    // An email, or another app's alert for the same account, already described this movement, so this alert adds nothing.
    const accountId = placeCapture(decision, parsed, cfg, ctx.accounts).accountId;
    if (isRepeat(recent, 'notification', parsed, n.postTime, ctx.dedupe, accountId)) {
      sum.skipped += 1;
      continue;
    }
    seen.add(hash);
    recent = remember(recent, 'notification', parsed, n.postTime, Date.now(), { accountId, windowMin: ctx.dedupe?.windowMin });
    const held: Held = { parsed, postTime: n.postTime, decision, hash };
    if (!(await place(held))) stillHeld.push(held);
  }

  d.writeRecent?.(recent);
  const kept = stillHeld.slice(-MAX_HELD);
  d.writeHeld(kept);
  sum.held = kept.length;
  return sum;
}
