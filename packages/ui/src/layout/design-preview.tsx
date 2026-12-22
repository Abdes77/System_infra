import type { CSSProperties } from 'react';
import { cn } from '../lib/utils';

/**
 * A small picture of a design pack (owner's mockups 27 and 28): its sidebar or top bar, a button
 * and a card, drawn with the token classes inside a box that sets the pack's own colour variables.
 * `colors` are the pack's 35 colour tokens of the mode shown (values from the pack's data, never
 * colours of this file), so the picture follows the pack whatever the page around it shows.
 * Decoration only: hidden from assistive technology, the pack's name is the label.
 */
export function DesignPreview({
  colors,
  layout,
  className,
}: {
  colors: Readonly<Record<string, string>>;
  layout: 'sidebar' | 'topbar';
  className?: string;
}) {
  const style = Object.fromEntries(
    Object.entries(colors).map(([token, value]) => [`--${token}`, value]),
  ) as CSSProperties;
  return (
    <div
      data-slot="design-preview"
      data-layout={layout}
      aria-hidden="true"
      style={style}
      className={cn(
        'flex h-24 overflow-hidden rounded-[10px] border border-border bg-background',
        layout === 'topbar' ? 'flex-col' : 'flex-row',
        className,
      )}
    >
      {layout === 'topbar' ? (
        <div className="flex h-[18px] shrink-0 items-center gap-2 border-b border-border bg-card px-2.5">
          <div className="h-[5px] w-[26px] rounded-[3px] bg-foreground" />
          <div className="h-2 w-7 rounded bg-primary" />
          <div className="h-[5px] w-6 rounded-[3px] bg-muted-foreground" />
          <div className="h-[5px] w-6 rounded-[3px] bg-muted-foreground" />
        </div>
      ) : (
        <div className="flex w-[28%] shrink-0 flex-col gap-1.5 border-e border-sidebar-border bg-sidebar px-2 py-2.5">
          <div className="h-1.5 w-3/5 rounded-[3px] bg-sidebar-foreground" />
          <div className="mt-1 h-2.5 rounded bg-sidebar-primary" />
          <div className="h-[5px] w-[70%] rounded-[3px] bg-sidebar-foreground/50" />
          <div className="h-[5px] w-[55%] rounded-[3px] bg-sidebar-foreground/50" />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-2.5">
        <div className="flex items-center justify-between">
          <div className="h-1.5 w-1/3 rounded-[3px] bg-muted-foreground" />
          {layout === 'sidebar' ? <div className="h-2.5 w-[30px] rounded bg-primary" /> : null}
        </div>
        <div className="flex-1 rounded-[5px] border border-border bg-card" />
      </div>
    </div>
  );
}

/** Five colours of a pack side by side (mockup 27): sidebar, primary, ring, signal, background. */
export function DesignSwatches({ colors }: { colors: Readonly<Record<string, string>> }) {
  return (
    <div data-slot="design-swatches" aria-hidden="true" className="flex gap-1.5">
      {(['sidebar', 'primary', 'ring', 'signal', 'background'] as const).map((token) => (
        <div
          key={token}
          data-token={token}
          style={{ [`--${token}`]: colors[token] } as CSSProperties}
          className={cn(
            'size-5 rounded-md ring-1 ring-border ring-inset',
            {
              sidebar: 'bg-sidebar',
              primary: 'bg-primary',
              ring: 'bg-ring',
              signal: 'bg-signal',
              background: 'bg-background',
            }[token],
          )}
        />
      ))}
    </div>
  );
}
