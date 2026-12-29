// The one thing to do now, said again further down the page.
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { actionField, type SiteAction, textField } from '../../fields.ts';
import { definePart } from '../../part.ts';
import { Action, SectionTitle, shownText, T } from '../../render/kit.tsx';
import { css } from './style.ts';

export type CtaContent = {
  title: Text;
  text: Text | null;
  action: SiteAction;
  secondAction: SiteAction | null;
};

// `band` stands on the main colour, `box` on the surface, `plain` on the page.
const AREAS = new Map([
  ['band', 'words on-main'],
  ['box', 'words on-surface'],
]);

export const cta = definePart<CtaContent>({
  key: 'cta',
  feature: null,
  entitlement: null,
  variants: ['band', 'box', 'plain'],
  schema: z.strictObject({
    title: textField(120),
    text: textField(300).nullable(),
    action: actionField(),
    secondAction: actionField().nullable(),
  }),
  data: [],
  script: null,
  css,
  render({ content, variant, ...input }) {
    return (
      <div className={AREAS.get(variant) ?? 'words'}>
        <SectionTitle input={input} text={content.title} />
        {shownText(input, content.text) && (
          <p className="lead">
            <T input={input} text={content.text} />
          </p>
        )}
        <div className="actions">
          <Action
            input={input}
            action={content.action}
            look={variant === 'band' ? 'band' : 'main'}
          />
          <Action input={input} action={content.secondAction} look="quiet" />
        </div>
      </div>
    );
  },
});
