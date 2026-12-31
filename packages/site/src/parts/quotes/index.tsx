// What others said about the company, word for word, with who said it and where. No stars and no
// marks of any kind.
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { plainField, textField } from '../../fields.ts';
import { isBlank } from '../../limits.ts';
import { definePart } from '../../part.ts';
import { SectionTitle, shownText, T } from '../../render/kit.tsx';
import { css } from './style.ts';

export type QuotesContent = {
  title: Text | null;
  quotes: { text: Text; who: string | null; source: Text | null }[];
};

export const quotes = definePart<QuotesContent>({
  key: 'quotes',
  feature: null,
  entitlement: null,
  // `single` shows the first one large and the others below.
  variants: ['cards', 'single'],
  schema: z.strictObject({
    title: textField(120).nullable(),
    quotes: z
      .array(
        z.strictObject({
          text: textField(600),
          who: plainField(80).nullable(),
          source: textField(120).nullable(),
        }),
      )
      .min(1)
      .max(12),
  }),
  data: [],
  script: null,
  css,
  render({ content, variant, ...input }) {
    // Without its words a quote would be a name under nothing.
    const quotes = content.quotes.filter((quote) => shownText(input, quote.text) !== null);
    return (
      <>
        <SectionTitle input={input} text={content.title} />
        {quotes.length > 0 && (
          <ul className="quotes">
            {quotes.map((quote, at) => {
              const who = quote.who === null || isBlank(quote.who) ? null : quote.who;
              const source = shownText(input, quote.source);
              const looks = variant === 'single' && at === 0 ? 'large' : 'on-surface';
              return (
                <li key={at} className={looks}>
                  <figure>
                    <blockquote>
                      <p>
                        <T input={input} text={quote.text} />
                      </p>
                    </blockquote>
                    {(who !== null || source !== null) && (
                      <figcaption>
                        {who !== null && (
                          <span className="who">
                            <bdi>{who}</bdi>
                          </span>
                        )}
                        {source !== null && (
                          <span className="source">
                            <T input={input} text={quote.source} />
                          </span>
                        )}
                      </figcaption>
                    )}
                  </figure>
                </li>
              );
            })}
          </ul>
        )}
      </>
    );
  },
});
