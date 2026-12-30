// The judgement of an e-mail by its first bytes, and the list of what only a member may upload
// (TAS12S03): old mail passes, and nothing that is something else does.
import { describe, expect, it } from 'vitest';
import { zipped } from '../../../intake-files/test/make/archive.ts';
import {
  ATTACHMENT_TYPES,
  attachmentType,
  detectType,
  MEMBER_TYPES,
  nameFitsType,
} from '../../src/files/detect.ts';
import { MAIL, MAIL_BYTES, PAGE_BYTES, PNG_BYTES, PROGRAM_BYTES } from './member-support.ts';
import { bytesOf } from './support.ts';

const latin1 = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, 'latin1'));
const judged = (bytes: Uint8Array) => detectType(bytes, MAIL, { whole: true });

const OUTLOOK = [
  'Received: from mail.example.com (192.0.2.1) by mx.example.com',
  '\twith ESMTPS id 42; Mon, 5 Jan 2026 10:00:00 +0100',
  'From: Ann <ann@example.com>',
  'Subject: Prices',
  '',
  'Hello',
].join('\r\n');
const THUNDERBIRD = [
  'X-Mozilla-Status: 0001',
  'X_Odd_Name: of a program that knows no rules',
  'Message-ID: <1@example.com>',
  '',
  'Hello',
].join('\n');
/** Written before anybody said which letters its bytes are. */
const OLD = 'From ann@example.com Mon Jan  5 10:00:00 1998\nSubject: Tack för köket\n\nHälsningar';

describe('detectType: e-mail', () => {
  it('mail of three programs, one with 8-bit letters', async () => {
    for (const text of [OUTLOOK, THUNDERBIRD, OLD, OUTLOOK.replaceAll('\r\n', '\r')]) {
      expect(await judged(latin1(text)), text).toBe(MAIL);
    }
    expect(await detectType(latin1(OLD), 'text/plain', { whole: true })).toBeNull();
    expect(await detectType(MAIL_BYTES, 'Message/RFC822; charset=x')).toBe(MAIL);
    // Only the first 4,096 bytes are looked at.
    expect(await judged(latin1(`${OUTLOOK}${'x'.repeat(5000)}\0`))).toBe(MAIL);
  });

  it('a mail that begins with an empty line', async () => {
    for (const start of ['\n', '\r\n', '\r\n \t\r\n']) {
      expect(await judged(latin1(start + OUTLOOK))).toBe(MAIL);
    }
  });

  it('fields without a header of mail are none', async () => {
    for (const text of [
      'Name: Ann\nCity: London\n',
      'Name: Ann\n\nSubject: behind the header\n',
      'From ann@example.com Mon Jan  5 10:00:00 1998\n\nSubject: behind the header',
      'From Ann with love\n',
      'Hello\nSubject: not in the first line\n',
      ' Subject: goes on from nothing\n',
      'Name: Ann\n Subject: goes on from the line above\n',
      'Subject\n',
      '\n\n',
      '',
    ]) {
      expect(await judged(latin1(text)), text).toBeNull();
    }
  });

  it('a program, a picture, a ZIP, a PDF and a page are no mail', async () => {
    const others: Record<string, Uint8Array> = {
      program: PROGRAM_BYTES,
      script: bytesOf('#!/bin/sh\nSubject: x\n'),
      picture: PNG_BYTES,
      zip: zipped([['Subject: x', 'From: ann@example.com']], 0),
      pdf: bytesOf('%PDF-1.7\nSubject: x\n'),
      page: PAGE_BYTES,
      'page with a header below': bytesOf('<!--\nSubject: x\n--><html></html>'),
      'mail with a NUL': latin1(OUTLOOK.replace('Hello', 'Hel\0lo')),
      'mail in UTF-16': new Uint8Array(Buffer.from(`\uFEFF${OUTLOOK}`, 'utf16le')),
    };
    for (const [what, bytes] of Object.entries(others)) {
      expect(await judged(bytes), what).toBeNull();
    }
    // And the other way round: a mail is none of the types judged by a signature.
    for (const { contentType, kind } of ATTACHMENT_TYPES) {
      if (kind !== 'text') expect(await detectType(MAIL_BYTES, contentType)).toBeNull();
    }
  });
});

describe('the lists', () => {
  it('MEMBER_TYPES holds two types and ATTACHMENT_TYPES the thirteen of before', async () => {
    expect(MEMBER_TYPES).toEqual([
      { contentType: 'text/plain', extensions: ['html', 'htm'], kind: 'text' },
      { contentType: MAIL, extensions: ['eml'], kind: 'mail' },
    ]);
    expect(ATTACHMENT_TYPES).toHaveLength(13);
    expect(ATTACHMENT_TYPES.flatMap(({ extensions }) => extensions).join(' ')).toBe(
      'pdf png jpg jpeg gif webp txt text log md csv docx xlsx pptx odt ods zip',
    );
    // What strangers send is judged by these two, which know nothing new.
    expect(attachmentType(MAIL)).toBeUndefined();
    expect(attachmentType('text/html')).toBeUndefined();
    for (const [name, type] of [
      ['a.eml', MAIL],
      ['a.eml', 'text/plain'],
      ['a.html', 'text/plain'],
      ['a.htm', 'text/plain'],
      ['a.html', 'text/html'],
    ] as const) {
      expect(nameFitsType(name, type), `${name} ${type}`).toBe(false);
    }
    expect(await detectType(PAGE_BYTES, 'text/html')).toBeNull();
  });
});
