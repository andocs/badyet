import { decide } from '@/lib/capture/decide';
import { senderAddress } from '@/lib/capture/sender';
import { canParseEmail, gmailQuery, parseEmail, readEmail, sourceForEmail, type GmailMessage } from '@/lib/capture/email';
import { isRepeat, remember, type Recent } from '@/lib/capture/recent';
import { dedupeKey } from '@/lib/capture/row';
import type { Held, RunContext } from './captureRun';

export interface GmailDeps {
  loadContext: () => Promise<RunContext | null>;
  /** A fresh access token, or null when Gmail is not connected. */
  token: () => Promise<string | null>;
  list: (token: string, query: string) => Promise<string[]>;
  get: (token: string, id: string) => Promise<GmailMessage>;
  /** Message ids already looked at. */
  readSeen: () => string[];
  writeSeen: (ids: string[]) => void;
  readHeld: () => Held[];
  writeHeld: (held: Held[]) => void;
  hash: (text: string) => Promise<string>;
  /** What notifications and emails saw recently, to tell an email from a phone alert for the same movement. */
  readRecent?: () => Recent[];
  writeRecent?: (recent: Recent[]) => void;
  /** Called once at the end with how many emails each sender (lowercase address) sent in this run, for the Rules page's sender picker. */
  noteSenders?: (counts: Record<string, number>) => void;
  /** Takes a turn at the saved lists, so filing and reading do not save over each other. */
  turn?: (step: () => void) => Promise<void>;
  /** Called after each email that is kept, before the next is read, so it is filed at once. */
  onFound?: () => Promise<void>;
}

export type GmailResult =
  | { status: 'not-connected' | 'no-sources' | 'no-settings' }
  /** `unverified` = emails from your senders that Gmail could not verify, which are never read for money. */
  | { status: 'ok'; checked: number; found: number; ignored: number; skipped: number; unverified?: number };

const DAYS = 3;
const MAX_PER_RUN = 30;
const MAX_SEEN = 500;
const MAX_HELD = 200;

/**
 * Looks at recent email from your enabled sources and adds what it understands to the held list. The normal capture run then
 * places those items (account, duplicate check, send), straight after each one when `onFound` is given. Message ids are remembered
 * so an email is read once; only parsed facts are kept, never the email text. A network or sign-in error stops the run: what was
 * already read stays saved, and the rest is read next time.
 */
export async function runGmail(d: GmailDeps): Promise<GmailResult> {
  const ctx = await d.loadContext();
  if (!ctx) return { status: 'no-settings' };
  const query = gmailQuery(ctx.configs, DAYS, ctx.rules);
  if (!query) return { status: 'no-sources' };
  const token = await d.token();
  if (!token) return { status: 'not-connected' };

  const seen = new Set(d.readSeen());
  const ids = (await d.list(token, query)).filter((id) => !seen.has(id)).slice(0, MAX_PER_RUN);
  const turn = d.turn ?? (async (step: () => void) => step());
  // The lists are read fresh each time: filing changes them between two emails.
  const markSeen = (id: string) => d.writeSeen([...new Set([...d.readSeen(), id])].slice(-MAX_SEEN));
  const known = new Set<string>();
  const out = { checked: ids.length, found: 0, ignored: 0, skipped: 0 };
  const senders: Record<string, number> = {};

  let unverified = 0;

  for (const id of ids) {
    const email = readEmail(await d.get(token, id));
    // Anyone can send an email that looks like your bank's, so one Gmail did not verify counts for nothing.
    const address = email?.authentic ? senderAddress(email.from) : null;
    if (email && !email.authentic && sourceForEmail(email.from, ctx.configs, ctx.rules)) unverified += 1;
    if (address) senders[address] = (senders[address] ?? 0) + 1;
    const source = email && address ? sourceForEmail(email.from, ctx.configs, ctx.rules) : null;
    const cfg = source ? ctx.configs.find((c) => c.source === source) : undefined;
    const parsed = email && source && cfg && canParseEmail(source, ctx.patterns) ? parseEmail(source, email, ctx.patterns) : null;
    if (!email || !source || !cfg || !parsed) {
      out.ignored += 1;
      await turn(() => markSeen(id));
      continue;
    }
    const decision = decide({ source, amount: parsed.amount, direction: parsed.direction, text: `${email.subject} ${email.text}`, channel: 'email', from: address! }, cfg, ctx.rules);
    if (!decision.keep) {
      out.skipped += 1;
      await turn(() => markSeen(id));
      continue;
    }
    // When the transaction happened comes from inside the email; the time the email was sent or received can trail it by a long while.
    const at = parsed.occurredAt ?? email.postTime;
    const hash = await d.hash(dedupeKey(parsed, at));
    let kept = false;
    await turn(() => {
      // Another check running at the same time may have read this one already.
      if (d.readSeen().includes(id)) return;
      const recent = d.readRecent?.() ?? [];
      const held = d.readHeld();
      // The phone alert for the same movement already came (placed, held or dropped), so this email adds nothing.
      if (isRepeat(recent, 'import', parsed, at, ctx.dedupe) || known.has(hash) || held.some((h) => h.hash === hash)) {
        out.skipped += 1;
      } else {
        known.add(hash);
        d.writeRecent?.(remember(recent, 'import', parsed, at, Date.now(), { windowMin: ctx.dedupe?.windowMin }));
        d.writeHeld([...held, { parsed, postTime: at, decision, hash, origin: 'import' as const }].slice(-MAX_HELD));
        out.found += 1;
        kept = true;
      }
      markSeen(id);
    });
    if (kept) {
      try {
        await d.onFound?.();
      } catch {
        // It stays on the held list, and the run that follows files it.
      }
    }
  }

  try {
    if (Object.keys(senders).length > 0) d.noteSenders?.(senders);
  } catch {
    // The sender list is a convenience; it never fails a run.
  }
  return { status: 'ok', ...out, ...(unverified > 0 ? { unverified } : {}) };
}
