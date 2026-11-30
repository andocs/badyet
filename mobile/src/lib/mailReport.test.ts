import { describe, expect, it } from 'vitest';
import type { GmailMessage } from '@/lib/capture/email';
import { defaultConfig, SOURCES, type CaptureRule } from '@/lib/capture/sources';
import { mailReport, type ReportDeps } from './mailReport';

const b64 = (s: string) => Buffer.from(s).toString('base64');
const mail = (id: string, from: string, auth: string, body: string): GmailMessage => ({
  id,
  internalDate: '1795233316000',
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: from }, { name: 'Subject', value: `Subject ${id}` }, { name: 'Authentication-Results', value: auth }], body: { data: b64(body) } },
});
const good = 'mx.google.com; dmarc=pass header.from=bpi.com.ph';
const BPI = 'Incoming Interbank Funds Transfer Confirmation\nReference Number: REF-1\nBank Name: Sample Bank\nTransfer Amount: PHP 50.00';

function deps(messages: GmailMessage[], over: Partial<ReportDeps> = {}, rules: CaptureRule[] = []): ReportDeps {
  return {
    loadContext: async () => ({ configs: SOURCES.map(defaultConfig), rules, accounts: [] }),
    token: async () => 'tok',
    list: async () => messages.map((m) => m.id),
    get: async (_t, id) => messages.find((m) => m.id === id)!,
    hash: async (s) => `h(${s})`,
    saved: async () => null,
    read: () => [],
    ...over,
  };
}
const verdicts = async (d: ReportDeps) => {
  const r = await mailReport(d);
  return 'rows' in r ? r.rows.map((x) => x.verdict) : [r.problem];
};

describe('why an email was or was not added', () => {
  it('says which step stopped each email', async () => {
    const list = [mail('a', 'x@bpi.com.ph', 'mx.google.com; dmarc=fail header.from=bpi.com.ph', BPI), mail('b', 'x@bpi.com.ph', good, 'Hello there'), mail('c', 'x@nowhere.example', good, BPI)];
    const [refused, unread, unknown] = await verdicts(deps(list));
    expect(refused).toBe('Refused: Gmail did not verify the sender. Checked by mx.google.com: dmarc=fail bpi.com.ph.');
    expect(unread).toContain('could not be read');
    expect(unknown).toContain('names this sender');
  });
  it('says when a rule ignores it, and whether it is already saved or marked as read', async () => {
    const one = [mail('a', 'x@bpi.com.ph', good, BPI)];
    const ignore: CaptureRule = { id: 'r', source: 'bpi', matchText: 'sample bank', action: 'ignore', categoryId: null, enabled: true };
    expect((await verdicts(deps(one, {}, [ignore])))[0]).toContain('one of your rules says to ignore it');
    expect((await verdicts(deps(one, { saved: async () => 'ignored' })))[0]).toContain('you dismissed it');
    expect((await verdicts(deps(one, { read: () => ['a'] })))[0]).toContain('marked as read');
    expect((await verdicts(deps(one)))[0]).toContain('Check now should add it');
  });
  it('says when Gmail needs you to sign in', async () => {
    expect(await verdicts(deps([], { token: async () => null }))).toEqual(['Gmail is not connected, or the sign-in expired.']);
  });
});
