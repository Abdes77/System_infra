// What parts are made of. Each piece takes the `input` of the part, and with it the language, the
// pages and the addresses. A value of the document reaches the page only as text or, through
// `followed`, as an address that `readAddress` accepts.
import type { Inline, MarkdownBlock } from '@erp/blocks/blocks/text/markdown';
import { dirOf } from '@erp/i18n/text';
import { Fragment, type ReactElement, type ReactNode } from 'react';
import { readAddress } from '../address.ts';
import type { Text } from '../doc.ts';
import type { SiteAction, SiteImage } from '../fields.ts';
import { isBlank } from '../limits.ts';
import { readMarkdown } from '../markdown.ts';
import type { PartRenderInput, PartSite } from '../part.ts';
import { pictureWidths } from '../pictures.ts';
import { PLACEHOLDER, type SiteTextKey, siteText } from '../text.ts';
import { cleanText, member } from './clean.ts';

/** The input of any part will do. */
export type KitInput = Pick<
  PartRenderInput<unknown>,
  'language' | 'base' | 'site' | 'page' | 'heading' | 'firstPicture'
>;
type Words = Text | null | undefined;

/**
 * A text in the language of the page, else in the default language of the site; null when it is
 * blank in both. A part that leaves something out without its text asks here.
 */
export function shownText(input: KitInput, text: Words): { text: string; language: string } | null {
  for (const language of [input.language, input.site.languages[0] ?? input.language]) {
    const words = cleanText(member(text, language));
    if (!isBlank(words)) return { text: words, language };
  }
  return null;
}

/** The attributes of an element whose text is in `language`: none when the page's is the same. */
export function marks(input: KitInput, language: string): { lang?: string; dir?: 'ltr' | 'rtl' } {
  if (language === input.language) return {};
  const dir = dirOf(language);
  return { lang: language, ...(dir === dirOf(input.language) ? {} : { dir }) };
}

/** A text of the document; one that is not in the language of the page is marked as such. */
export function T({ input, text }: { input: KitInput; text: Words }): ReactNode {
  const shown = shownText(input, text);
  if (shown === null) return null;
  if (shown.language === input.language) return shown.text;
  return <span {...marks(input, shown.language)}>{shown.text}</span>;
}

/** The text with its placeholders filled in one pass; one without a value stays as it is. */
const filled = (text: string, values: Readonly<Record<string, ReactNode>>): ReactNode[] =>
  // Between the pieces of the text stand the names of the placeholders.
  text.split(PLACEHOLDER).map((piece, i) => {
    if (i % 2 === 0) return piece;
    const value = Object.hasOwn(values, piece) ? values[piece] : undefined;
    return <Fragment key={i}>{value ?? `{${piece}}`}</Fragment>;
  });

/**
 * A text of our catalog; English where the catalog lacks the language is marked. A value may be an
 * element: a link, or a `bdi` around what somebody else wrote.
 */
export function CatalogText(props: {
  input: KitInput;
  name: SiteTextKey;
  values?: Readonly<Record<string, ReactNode>>;
}): ReactNode {
  const { input, name, values } = props;
  const { text, lang } = siteText(name, input.language);
  const shown = values === undefined ? text : filled(text, values);
  return lang === null ? shown : <span {...marks(input, lang)}>{shown}</span>;
}

/**
 * The title of a section, `h1` or `h2` as the frame says. Without a text there is no element,
 * except that the one `h1` of a page is always there: it then holds the title of the page.
 */
export function SectionTitle({ input, text }: { input: KitInput; text: Words }): ReactNode {
  const blank = shownText(input, text) === null;
  if (input.heading === 1)
    return <h1>{blank ? <PageTitle input={input} /> : <T {...{ input, text }} />}</h1>;
  return blank ? null : (
    <h2>
      <T input={input} text={text} />
    </h2>
  );
}

const titles = new WeakMap<PartSite, ReadonlyMap<string, Text>>();

/** The title of a page of the site; undefined when there is no such page. */
export function titleOf({ site }: KitInput, key: string): Text | undefined {
  let known = titles.get(site);
  if (!known) {
    known = new Map(site.pages.map((page) => [page.key, page.title]));
    titles.set(site, known);
  }
  return known.get(key);
}

/** The title of the page shown, else the name of the site. */
export function PageTitle({ input }: { input: KitInput }): ReactNode {
  const title = titleOf(input, input.page.key);
  return shownText(input, title) === null ? input.site.name : <T input={input} text={title} />;
}

/** The `href` of an address of the document, or null when it may not be followed. */
export function followed(input: KitInput, to: string): { href: string; rel?: string } | null {
  const address = readAddress(to);
  if (address === null) return null;
  if (address.kind === 'link') {
    const { href } = address;
    return href.startsWith('https:') ? { href, rel: 'noopener' } : { href };
  }
  if (titleOf(input, address.key) === undefined) return null;
  return { href: input.base.page(address.key, input.language) };
}

/** A link to an address of the document; what it holds alone when it may not be followed. */
export function Link(props: { input: KitInput; to: string; children: ReactNode }): ReactNode {
  const target = followed(props.input, props.to);
  return target === null ? props.children : <a {...target}>{props.children}</a>;
}

const LOOKS = {
  main: 'action',
  quiet: 'action action-quiet',
  /** In an area `on-main` or `on-accent`: its text colour as background and the reverse. */
  band: 'action action-band',
} as const;

/** A link that looks like a button; without an address it can follow, the label alone. */
export function Action(props: {
  input: KitInput;
  action: SiteAction | null | undefined;
  look?: keyof typeof LOOKS;
}): ReactNode {
  const { input, action, look = 'main' } = props;
  if (!action || shownText(input, action.label) === null) return null;
  const label = <T input={input} text={action.label} />;
  const target = followed(input, action.to);
  if (target === null) return <span>{label}</span>;
  return (
    <a className={LOOKS[look]} {...target}>
      {label}
    </a>
  );
}

/**
 * How wide a picture stands, by the window. On a phone it fills the line, and yet two thirds of the
 * window are said: a phone has two to three pixels where a page counts one, more than anybody sees
 * in a photograph. So it takes the file of 960 px instead of 1,440, a simple one that of 480 px
 * instead of 960, and on the simulated phone of KWS1 the largest content is there after 1.7 s
 * instead of 2.7. From 30rem on the true width is said: a window that wide can be one of a screen
 * with a single pixel to a point, where the file would be narrower than its place.
 */
const SIZES = {
  full: '(min-width: 72rem) 70rem, (min-width: 30rem) 100vw, 66vw',
  half: '(min-width: 72rem) 35rem, (min-width: 48rem) 50vw, (min-width: 30rem) 100vw, 66vw',
  third: '(min-width: 72rem) 24rem, (min-width: 48rem) 34vw, (min-width: 30rem) 100vw, 66vw',
  /** A small one beside its text; the CSS of the part keeps it that small. */
  thumb: '(min-width: 48rem) 11rem, 6rem',
} as const;

/** The width a browser without `srcset` gets. */
const PLAIN_WIDTH = 960;

/**
 * A picture. `first` is for the first one the section shows; when the frame says that the first
 * picture of the page is in this section, it is loaded at once, and every other one when it is
 * near. `sizes`: how much of the page it takes on a wide window.
 */
export function Picture(props: {
  input: KitInput;
  picture: SiteImage;
  sizes: keyof typeof SIZES;
  first?: boolean;
}): ReactElement {
  const { input, picture, sizes, first = false } = props;
  const { image, width, height } = picture;
  const alt = shownText(input, picture.alt);
  const widths = pictureWidths(width);
  const eager = first && input.firstPicture;
  return (
    <img
      className="picture"
      src={input.base.image(image, Math.min(PLAIN_WIDTH, widths.at(-1) ?? PLAIN_WIDTH))}
      srcSet={widths.map((w) => `${input.base.image(image, w)} ${w}w`).join(', ')}
      sizes={SIZES[sizes]}
      width={width}
      height={height}
      alt={alt?.text ?? ''}
      {...(alt ? marks(input, alt.language) : {})}
      {...(eager ? { fetchPriority: 'high' as const } : { loading: 'lazy' as const })}
    />
  );
}

type Level = 1 | 2 | 3 | 4 | 5;

/**
 * A Markdown text. `under` is the level of the heading it stands under, by itself that of the
 * section; a section without a title says 1. The headings of the text start one below it and go
 * down one level at a time, whatever the writer chose.
 */
export function Markdown(props: { input: KitInput; text: Words; under?: Level }): ReactNode {
  const { input, under = input.heading } = props;
  const shown = shownText(input, props.text);
  if (shown === null) return null;
  const blocks = readMarkdown(shown.text, (to) => followed(input, to) !== null);

  // The levels of the headings that are open above the present place.
  const open: number[] = [];
  const headingFor = (level: number) => {
    while ((open.at(-1) ?? 0) >= level) open.pop();
    open.push(level);
    return `h${Math.min(under + open.length, 6)}` as 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
  };
  const block = (node: MarkdownBlock, key: number): ReactElement => {
    if (node.kind === 'paragraph') return <p key={key}>{inlines(input, node.children)}</p>;
    if (node.kind === 'heading') {
      const Heading = headingFor(node.level);
      return <Heading key={key}>{inlines(input, node.children)}</Heading>;
    }
    const List = node.ordered ? 'ol' : 'ul';
    const items = node.items.map((item, i) => ({ key: i, item }));
    return (
      <List key={key}>
        {items.map((entry) => (
          <li key={entry.key}>{inlines(input, entry.item)}</li>
        ))}
      </List>
    );
  };
  return (
    <div className="prose" {...marks(input, shown.language)}>
      {blocks.map(block)}
    </div>
  );
}

function inlines(input: KitInput, nodes: readonly Inline[]): ReactNode[] {
  return nodes.map((node, key) => {
    if (node.kind === 'text') return node.text;
    if (node.kind === 'code') return <code key={key}>{node.text}</code>;
    const children = inlines(input, node.children);
    if (node.kind === 'link') {
      return (
        <Link key={key} input={input} to={node.href}>
          {children}
        </Link>
      );
    }
    const Tag = node.kind === 'bold' ? 'strong' : 'em';
    return <Tag key={key}>{children}</Tag>;
  });
}
