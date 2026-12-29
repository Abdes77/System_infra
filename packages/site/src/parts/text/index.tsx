// A text of the company, with or without a title.
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { imageField, markdownField, type SiteImage, textField } from '../../fields.ts';
import { definePart } from '../../part.ts';
import { Markdown, Picture, SectionTitle, shownText } from '../../render/kit.tsx';
import { css } from './style.ts';

export type TextContent = { title: Text | null; body: Text; picture: SiteImage | null };

export const text = definePart<TextContent>({
  key: 'text',
  feature: null,
  entitlement: null,
  // Only `picture` shows the picture; `highlight` stands on the main colour.
  variants: ['plain', 'picture', 'highlight'],
  schema: z.strictObject({
    title: textField(120).nullable(),
    body: markdownField(5_000),
    picture: imageField().nullable(),
  }),
  data: [],
  script: null,
  css,
  render({ content, variant, ...input }) {
    const titled = shownText(input, content.title) !== null;
    const picture = variant === 'picture' ? content.picture : null;
    const looks = [
      'words',
      ...(variant === 'highlight' ? ['on-main'] : []),
      // With a picture beside them the words have no room for a column of the title.
      ...(titled && picture === null ? ['titled'] : []),
    ];
    const words = (
      <div className={looks.join(' ')}>
        <SectionTitle input={input} text={content.title} />
        <Markdown input={input} text={content.body} under={titled ? input.heading : 1} />
      </div>
    );
    if (picture === null) return words;
    return (
      <div className="pictured">
        {words}
        <Picture input={input} picture={picture} sizes="half" first />
      </div>
    );
  },
});
