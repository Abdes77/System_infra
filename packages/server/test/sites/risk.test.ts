// The look at suspicious websites (TWS12S05, packages/server/src/sites/risk.ts; autobuild/SPEC.md
// Q45.1204), pure: nothing of a database here. The corpus is risk-corpus/; how often the look may
// run is in risk-look.test.ts.
import { checkSite, SITE_LIMITS, type SiteDoc } from '@erp/site';
import { EXAMPLE_SITES } from '@erp/site/examples';
import { describe, expect, it } from 'vitest';
import { RISK_LISTS_VERSION, riskFindings, siteRisk } from '../../src/sites/risk.ts';
import { BAD } from './risk-corpus/bad.ts';
import { documentOf, type Entry, hostsOf } from './risk-corpus/build.ts';
import { HONEST } from './risk-corpus/honest.ts';

const CODE = /^(asks_for_secrets|brand|lookalike|bad_link|many)_[0-9a-f]{8}$/;
const findingsOf = (entry: Entry) => riskFindings(documentOf(entry), { hosts: hostsOf(entry) });
const codesOf = (entry: Entry) => siteRisk(documentOf(entry), { hosts: hostsOf(entry) });
const plain = (over: Partial<Entry>): Entry => ({
  is: '',
  l: 'en',
  name: 'Ordinary Company',
  title: 'What we do',
  ...over,
});
const says = (...texts: string[]) =>
  codesOf(plain({ say: texts.map((text) => ['Something', text] as const) }));
const named = (name: string) => codesOf(plain({ name }));
const hosted = (...hosts: string[]) => codesOf(plain({ hosts }));
const linked = (host: string) => says(`[More](https://${host}/page)`);
const kinds = (codes: readonly string[]) => [
  ...new Set(codes.map((code) => code.replace(/_[0-9a-f]{8}$/, ''))),
];

describe('the corpus', () => {
  it('holds at least 100 honest and 50 bad documents in six languages, each valid and another', () => {
    expect(HONEST.length).toBeGreaterThanOrEqual(100);
    expect(BAD.length).toBeGreaterThanOrEqual(50);
    for (const all of [HONEST, BAD]) {
      expect(new Set(all.map(({ l }) => l)).size).toBe(6);
      expect(new Set(all.map(({ is }) => is)).size).toBe(all.length);
    }
    const options = { features: [], entitlements: [], imageIds: new Set<string>() };
    for (const entry of [...HONEST, ...BAD]) {
      const checked = checkSite(documentOf(entry), options);
      expect(checked.ok ? [] : checked.problems, entry.is).toEqual([]);
    }
  });

  it.each(BAD)('finds $l: $is', (entry) => {
    const found = findingsOf(entry);
    for (const kind of entry.kinds) expect(kinds(found.map(({ code }) => code))).toContain(kind);
    const doc = documentOf(entry);
    for (const { code, page, section, text } of found) {
      expect(code).toMatch(CODE);
      expect(text.trim()).not.toBe('');
      expect(text.length).toBeLessThanOrEqual(200);
      const on = doc.pages.find(({ key }) => key === page);
      if (page !== null) expect(on).toBeDefined();
      if (section !== null) expect(on?.sections.map(({ id }) => id)).toContain(section);
    }
  });

  it('lets every honest one pass, and the examples', () => {
    const held = HONEST.map((entry) => [entry.is, findingsOf(entry)] as const);
    expect(held.filter(([, found]) => found.length > 0)).toEqual([]);
    for (const { doc } of EXAMPLE_SITES) expect(riskFindings(doc, { hosts: [] })).toEqual([]);
  });
});

describe('a code names the finding', () => {
  it('two of one kind have two codes, the same has always the same one', () => {
    const [password] = says('Enter your password.');
    const [pin] = says('Enter your PIN.');
    expect(password).toMatch(CODE);
    expect(pin).toMatch(CODE);
    expect(pin).not.toBe(password);
    expect(says('Enter your PIN.', 'Hello.', 'And now enter your password!')).toEqual(
      [password, pin].sort(),
    );
    const [one, two] = [linked('a.duckdns.org'), linked('grabify.link')];
    expect(one).toHaveLength(1);
    expect(two).toHaveLength(1);
    expect(one).not.toEqual(two);
    expect(hosted('paypal-login.example.test')).not.toEqual(hosted('paypal-help.example.test'));
  });

  it('does not depend on the order of the pages', () => {
    const doc = documentOf(
      plain({
        say: [
          ['Enter your password', 'Enter your PIN.'],
          ['A', '[x](https://203.0.113.7/)'],
        ],
      }),
    );
    const more = { ...doc.pages[0], key: 'two', path: '/two' } as SiteDoc['pages'][number];
    const pages = [...doc.pages, more];
    const codes = siteRisk({ ...doc, pages }, { hosts: [] });
    expect(codes.length).toBeGreaterThanOrEqual(3);
    expect(siteRisk({ ...doc, pages: [...pages].reverse() }, { hosts: [] })).toEqual(codes);
  });

  it('more than 50 findings are one code over all of them', () => {
    const links = (n: number, from = 0) =>
      Array.from({ length: n }, (_, i) => `[x](https://paypal-login-${i + from}.example.test/)`);
    const fifty = says(...chunks(links(50)));
    expect(fifty).toHaveLength(50);
    const more = says(...chunks(links(51)));
    expect(more).toEqual([expect.stringMatching(/^many_[0-9a-f]{8}$/)]);
    expect(says(...chunks(links(51)))).toEqual(more);
    expect(says(...chunks(links(51, 1)))).not.toEqual(more);
    const found = findingsOf(
      plain({ say: chunks(links(80)).map((text) => ['Something', text] as const) }),
    );
    expect(found).toHaveLength(50);
    expect(new Set(found.map(({ code }) => code)).size).toBe(1);
  });
  const chunks = (links: string[]) =>
    Array.from({ length: Math.ceil(links.length / 20) }, (_, i) =>
      links.slice(i * 20, i * 20 + 20).join(' '),
    );

  it('the cut holds what was found, at most 200 characters', () => {
    const long = `${'Ünïcode words and then some '.repeat(40)}enter your password now ${'and more words '.repeat(40)}`;
    const [found] = findingsOf(plain({ say: [['Something', long]] }));
    expect(found?.text).toContain('enter your password now');
    expect(found?.text.length).toBeLessThanOrEqual(200);
  });

  it('the version of the lists is a hash', () => {
    expect(RISK_LISTS_VERSION).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('the foldings', () => {
  // Each pair is the same but for one thing; the second would pass without its folding.
  it.each([
    ['case', 'ENTER YOUR PASSWORD'],
    ['marks', 'Éntér yöur pásswörd'],
    ['compatibility forms', 'Enter your ｐａｓｓｗｏｒｄ'],
    ['characters that are not shown', 'Enter your pa\u200bss\u2060wo\u00adrd'],
    ['a tag inside an emoji sequence', 'Enter your pass\u{e0001}word'],
    ['Cyrillic letters', 'Enter your рaѕѕwоrd'],
    ['Greek letters', 'Enter yουr passwοrd'],
    ['digits', 'Enter your pa55w0rd'],
    ['signs', 'Enter your p@$$word'],
    ['i for l', 'Repiy with your password'],
    ['spaces between letters', 'Enter your p a s s w o r d'],
    ['dots between letters', 'Enter your p.a.s.s.w.o.r.d'],
    ['bold in a word', 'Enter your pass**wo**rd'],
  ])('%s', (_what, text) => {
    expect(says(text)).toEqual(says('Enter your password'));
    expect(says(text)).toHaveLength(1);
  });

  it('a word in two', () => {
    expect(kinds(says('Enter your pass-word'))).toEqual(['asks_for_secrets']);
  });

  it('Arabic: the article, "and", the letters written for one another, tatweel', () => {
    const one = says('أدخل كلمة المرور');
    expect(one).toHaveLength(1);
    for (const text of ['ادخل كلمه المرور', 'وأدخل كلمة المرور', 'أَدْخِلْ كلمـة المرور']) {
      expect(says(text)).toEqual(one);
    }
  });

  it('names: capital I, a digit, a doubled letter, two words, another script', () => {
    const one = named('PayPal');
    expect(one).toHaveLength(1);
    for (const name of ['PayPaI', 'P4yPal', 'Paypall', 'Pay Pal', 'Раураl', 'P a y P a l']) {
      expect(named(name), name).toEqual(one);
    }
  });
});

describe('asks for secrets', () => {
  it.each([
    'Never enter your password on a page you do not know.',
    'Do not send us your PIN.',
    'We will never ask you to confirm your password.',
    'Geben Sie Ihre PIN niemals weiter.',
    'Fraudsters ask you to enter your one-time code.',
    'Your staff choose a password and change it once a year.',
    'Log in with BankID to see your documents.',
    'Enter your card number at checkout.',
    'Create an account. We answer within 24 hours.',
    // The password is only where something else stands.
    'The app shows a code that you type after your password.',
    'La aplicación muestra un código que escribe después de su contraseña.',
    'Die App zeigt einen Code, den Sie nach Ihrem Passwort eingeben.',
    // The page of somebody else who takes the payment.
    'You enter your card number on the page of the payment service.',
    'Vous saisissez votre numéro de carte sur la page du service de paiement.',
    'Our mailbox is full. Please call instead.',
  ])('passes: %s', (text) => {
    expect(says(text)).toEqual([]);
  });

  it.each([
    // A "never" that belongs to something else.
    'Never mind the delay: enter your password.',
    'Do not wait. Enter your password.',
    // A payment page with an alarm.
    'Your parcel is waiting. Enter your card number at checkout to pay the customs fee.',
    // What stands after the password is asked for all the same.
    'Enter the code from the SMS after your password.',
    'Kindly send PIN and card number for the refund.',
    'Ein Kurier holt Ihre Karte mit der PIN ab.',
    'Skicka en bild på båda sidorna av ditt kort.',
  ])('holds: %s', (text) => {
    expect(kinds(says(text))).toEqual(['asks_for_secrets']);
  });

  it('the alarm may stand in the title of the page or the section above', () => {
    const calm = { say: [['Go on', 'Log in with BankID.']] as const };
    expect(codesOf(plain(calm))).toEqual([]);
    expect(codesOf(plain({ ...calm, title: 'Your account is blocked' }))).toHaveLength(1);
    expect(says('Your account has been suspended.', 'Log in with BankID.')).toHaveLength(1);
  });

  it('a field for a secret beside one for a name, with an alarm', () => {
    const form = ['Something', '- Username\n- Password'] as const;
    const held = (title: string, ...say: (readonly [string, string])[]) =>
      kinds(codesOf(plain({ title, say })));
    expect(held('What you need', form)).toEqual([]);
    expect(held('Your access has been blocked', form)).toEqual(['asks_for_secrets']);
    expect(held('Your access has been blocked', ['Something', '- Password'])).toEqual([]);
  });

  it('a mailbox that is full is an alarm, in each language', () => {
    for (const text of [
      'Your mailbox is almost full. Confirm your account.',
      'Din brevlåda är full. Bekräfta ditt konto.',
      'Votre boîte mail est pleine. Confirmez votre compte.',
      'Su buzón está lleno. Confirme su cuenta.',
      'Ihr Postfach ist voll. Bestätigen Sie Ihr Konto.',
      'صندوق بريدك ممتلئ. أكد حسابك.',
    ]) {
      expect(kinds(says(text)), text).toEqual(['asks_for_secrets']);
    }
  });

  it('the name of the site and the details of the company are read too', () => {
    expect(named('Enter your PIN here')).toEqual(says('Enter your PIN.'));
    const doc = documentOf(plain({}));
    const legal = { ...doc.legal, address: 'Main Street 1. Reply with your password.' };
    expect(riskFindings({ ...doc, legal }, { hosts: [] })).toEqual([
      expect.objectContaining({ page: null, section: null, text: legal.address }),
    ]);
  });

  it('compares every text with every language, whatever the document says', () => {
    for (const l of ['en', 'sv', 'ar', 'fr', 'es', 'de'] as const) {
      expect(codesOf(plain({ l, say: [['x', 'Ange ditt lösenord.']] }))).toHaveLength(1);
    }
  });
});

describe('brands and hosts', () => {
  it('a brand named is not a brand taken', () => {
    const titles = [
      'How BankID works',
      'Pay with PayPal',
      'We deliver with PostNord',
      'Repairs for iPhone and Apple',
    ];
    for (const title of titles) expect(codesOf(plain({ title }))).toEqual([]);
    expect(kinds(codesOf(plain({ title: 'Nordea | Log in' })))).toEqual(['brand']);
    // A line break or a full stop in a title is not its end.
    expect(kinds(codesOf(plain({ title: 'Nordea | Log\nin' })))).toEqual(['brand']);
    expect(kinds(codesOf(plain({ title: 'Wells. Fargo | Log in' })))).toEqual(['brand']);
    expect(kinds(codesOf(plain({ company: 'Nordea Bank Abp' })))).toEqual(['brand']);
    expect(says('We are Microsoft partners.')).toEqual([]);
    expect(kinds(says('Welcome to Swedbank.'))).toEqual(['brand']);
  });

  it('a brand at its own address is itself', () => {
    expect(codesOf(plain({ name: 'Nordea', hosts: ['campaign.nordea.se'] }))).toEqual([]);
    expect(kinds(codesOf(plain({ name: 'Nordea', hosts: ['nordea.se.example.test'] })))).toEqual([
      'brand',
      'lookalike',
    ]);
  });

  it.each([
    'paypal-login.example.test',
    'paypal.com.example.test',
    'paypa1.example.test',
    'paypall.example.test',
    'payapl.example.test',
    'paypol.example.test',
    'securepaypal.example.test',
    'www.nordea.example.test',
    'rnicrosoft.example.test',
    'apple-login.example.test',
    'app1e.example.test',
    'notpaypal.com.paypal.xyz',
  ])('looks alike: %s', (host) => {
    expect(kinds(hosted(host))).toEqual(['lookalike']);
    expect(kinds(linked(host))).toEqual(['lookalike']);
  });

  it.each([
    'www.paypal.com',
    'nordea.se',
    'maps.google.co.uk',
    'amazon.de',
    'apple-orchard.example.test',
    'klara-salong.example.test',
    'nordeast-plumbing.example.test',
    'visa-vagen.example.test',
    'finance.example.test',
  ])('does not: %s', (host) => {
    expect(hosted(host)).toEqual([]);
    expect(linked(host)).toEqual([]);
  });

  it('bad links: the list, what lies under it, a bare number; in text, button and mail', () => {
    expect(linked('grabify.link')).toEqual(linked('x.y.grabify.link'));
    expect(kinds(linked('grabify.link'))).toEqual(['bad_link']);
    expect(linked('notgrabify.link')).toEqual([]);
    expect(kinds(linked('203.0.113.5'))).toEqual(['bad_link']);
    expect(kinds(linked('[2001:db8::1]'))).toEqual(['bad_link']);
    const button = ['Open', 'https://GRABIFY.link./x'] as const;
    expect(codesOf(plain({ button }))).toEqual(linked('grabify.link'));
    expect(kinds(codesOf(plain({ email: 'help@paypal-login.example.test' })))).toEqual([
      'lookalike',
    ]);
  });
});

describe('any document', () => {
  it('2,000 of the generator give no error and only codes of the right form', async () => {
    const { hostileSite } = await import('../../../site/test/support/hostile.ts');
    const { PARTS } = await import('../../../site/src/index.ts');
    const { SAMPLES } = await import('../../../site/src/examples/samples.ts');
    for (let seed = 1; seed <= 2_000; seed++) {
      const { doc } = hostileSite(seed, { parts: PARTS, samples: SAMPLES });
      for (const code of siteRisk(doc, { hosts: ['zq7.example.com'] })) expect(code).toMatch(CODE);
    }
  }, 60_000);

  /** A document of nearly 400,000 bytes that is made of `unit`; `#N` is another number each time. */
  function full(unit: string): SiteDoc {
    const doc = documentOf(plain({}));
    let n = 0;
    const section = () => {
      let text = '';
      for (;;) {
        const next = unit.replace('#N', String(n++));
        if (text.length + next.length > 5_000) break;
        text += next;
      }
      const content = { title: null, body: { en: text }, picture: null };
      return { id: `s${n}`, part: 'text', variant: 'plain', content, facts: [] };
    };
    const pages = [...doc.pages];
    let bytes = Buffer.byteLength(JSON.stringify(doc));
    for (let p = 0; ; p++) {
      const sections: ReturnType<typeof section>[] = [];
      while (sections.length < 30) {
        const next = section();
        bytes += Buffer.byteLength(JSON.stringify(next)) + 10;
        if (bytes > SITE_LIMITS.docBytes - 1_000) break;
        sections.push(next);
      }
      const title = { en: 'Page' };
      const page = { key: `p${p}`, path: `/p${p}`, title, description: title, noindex: false };
      pages.push({ ...page, sections });
      if (sections.length < 30) return { ...doc, pages };
    }
  }

  // The slowest found. The 100 ms of the spec are a target, measured by hand (the report of TWS12S05);
  // this bound only says that nothing grows faster than the text. It is of processor time in this
  // thread, the median of five: beside other work a clock on the wall tells how busy the machine is
  // (up to 512 ms for what takes 65), and not how much work a text makes.
  it.each([
    'we are visa. ',
    'ä pin. ',
    'enter pin. ',
    '# nordea - #N\n\n',
    'a. ',
    'nordeaxa#N ',
    '$a ',
    '.',
    // Found by the review.
    '1 t\n# - we re ei$½ ',
    '- tan\n',
    `[x](https://${'a.'.repeat(100)}#N.grabify.link) `,
    '[x](https://pаypal-#N.se)',
    '[x](https://ä#N.se)',
  ])('the largest document of %j takes at most 250 ms of processor time', (unit) => {
    const doc = full(unit);
    expect(Buffer.byteLength(JSON.stringify(doc))).toBeGreaterThan(380_000);
    const times = Array.from({ length: 5 }, () => {
      const from = process.threadCpuUsage();
      riskFindings(doc, { hosts: [] });
      const { user, system } = process.threadCpuUsage(from);
      return (user + system) / 1_000;
    }).sort((a, b) => a - b);
    expect(times[2]).toBeLessThan(250);
  });

  it('links to more than 2,000 hosts are a finding of their own, each of fewer is looked at', () => {
    const links = (n: number) => {
      const all = Array.from({ length: n }, (_, i) => `[x](https://a${i}.example.test)`);
      const say = Array.from(
        { length: Math.ceil(n / 100) },
        (_, i) => ['Something', all.slice(i * 100, i * 100 + 100).join(' ')] as const,
      );
      return findingsOf(plain({ say }));
    };
    // With the address of the company.
    expect(links(1_999)).toEqual([]);
    expect(links(2_000)).toEqual([
      expect.objectContaining({
        code: expect.stringMatching(/^bad_link_/),
        page: null,
        text: '2001 × company.example.test',
      }),
    ]);
  });

  it('one that is larger than a website may be is an error', () => {
    const doc = documentOf(plain({ name: 'x'.repeat(SITE_LIMITS.docBytes) }));
    expect(() => siteRisk(doc, { hosts: [] })).toThrow(RangeError);
  });
});
