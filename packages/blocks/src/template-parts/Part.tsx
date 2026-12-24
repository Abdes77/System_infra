// An inner print block on the builder's canvas: one labelled line, and under it the columns of
// `print.columns`, so that the blocks in them can be seen and reached. The server alone prints.
import { useTranslation } from '@erp/i18n';
import type { ComponentType } from 'react';
import type { BlockProps } from '../contract.ts';
import { usePageScope } from '../hooks.ts';
import { summary } from './summary.ts';

/** The component of one of the types of `registerTemplateParts`. */
// biome-ignore lint/suspicious/noExplicitAny: one component for the settings of every part
export function partOf(type: string): ComponentType<BlockProps<any>> {
  return function TemplatePart({ id, settings, slots }) {
    const { i18n } = useTranslation(['print', 'builder']);
    const { recordTypes } = usePageScope();
    const widths: number[] = type === 'print.columns' ? settings.widths : [];
    return (
      <div data-slot="template-part" data-block-id={id} className="flex flex-col gap-2">
        <p className="rounded-lg border bg-card px-3 py-2 text-sm wrap-anywhere">
          {summary(type, settings, recordTypes, i18n.language)}
        </p>
        {widths.length === 0 ? null : (
          <div className="flex gap-3 max-sm:flex-col">
            {widths.map((width, index) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: the columns are their places
                key={index}
                className="min-w-0"
                style={{ flex: `${width} 1 0` }}
              >
                {slots?.[`c${index + 1}`]}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };
}
