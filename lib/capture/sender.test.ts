import { describe, expect, it } from 'vitest';
import { sourceForEmail } from './email';
import { authenticSender, senderAddress } from './sender';
import { defaultConfig, SOURCE_INFO } from './sources';

const bank = 'bank.example';
const headers = (from: string, ...results: string[]) => [{ name: 'From', value: from }, ...results.map((value) => ({ name: 'Authentication-Results', value }))];
const pass = (d: string) => `mx.google.com; dkim=pass header.i=@${d} header.s=s1; spf=pass (google.com: domain of x@${d} designates 192.0.2.1 as permitted sender) smtp.mailfrom=x@${d}; dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=${d}`;

describe('senderAddress', () => {
  it.each([
    [`Bank <alerts@${bank}>`, `alerts@${bank}`],
    [`alerts@${bank}`, `alerts@${bank}`],
    [`"Bank, The" <Alerts@Bank.Example>`, `alerts@${bank}`],
    [`"Bank <alerts@${bank}>" <mallory@evil.example>`, 'mallory@evil.example'],
    [`"a \\" <alerts@${bank}>" <mallory@evil.example>`, 'mallory@evil.example'],
    [`(alerts@${bank}) <mallory@evil.example>`, 'mallory@evil.example'],
  ])('reads the real address in %s', (from, address) => {
    expect(senderAddress(from)).toBe(address);
  });

  it.each([
    `<alerts@${bank}> <mallory@evil.example>`,
    `<alerts@${bank}> mallory@evil.example`,
    `alerts@${bank}, mallory@evil.example`,
    `"alerts@${bank} <mallory@evil.example>`,
    `<alerts@${bank}`,
    '',
  ])('trusts no address in %s', (from) => {
    expect(senderAddress(from)).toBeNull();
  });

  it('is what decides the source', () => {
    const grab = SOURCE_INFO.grab.domains[0]!;
    const configs = [{ ...defaultConfig('grab'), enabled: true }];
    expect(sourceForEmail(`Grab <no-reply@${grab}>`, configs)).toBe('grab');
    expect(sourceForEmail(`"Grab <no-reply@${grab}>" <mallory@evil.example>`, configs)).toBeNull();
    expect(sourceForEmail(`<no-reply@${grab}> <mallory@evil.example>`, configs)).toBeNull();
  });
});

describe('authenticSender', () => {
  const from = `Bank <alerts@${bank}>`;

  it("accepts what Gmail verified for the sender's domain, subdomains included", () => {
    expect(authenticSender(headers(from, pass(bank)))).toBe(true);
    expect(authenticSender(headers(`alerts@mail.${bank}`, pass(bank)))).toBe(true);
    expect(authenticSender(headers(from, `mx.google.com; dkim=pass header.i=@${bank}`))).toBe(true);
    expect(authenticSender(headers(from, `mx.google.com; spf=pass smtp.mailfrom=bounce@${bank}`))).toBe(true);
  });

  it.each([
    ['no result at all', headers(from)],
    ['a result from another server', headers(from, pass(bank).replace('mx.google.com', 'mx.evil.example'))],
    ["another domain's pass", headers(from, pass('evil.example'))],
    ['a failed DMARC, whatever else passed', headers(from, `mx.google.com; dkim=pass header.i=@${bank}; dmarc=fail header.from=${bank}`)],
    ['a typed result under the real one', headers(from, 'mx.google.com; dkim=fail; dmarc=fail header.from=bank.example', pass(bank))],
    ['a verdict hidden in free text', headers(from, `mx.google.com; spf=pass smtp.mailfrom="x; dmarc=pass header.from=${bank}"@evil.example`)],
    ['a pass added beside the real failure', headers(from, `mx.google.com; dmarc=fail header.from=${bank}; dmarc=pass header.from=${bank}`)],
    ['two From headers', [...headers(from, pass(bank)), { name: 'From', value: 'mallory@evil.example' }]],
  ])('refuses %s', (_name, h) => {
    expect(authenticSender(h)).toBe(false);
  });
});
