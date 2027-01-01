// The opening of a page: what the company does, and the one thing to do next.
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import {
  actionField,
  imageField,
  type SiteAction,
  type SiteImage,
  textField,
} from '../../fields.ts';
import { definePart } from '../../part.ts';
import { Action, Picture, SectionTitle, shownText, T } from '../../render/kit.tsx';
import { css } from './style.ts';

export type HeroContent = {
  title: Text;
  intro: Text | null;
  action: SiteAction | null;
  secondAction: SiteAction | null;
  picture: SiteImage | null;
};

export const hero = definePart<HeroContent>({
  key: 'hero',
  feature: null,
  entitlement: null,
  // `plain` shows no picture; `split` has it beside the words, `panel` behind the edge of theirs.
  variants: ['plain', 'split', 'panel'],
  schema: z.strictObject({
    title: textField(120),
    intro: textField(300).nullable(),
    action: actionField().nullable(),
    secondAction: actionField().nullable(),
    picture: imageField().nullable(),
  }),
  data: [],
  script: null,
  css,
  render({ content, variant, ...input }) {
    const words = (
      <div className={variant === 'panel' ? 'words on-surface' : 'words'}>
        <SectionTitle input={input} text={content.title} />
        {shownText(input, content.intro) && (
          <p className="lead">
            <T input={input} text={content.intro} />
          </p>
        )}
        <div className="actions">
          <Action input={input} action={content.action} />
          <Action input={input} action={content.secondAction} look="quiet" />
        </div>
      </div>
    );
    if (variant === 'plain' || content.picture === null) return words;
    const picture = <Picture input={input} picture={content.picture} sizes="half" first />;
    return (
      <div className="pictured">
        {variant === 'panel' && picture}
        {words}
        {variant === 'split' && picture}
      </div>
    );
  },
});
