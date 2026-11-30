import { canParseEmail, parseEmail, readEmail, sourceForEmail, type GmailMessage } from '@/lib/capture/email';
import { senderAddress } from '@/lib/capture/sender';
import type { RunContext } from './captureRun';

// One line per email for the diagnostic log: why it did or did not count. Only domain names and Gmail's pass or fail are written,
// never an address, a subject, an amount or any of the text.

const domain = (value: string) => value.slice(value.lastIndexOf('@') + 1).replace(/[^a-z0-9.-]/gi, '').toLowerCase();

/** Gmail's checks as "method=result domain", from the first results header, which is the one Gmail itself adds. */
export function authSummary(headers: readonly { name: string; value: string }[] | undefined): { server: string; checks: string } {
  const first = (headers ?? []).find((h) => h.name.toLowerCase() === 'authentication-results')?.value;
  if (!first) return { server: 'no results header', checks: '' };
  const [server, ...parts] = first.replace(/\([^()]*\)/g, ' ').split(';');
  const checks = parts.flatMap((part) => {
    const result = /^\s*(spf|dkim|dmarc)=(\w+)/i.exec(part);
    if (!result) return [];
    const about = /(?:header\.from|header\.i|header\.d|smtp\.mailfrom)=("[^"]*"|[^\s;]+)/i.exec(part)?.[1];
    return [`${result[1]!.toLowerCase()}=${result[2]!.toLowerCase()}${about ? ` ${domain(about)}` : ''}`];
  });
  return { server: server!.trim().split(/\s+/)[0]!.slice(0, 40), checks: checks.join(', ').slice(0, 240) };
}

export type MailOutcome = 'older-than-last-saved' | 'no-text' | 'unknown-sender' | 'not-verified' | 'wording-not-recognised' | 'recognised';

export function describeMail(m: GmailMessage, ctx: RunContext | null, older: boolean): { result: MailOutcome; from: string; sent?: boolean; server?: string; checks?: string } {
  const headers = m.payload?.headers;
  const fromHeader = headers?.find((h) => h.name.toLowerCase() === 'from')?.value ?? '';
  const address = senderAddress(fromHeader);
  const from = address ? domain(address) : 'unreadable';
  if (older) return { result: 'older-than-last-saved', from };
  const email = readEmail(m);
  if (!email) return { result: 'no-text', from };
  const source = ctx ? sourceForEmail(email.from, ctx.configs, ctx.rules) : null;
  if (!ctx || !source) return { result: 'unknown-sender', from };
  if (!email.authentic) return { result: 'not-verified', from, sent: m.labelIds?.includes('SENT') === true, ...authSummary(headers) };
  return { result: canParseEmail(source, ctx.patterns) && parseEmail(source, email, ctx.patterns) ? 'recognised' : 'wording-not-recognised', from };
}
