// The frame of a page: its head, header, footer, and the heading above the sections when no part
// writes one. It works without script; `data-module` only names what the script may add.
import { dirOf } from '@erp/i18n/text';
import type { ReactElement, ReactNode } from 'react';
import { languageName, siteText } from '../text.ts';
import type { ShownSite } from './clean.ts';
import { consentAddress, Question } from './consent.tsx';
import { CatalogText, type KitInput, PageTitle, shownText, T, titleOf } from './kit.tsx';

export interface FrameProps {
  input: KitInput;
  shown: ShownSite;
  /** False for a page whose key is none: it has no address. */
  addressed: boolean;
  description: string;
  noindex: boolean;
  /** Whether a section names a module of the script. */
  script: boolean;
  /** Whether the frame writes the `h1`. */
  title: boolean;
  /** Whether this is the page `/_s/c`, which is ours and no page of the document. */
  consent?: boolean;
  /** The structured data of the page as `jsonForScript` wrote it, or null. */
  structured: string | null;
  children: ReactNode;
}

export function Frame(props: FrameProps): ReactElement {
  const { input, shown, addressed, consent = false } = props;
  const { base, language } = input;
  const nav = shown.nav.filter((key) => hasTitle(input, key));
  return (
    <html lang={language} dir={dirOf(language)}>
      <Head {...props} script={props.script || nav.length > 0 || base.visits === 'on'} />
      <body
        {...(addressed ? { 'data-page': input.page.key } : {})}
        {...(base.version === null ? {} : { 'data-version': base.version })}
      >
        <a className="skip" href="#main">
          <CatalogText input={input} name="frame.skip" />
        </a>
        <header className="site-header">
          <div className="site-bar">
            <SiteName {...props} />
            {nav.length > 0 && <Menu input={input} pages={nav} />}
            {(addressed || consent) && input.site.languages.length > 1 && <Languages {...props} />}
          </div>
        </header>
        <main id="main">
          {props.title && (
            <div className="part page-title">
              <h1>
                {consent ? (
                  <CatalogText input={input} name="frame.visits" />
                ) : (
                  <PageTitle input={input} />
                )}
              </h1>
            </div>
          )}
          {props.children}
        </main>
        {base.visits === 'on' && !consent && <Question input={input} privacy={shown.privacy} />}
        <Footer {...props} />
      </body>
    </html>
  );
}

const hasTitle = (input: KitInput, key: string): boolean =>
  shownText(input, titleOf(input, key)) !== null;

function Head(props: FrameProps): ReactElement {
  const { input, addressed, description, noindex, script, structured } = props;
  const { base, language, page, site } = input;
  const own = props.consent
    ? siteText('frame.visits', language).text
    : (shownText(input, titleOf(input, page.key))?.text ?? site.name);
  const [main = language] = site.languages;
  return (
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{own === site.name || site.name === '' ? own : `${own} – ${site.name}`}</title>
      {description !== '' && <meta name="description" content={description} />}
      {(noindex || base.preview) && <meta name="robots" content="noindex" />}
      {addressed && !base.preview && (
        <>
          <link rel="canonical" href={base.page(page.key, language)} />
          {site.languages.map((other) => (
            <link key={other} rel="alternate" hrefLang={other} href={base.page(page.key, other)} />
          ))}
          <link rel="alternate" hrefLang="x-default" href={base.page(page.key, main)} />
        </>
      )}
      <link rel="stylesheet" href={base.style} />
      {script && <script src={base.script} defer />}
      {structured !== null && <script type="application/ld+json">{structured}</script>}
    </head>
  );
}

function SiteName({ input, shown }: FrameProps): ReactElement | null {
  const { name } = input.site;
  if (name === '') return null;
  if (shown.front === null) return <span className="site-name">{name}</span>;
  return (
    <a className="site-name" href={input.base.page(shown.front, input.language)}>
      {name}
    </a>
  );
}

const label = (input: KitInput, name: 'frame.nav' | 'frame.languages' | 'frame.footer') =>
  siteText(name, input.language).text;

/** One list for wide windows and the same behind a button for narrow ones; the CSS shows one. */
function Menu({ input, pages }: { input: KitInput; pages: readonly string[] }): ReactElement {
  const links = pages.map((key) => ({
    key,
    label: <T input={input} text={titleOf(input, key)} />,
  }));
  return (
    <nav className="site-nav" aria-label={label(input, 'frame.nav')}>
      <PageLinks input={input} links={links} className="links menu-wide" />
      <details className="menu-narrow" data-module="menu">
        <summary>
          <CatalogText input={input} name="frame.menu" />
        </summary>
        <PageLinks input={input} links={links} className="links" />
      </details>
    </nav>
  );
}

function PageLinks(props: {
  input: KitInput;
  links: readonly { key: string; label: ReactNode }[];
  className: string;
  /** One more entry, the last. */
  children?: ReactNode;
}): ReactElement {
  const { input, links, className, children } = props;
  return (
    <ul className={className}>
      {links.map((link) => (
        <li key={link.key}>
          <a
            href={input.base.page(link.key, input.language)}
            aria-current={link.key === input.page.key ? 'page' : undefined}
          >
            {link.label}
          </a>
        </li>
      ))}
      {children}
    </ul>
  );
}

function Languages({ input, consent }: FrameProps): ReactElement {
  const { base, language, page, site } = input;
  return (
    <nav className="site-languages" aria-label={label(input, 'frame.languages')}>
      <ul className="links">
        {site.languages.map((other) => (
          <li key={other}>
            <a
              href={consent ? consentAddress(input, other) : base.page(page.key, other)}
              lang={other}
              dir={dirOf(other)}
              hrefLang={other}
              aria-current={other === language ? 'true' : undefined}
            >
              {languageName(other, site.languages)}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The pages the document names, and always those with the legal details and the privacy text: a
 * tenant cannot hide who it is (E-commerce Directive, article 5). Without a title they are linked
 * under a word of the catalog. The last link leads to the answer on keeping visits; no document has a
 * say in it, and the script finds it by its id.
 */
function Footer({ input, shown, consent }: FrameProps): ReactElement {
  const { imprint, privacy } = shown;
  const forced = [imprint, privacy].filter((key) => key !== null);
  const links = [...new Set([...shown.footer, ...forced])].flatMap((key) => {
    if (hasTitle(input, key)) {
      return [{ key, label: <T input={input} text={titleOf(input, key)} /> }];
    }
    if (!forced.includes(key)) return [];
    const name = key === imprint ? 'frame.legal' : 'frame.privacy';
    return [{ key, label: <CatalogText input={input} name={name} /> }];
  });
  const { companyName } = input.site.legal;
  return (
    <footer className="site-footer">
      {(links.length > 0 || input.base.visits !== null) && (
        <nav aria-label={label(input, 'frame.footer')}>
          <PageLinks input={input} links={links} className="links">
            {input.base.visits !== null && (
              <li>
                <a
                  id="visits-link"
                  href={consentAddress(input, input.language)}
                  aria-current={consent ? 'page' : undefined}
                >
                  <CatalogText input={input} name="frame.visits" />
                </a>
              </li>
            )}
          </PageLinks>
        </nav>
      )}
      {companyName !== '' && <p className="site-company">{companyName}</p>}
      {input.base.footerSlot}
    </footer>
  );
}
