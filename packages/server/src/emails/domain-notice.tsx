// The three emails about a custom domain that tell a tenant's admins what the clock rules did
// (docs/design/part-01.md 2.7, item 1.10): the request expired, the domain fails its check, the
// domain was disconnected. Each names the hostname and says what to do. The scope `portal`
// (T20ES03b, docs/design/part-20.md 2.23) speaks of the "portal address" instead of the
// workspace's custom domain, from the `portalDomain*` keys; the scope `site` (TWS1) speaks of the
// "website address", from the `siteDomain*` keys.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export type DomainNoticeKind = 'expired' | 'failing' | 'deactivated';

/** Whose name it is: a custom domain of the workspace, a portal address or a website address. */
export type DomainNoticeScope = 'workspace' | 'portal' | 'site';

export interface DomainNoticeEmailProps {
  kind: DomainNoticeKind;
  /** Default `workspace`. */
  scope?: DomainNoticeScope | undefined;
  hostname: string;
  /** `failing`: when the domain is disconnected if the check keeps failing. */
  deactivatesAt?: Date | undefined;
  lang?: string;
}

/** `2026-12-08 14:30 UTC`: times are UTC everywhere. */
const utcText = (at: Date): string => `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

function values(props: DomainNoticeEmailProps) {
  return {
    hostname: props.hostname,
    deadline: props.deactivatesAt ? utcText(props.deactivatesAt) : '',
  };
}

type Part = 'preview' | 'heading' | 'intro' | 'action';

/** The text of a portal address's email; the catalog keys are written out for the key check. */
function portalTextOf(props: DomainNoticeEmailProps, part: Part) {
  const lang = props.lang ?? 'en';
  const v = values(props);
  switch (props.kind) {
    case 'expired':
      return emailText(`portalDomainExpired.${part}`, lang, v);
    case 'failing':
      return emailText(`portalDomainFailing.${part}`, lang, v);
    case 'deactivated':
      return emailText(`portalDomainDeactivated.${part}`, lang, v);
  }
}

/** The text of a website address's email; the catalog keys are written out for the key check. */
function siteTextOf(props: DomainNoticeEmailProps, part: Part) {
  const lang = props.lang ?? 'en';
  const v = values(props);
  switch (props.kind) {
    case 'expired':
      return emailText(`siteDomainExpired.${part}`, lang, v);
    case 'failing':
      return emailText(`siteDomainFailing.${part}`, lang, v);
    case 'deactivated':
      return emailText(`siteDomainDeactivated.${part}`, lang, v);
  }
}

/** The text of a part of the email of `kind`; the catalog keys are written out for the key check. */
function textOf(props: DomainNoticeEmailProps, part: Part) {
  if (props.scope === 'portal') return portalTextOf(props, part);
  if (props.scope === 'site') return siteTextOf(props, part);
  const lang = props.lang ?? 'en';
  const v = values(props);
  switch (props.kind) {
    case 'expired':
      return emailText(`domainExpired.${part}`, lang, v);
    case 'failing':
      return emailText(`domainFailing.${part}`, lang, v);
    case 'deactivated':
      return emailText(`domainDeactivated.${part}`, lang, v);
  }
}

/** The closing note: why the admin gets the email. */
function noteOf(props: DomainNoticeEmailProps): string {
  const lang = props.lang ?? 'en';
  if (props.scope === 'portal') return emailText('portalDomainNotice.note', lang, values(props));
  if (props.scope === 'site') return emailText('siteDomainNotice.note', lang, values(props));
  return emailText('domainNotice.note', lang, values(props));
}

export function DomainNoticeEmail(props: DomainNoticeEmailProps) {
  const lang = props.lang ?? 'en';
  function t(part: Part): string {
    return textOf(props, part);
  }
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      <Text style={textStyle}>{t('action')}</Text>
      <Text style={mutedStyle}>{noteOf(props)}</Text>
    </EmailLayout>
  );
}

export function domainNoticeSubject(props: DomainNoticeEmailProps): string {
  const lang = props.lang ?? 'en';
  const v = values(props);
  if (props.scope === 'portal') {
    if (props.kind === 'expired') return emailText('portalDomainExpired.subject', lang, v);
    if (props.kind === 'failing') return emailText('portalDomainFailing.subject', lang, v);
    return emailText('portalDomainDeactivated.subject', lang, v);
  }
  if (props.scope === 'site') {
    if (props.kind === 'expired') return emailText('siteDomainExpired.subject', lang, v);
    if (props.kind === 'failing') return emailText('siteDomainFailing.subject', lang, v);
    return emailText('siteDomainDeactivated.subject', lang, v);
  }
  if (props.kind === 'expired') return emailText('domainExpired.subject', lang, v);
  if (props.kind === 'failing') return emailText('domainFailing.subject', lang, v);
  return emailText('domainDeactivated.subject', lang, v);
}
