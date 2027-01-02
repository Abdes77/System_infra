// What the platform sells, on the owner's own site. The document holds the words around it, the
// order and the label of the link; every name, price and number is what the loader `plans.current`
// gives at this moment. The address of signup is made by the server.
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { keyField, textField } from '../../fields.ts';
import { definePart } from '../../part.ts';
import { SectionTitle, shownText, T } from '../../render/kit.tsx';
import { Plan, SignupLink } from './card.tsx';
import { currentPlans } from './current.ts';
import { css } from './style.ts';

export type PlansContent = {
  title: Text;
  text: Text | null;
  /** The plans in their order, each with the code of an offer if wanted. None: every public plan. */
  items: { plan: string; offer: string | null }[];
  /** The label of every link to signup. */
  action: Text;
  note: Text | null;
};

export const plans = definePart<PlansContent>({
  key: 'plans',
  feature: 'sites.plans',
  // The plans are those of the platform, so only the company that owns it may show them.
  entitlement: 'staff',
  variants: ['cards', 'list'],
  schema: z.strictObject({
    title: textField(120),
    text: textField(400).nullable(),
    items: z.array(z.strictObject({ plan: keyField(), offer: keyField().nullable() })).max(12),
    action: textField(60),
    note: textField(400).nullable(),
  }),
  data: ['plans.current'],
  script: null,
  css,
  render({ content, variant, data, ...input }) {
    // The loader has read `items`: what it gives is in their order.
    const cards = currentPlans(data);
    return (
      <>
        <SectionTitle input={input} text={content.title} />
        {shownText(input, content.text) && (
          <p className="lead">
            <T input={input} text={content.text} />
          </p>
        )}
        {cards.length === 0 ? (
          <SignupLink input={input} label={content.action} href={input.base.signup(null)} />
        ) : (
          <ul className="items">
            {cards.map((card, at) => (
              <Plan
                key={at}
                input={input}
                card={card}
                at={at}
                look={variant === 'cards' ? 'item on-surface' : 'item'}
                label={content.action}
              />
            ))}
          </ul>
        )}
        {shownText(input, content.note) && (
          <p className="note">
            <T input={input} text={content.note} />
          </p>
        )}
      </>
    );
  },
});
