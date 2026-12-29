import { cn } from '../lib/utils';

/**
 * The platform's symbol, shown where a workspace has no logo of its own. It is decoration beside
 * a name: the two large pieces take the text colour around them, the small one the `signal` colour.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      data-slot="brand-mark"
      viewBox="6 14 82 68"
      aria-hidden="true"
      focusable="false"
      className={cn('shrink-0', className)}
    >
      <g strokeWidth="2.4" strokeLinejoin="round">
        <polygon points="8,16 30,16 58,80 36,80" className="fill-current stroke-current" />
        <polygon
          points="53.06,41 75.06,41 61.75,71.43 50.75,46.29"
          className="fill-current stroke-current"
        />
        <polygon points="64,16 86,16 78.125,34 56.125,34" className="fill-signal stroke-signal" />
      </g>
    </svg>
  );
}

/**
 * The platform's lockup: the symbol and the wordmark beside it (BRIEF.md section 4.3: the name in
 * weight 700, letter-spacing -0.035em, the symbol as tall as in the owner's mockup 27, 1.2 times the font size, a gap of about a
 * quarter of its width). `name` is the platform's name from the catalog. Shown where the platform
 * speaks for itself (the staff console); a workspace keeps its own name beside the symbol.
 */
export function BrandWordmark({ name, className }: { name: string; className?: string }) {
  return (
    <span
      data-slot="brand-wordmark"
      className={cn('inline-flex min-w-0 items-center gap-[0.5em]', className)}
    >
      <BrandMark className="h-[1.2em] w-auto" />
      <span className="truncate font-bold tracking-[-0.035em]">{name}</span>
    </span>
  );
}

/**
 * Whose sign-in page this is, above the card of `AuthLayout`: the logo and the name side by side, a
 * long name on several lines, never cut. Without a logo the platform's symbol stands there. Beside
 * a logo that carries the name as its text, the name is not read aloud a second time.
 */
export function AuthBrand({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
  return (
    <span
      data-slot="auth-brand"
      className="inline-flex max-w-full min-w-0 items-center justify-center gap-3"
    >
      {logoUrl ? (
        <img src={logoUrl} alt={name} className="h-10 w-auto max-w-40 shrink-0 object-contain" />
      ) : (
        <BrandMark className="h-10 w-12" />
      )}
      <span
        aria-hidden={logoUrl ? true : undefined}
        className="min-w-0 text-[2.125rem] leading-none font-bold tracking-[-0.035em] text-balance break-words"
      >
        {name}
      </span>
    </span>
  );
}
