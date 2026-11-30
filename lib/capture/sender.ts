/**
 * Who really sent an email. The words of an email decide what money it records, so a sender is trusted only when the address is read
 * the way mail programs read it and Gmail itself has verified the domain.
 */

const ADDRESS = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** Takes out quoted strings and (comments): free text the sender chooses, which may look like an address or a verdict. */
function withoutFreeText(value: string): string {
  let s = value.replace(/"(?:\\.|[^"\\])*"/g, ' ');
  for (let before = ''; before !== s; ) {
    before = s;
    s = s.replace(/\((?:\\.|[^()\\])*\)/g, ' ');
  }
  return s;
}

/**
 * The sender's address from a From header, lower case, or null when it cannot be told for certain. The display name is whatever the
 * sender typed, so `"Bank <alerts@bank.com>" <someone@else.com>` is from someone@else.com, and a header with two addresses is from no one.
 */
export function senderAddress(from: string): string | null {
  const s = withoutFreeText(from);
  if (s.includes('"') || s.includes('(') || s.includes(')')) return null;
  const angled = [...s.matchAll(/<([^<>]*)>/g)];
  if (angled.length > 1) return null;
  const only = angled[0];
  // With an <address>, nothing may follow it.
  if (only && s.slice(only.index! + only[0].length).trim() !== '') return null;
  const address = (only ? only[1]! : s).trim().toLowerCase();
  return ADDRESS.test(address) ? address : null;
}

const domainOf = (address: string) => address.slice(address.lastIndexOf('@') + 1);

/** The same domain, or one inside the other (mail.bank.com and bank.com). */
const aligned = (sender: string, proven: string) => proven.includes('.') && (sender === proven || sender.endsWith(`.${proven}`) || proven.endsWith(`.${sender}`));

export interface MailHeader {
  name: string;
  value: string;
}

/** Gmail's name for itself in the results it adds. */
const GMAIL = 'mx.google.com';

/**
 * Whether Gmail verified that the email comes from the domain in its From address. Only the first Authentication-Results header is
 * read, because Gmail adds its own on top and anything below it can be typed by the sender. When the domain has a DMARC result, that
 * decides; otherwise a passing DKIM signature or SPF check for the same domain does. No result at all means not verified.
 */
export function authenticSender(headers: readonly MailHeader[] | undefined): boolean {
  const named = (name: string) => (headers ?? []).filter((h) => h.name.toLowerCase() === name);
  const froms = named('from');
  if (froms.length !== 1) return false;
  const address = senderAddress(froms[0]!.value);
  const results = named('authentication-results')[0]?.value;
  if (!address || !results) return false;
  const [server, ...checks] = withoutFreeText(results.toLowerCase()).split(';');
  if (server!.trim().split(/\s+/)[0] !== GMAIL) return false;
  const sender = domainOf(address);

  const prop = (check: string, name: string): string | null => {
    const v = new RegExp(`(?:^|\\s)${name.replace('.', '\\.')}=([^\\s]+)`).exec(check)?.[1] ?? null;
    return v === null ? null : domainOf(v);
  };
  const of = (method: string) => checks.map((c) => c.trim()).filter((c) => c.startsWith(`${method}=`));
  const passes = (check: string, method: string, names: string[]) => new RegExp(`^${method}=pass(\\s|$)`).test(check) && names.some((n) => {
    const d = prop(check, n);
    return d !== null && aligned(sender, d);
  });

  const dmarc = of('dmarc');
  if (dmarc.length > 0) return dmarc.every((c) => passes(c, 'dmarc', ['header.from']));
  return of('dkim').some((c) => passes(c, 'dkim', ['header.d', 'header.i'])) || of('spf').some((c) => passes(c, 'spf', ['smtp.mailfrom']));
}

/** Headers Gmail or any other receiving server puts on mail that came in from outside. */
const CAME_IN = new Set(['authentication-results', 'arc-authentication-results', 'received-spf']);

/**
 * Mail you sent from this same Gmail account, such as a text message an app on your phone emails to you. It never arrives from
 * outside, so Gmail adds no verification result to it. Two things must both hold: Gmail filed it as sent by this account (a label
 * only Gmail gives, which no sender can set), and it carries no sign of having come in from outside. A forged email that claims to
 * be from you is delivered from outside, so it has those signs and is refused.
 */
export function sentByYou(labelIds: readonly string[] | undefined, headers: readonly MailHeader[] | undefined): boolean {
  if (!labelIds?.includes('SENT')) return false;
  const all = headers ?? [];
  if (all.some((h) => CAME_IN.has(h.name.toLowerCase()))) return false;
  const froms = all.filter((h) => h.name.toLowerCase() === 'from');
  return froms.length === 1 && senderAddress(froms[0]!.value) !== null;
}
