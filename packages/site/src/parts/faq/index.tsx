// What people ask, and the answers: all open, or each behind its question.
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { markdownField, textField } from '../../fields.ts';
import { definePart } from '../../part.ts';
import { Markdown, SectionTitle, shownText, T } from '../../render/kit.tsx';
import { css } from './style.ts';

export type FaqContent = { title: Text; items: { question: Text; answer: Text }[] };

export const faq = definePart<FaqContent>({
  key: 'faq',
  feature: null,
  entitlement: null,
  // `folded` is `details`, which opens without script.
  variants: ['open', 'folded'],
  schema: z.strictObject({
    title: textField(120),
    items: z
      .array(z.strictObject({ question: textField(200), answer: markdownField(1_500) }))
      .min(1)
      .max(40),
  }),
  data: [],
  script: null,
  css,
  render({ content, variant, ...input }) {
    return (
      <>
        <SectionTitle input={input} text={content.title} />
        <div className="items">
          {content.items.map((item, at) => {
            // Without a question there is nothing to open, without an answer nothing to see.
            const question = shownText(input, item.question) && (
              <h3>
                <T input={input} text={item.question} />
              </h3>
            );
            const answer = shownText(input, item.answer) && (
              <Markdown input={input} text={item.answer} under={3} />
            );
            if (!question && !answer) return null;
            return variant === 'folded' && question && answer ? (
              <details key={at} className="item">
                <summary>{question}</summary>
                {answer}
              </details>
            ) : (
              <div key={at} className="item">
                {question}
                {answer}
              </div>
            );
          })}
        </div>
      </>
    );
  },
});
