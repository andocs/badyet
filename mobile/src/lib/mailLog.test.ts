import { describe, expect, it } from 'vitest';
import type { GmailMessage } from '@/lib/capture/email';
import { defaultConfig, SOURCES } from '@/lib/capture/sources';
import { authSummary, describeMail } from './mailLog';

const ctx = { configs: SOURCES.map(defaultConfig), rules: [], accounts: [] };
const mail = (from: string, auth: string, body = 'Hello 1,234.00'): GmailMessage => ({
  id: 'm',
  internalDate: '1',
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: from }, { name: 'Subject', value: 'Private subject' }, { name: 'Authentication-Results', value: auth }], body: { data: Buffer.from(body).toString('base64') } },
});

describe('the email log line', () => {
  it('keeps only domains and pass or fail', () => {
    const auth = 'mx.google.com;\r\n dkim=pass header.i=@sender.example header.b=AbC123;\r\n spf=pass (google.com: domain of someone@x.example designates 1.2.3.4) smtp.mailfrom="bounce+jane=gmail.com@mail.sender.example";\r\n dmarc=fail (p=NONE) header.from=bpi.com.ph';
    expect(authSummary(mail('a@b.com', auth).payload!.headers)).toEqual({ server: 'mx.google.com', checks: 'dkim=pass sender.example, spf=pass mail.sender.example, dmarc=fail bpi.com.ph' });
  });
  it('says why an email did not count, without its address, subject or text', () => {
    const line = describeMail(mail('Bank <alerts.jane@bpi.com.ph>', 'mx.google.com; dkim=fail header.i=@bpi.com.ph'), ctx, false);
    expect(line).toEqual({ result: 'not-verified', from: 'bpi.com.ph', sent: false, server: 'mx.google.com', checks: 'dkim=fail bpi.com.ph' });
    expect(JSON.stringify(line)).not.toMatch(/jane|Private|1,234/);
    expect(describeMail(mail('x@nowhere.example', ''), ctx, false)).toEqual({ result: 'unknown-sender', from: 'nowhere.example' });
    expect(describeMail(mail('x@bpi.com.ph', 'mx.google.com; dmarc=pass header.from=bpi.com.ph'), ctx, false)).toEqual({ result: 'wording-not-recognised', from: 'bpi.com.ph' });
    expect(describeMail(mail('x@bpi.com.ph', ''), ctx, true).result).toBe('older-than-last-saved');
  });
});
