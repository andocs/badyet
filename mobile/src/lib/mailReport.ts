import { decide } from '@/lib/capture/decide';
import { gmailQuery, parseEmail, readEmail, sourceForEmail, type GmailMessage } from '@/lib/capture/email';
import { dedupeKey } from '@/lib/capture/row';
import { senderAddress } from '@/lib/capture/sender';
import { formatPesos, money } from '@/lib/domain/money';
import type { RunContext } from './captureRun';
import { authSummary } from './mailLog';

// "Why weren't my emails added?" Looks at recent email the same way capture does and says what would happen to each one. It reads
// only: nothing is added, changed or marked as read. What it returns is shown on the phone and never logged or sent anywhere.

export interface MailRow {
  id: string;
  at: number;
  from: string;
  subject: string;
  /** True when the email is understood and either saved already or ready to be. */
  fine: boolean;
  verdict: string;
  /** The text the app read from it, as it read it: for you to look at or copy when the wording was not recognised. */
  text: string;
}

export interface ReportDeps {
  loadContext: () => Promise<RunContext | null>;
  token: () => Promise<string | null>;
  list: (token: string, query: string) => Promise<string[]>;
  get: (token: string, id: string) => Promise<GmailMessage>;
  hash: (text: string) => Promise<string>;
  /** The saved item with this fingerprint: its status, or null when there is none. */
  saved: (hash: string) => Promise<string | null>;
  /** Emails marked as read are not opened again by capture. */
  read: () => string[];
}

const MOST = 30;
const SKIP = { 'source-off': 'its source is turned off', 'under-minimum': 'it is under the smallest amount you set', 'ignore-rule': 'one of your rules says to ignore it' } as const;

async function judge(m: GmailMessage, ctx: RunContext, d: ReportDeps): Promise<{ fine: boolean; verdict: string }> {
  const no = (verdict: string) => ({ fine: false, verdict });
  const email = readEmail(m);
  if (!email) return no('No text could be read from it.');
  const source = sourceForEmail(email.from, ctx.configs, ctx.rules);
  if (!source) return no('No source or rule that is turned on names this sender.');
  if (!email.authentic) {
    const a = authSummary(m.payload?.headers);
    return no(`Refused: Gmail did not verify the sender. Checked by ${a.server}${a.checks ? `: ${a.checks}` : ''}.`);
  }
  const parsed = parseEmail(source, email, ctx.patterns);
  if (!parsed) return no(`Sender accepted (${source}), but the amount could not be read from this wording. It needs a message pattern or a new reader; rules only decide how it is filed.`);
  const cfg = ctx.configs.find((c) => c.source === source);
  const address = senderAddress(email.from)!;
  const decision = cfg ? decide({ source, amount: parsed.amount, direction: parsed.direction, text: `${email.subject} ${email.text}`, channel: 'email', from: address }, cfg, ctx.rules) : null;
  const read = `Read as ${formatPesos(money(parsed.amount))} ${parsed.direction === 'out' ? 'out' : 'in'}`;
  if (!decision) return no(`${read}, but its source has no settings.`);
  if (!decision.keep) return no(`${read}, but skipped because ${SKIP[decision.reason]}.`);
  const status = await d.saved(await d.hash(dedupeKey(parsed, parsed.occurredAt ?? email.postTime)));
  if (status) return { fine: true, verdict: `${read}. Already saved${status === 'ignored' ? ', and you dismissed it' : status === 'pending' ? ', waiting in To check' : ''}.` };
  return {
    fine: true,
    verdict: `${read}. Not saved under this email${d.read().includes(m.id) ? ', and it is marked as read, so capture will not open it again. A notification may already have added it' : ' yet. Check now should add it'}.`,
  };
}

export async function mailReport(d: ReportDeps): Promise<{ rows: MailRow[] } | { problem: string }> {
  const ctx = await d.loadContext();
  if (!ctx) return { problem: 'Your capture settings could not be loaded.' };
  const query = gmailQuery(ctx.configs, 3, ctx.rules);
  if (!query) return { problem: 'No source or rule that is turned on sends email.' };
  const token = await d.token();
  if (!token) return { problem: 'Gmail is not connected, or the sign-in expired.' };
  const rows: MailRow[] = [];
  for (const id of (await d.list(token, query)).slice(0, MOST)) {
    const m = await d.get(token, id);
    const header = (name: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? '';
    const text = (readEmail(m)?.text ?? '').slice(0, 1500);
    rows.push({ id, text, at: Number(m.internalDate) || 0, from: senderAddress(header('from')) ?? header('from').slice(0, 80), subject: header('subject').slice(0, 80), ...(await judge(m, ctx, d)) });
  }
  return { rows };
}
