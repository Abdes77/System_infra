// The style sheet of a site: the variables of its design, the base every page needs, then the
// constant `css` of every part. The writer of a design is an attacker: of the design only colours of
// the pattern and names of closed lists are read, everything else becomes a default.
//
// What the CSS of a part may use:
// - colours: `var(--<role>)` for each of `SITE_COLOR_ROLES`, only in the pairs of
//   `SITE_COLOR_PAIRS`; `--anchor`, `--ring` and `--edge` (links, focus ring, borders) follow the
//   area they stand in;
// - an area in another colour has the class `on-main`, `on-accent` or `on-surface`, which sets its
//   background, its text and those three;
// - `--space` (the unit of all distances), `--radius`, `--gutter`, `--wide` (longest line of a page).
import { contrast, designFrom, weakPairs } from './colors.ts';
import { SITE_COLOR_ROLES, type SiteColorRole, type SiteColors, type SiteDesign } from './doc.ts';
import { COLOR_PATTERN } from './limits.ts';
import type { PartDef } from './part.ts';
import { PARTS } from './parts/index.ts';
import { member } from './render/clean.ts';

/** The fonts of a style sheet: the name beside it, and the file in the repository. */
export const SITE_FONTS: readonly { file: string; source: string }[] = [
  {
    file: 'fonts/alexandria-arabic-wght.woff2',
    source: 'packages/ui/src/fonts/alexandria-arabic-wght.woff2',
  },
  { file: 'fonts/manrope-wght.woff2', source: 'packages/ui/src/fonts/manrope-wght.woff2' },
];

const SYSTEM =
  'system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans","Noto Sans Arabic",sans-serif';

// The two faces as in packages/ui/src/styles.css.
const MANROPE = `@font-face{font-family:Manrope;font-style:normal;font-weight:400 800;font-display:swap;
src:url("fonts/manrope-wght.woff2") format("woff2")}`;
const ALEXANDRIA = `@font-face{font-family:Alexandria;font-style:normal;font-weight:400 700;font-display:swap;
src:url("fonts/alexandria-arabic-wght.woff2") format("woff2");
unicode-range:U+0600-06FF,U+0750-077F,U+08A0-08FF,U+200C-200F,U+FB50-FDFF,U+FE70-FEFF}`;

const FONTS = new Map<unknown, { faces: string; family: string }>([
  ['system', { faces: '', family: SYSTEM }],
  ['manrope', { faces: MANROPE, family: `Manrope,${SYSTEM}` }],
  ['alexandria', { faces: ALEXANDRIA + MANROPE, family: `Alexandria,Manrope,${SYSTEM}` }],
]);
const RADII = new Map<unknown, string>([
  ['none', '0'],
  ['small', '.375rem'],
  ['large', '1rem'],
]);
const SPACES = new Map<unknown, string>([
  ['normal', '1rem'],
  ['airy', '1.375rem'],
]);

// Marks of a letter are drawn outside its line. So that no text of the document can cover what the
// server adds to the footer, the footer lies above the page, and the texts of the document in it and
// in the header end at their own edge. A section too shows nothing above and below itself, so that
// none is drawn over the legal details; `clip-path` keeps the rings of the focus and the sides.
//
// The headings of a page from right to left have higher lines: Arabic letters with their marks reach
// further up and down than Latin ones, and two lines would touch.
//
// The question on visits (`visits`, render/consent.tsx) lies over the lower edge of the window and, at
// the end of the page, above the footer, which it never covers; what gets the focus in the page is
// scrolled out from under it. Only there: room kept at the edge of the window itself would push the
// page on with each step of the focus inside the question. Its three buttons are as wide as each
// other; on one line, what "Choose" opens reaches back under the other two. It has no `display`, or
// `hidden` would not hide it.
const BASE = `
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--page);color:var(--text);font-family:var(--font);font-size:1.0625rem;
line-height:1.6;overflow-wrap:anywhere}
h1,h2,h3,h4,h5,h6,p,ul,ol,dl,dd,figure,blockquote{margin:0}
h1,h2,h3,h4,h5,h6{line-height:1.2;font-weight:700;text-wrap:balance}
[dir=rtl] :is(h1,h2,h3,h4,h5,h6){line-height:1.45}
h1{font-size:clamp(1.875rem,1.35rem + 2.4vw,3rem)}
h2{font-size:clamp(1.5rem,1.25rem + 1.2vw,2.125rem)}
h3{font-size:1.25rem}
h4,h5,h6{font-size:1.0625rem}
img{display:block;max-inline-size:100%;block-size:auto}
a{color:var(--anchor);text-underline-offset:.2em}
:focus-visible{outline:3px solid var(--ring);outline-offset:3px}
.on-main{--anchor:var(--onMain);--ring:var(--onMain);--edge:var(--onMain);
background:var(--main);color:var(--onMain)}
.on-accent{--anchor:var(--onAccent);--ring:var(--onAccent);--edge:var(--onAccent);
background:var(--accent);color:var(--onAccent)}
.on-surface{--anchor:var(--link);--ring:var(--focus);--edge:var(--line);
background:var(--surface);color:var(--text)}
.skip{position:absolute;z-index:3;inset-inline-start:.5rem;inset-block-start:-10rem;
display:inline-flex;align-items:center;min-block-size:44px;padding-inline:1rem;
background:var(--page);border-radius:var(--radius)}
.skip:focus{inset-block-start:.5rem}
.site-header{position:relative;z-index:2;background:var(--page);border-block-end:1px solid var(--line)}
.site-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;
gap:.25rem calc(var(--space)*1.5);max-inline-size:calc(var(--wide) + 2*var(--gutter));
margin-inline:auto;padding:.5rem var(--gutter)}
.site-name{display:inline-flex;align-items:center;min-block-size:44px;min-inline-size:44px;
color:var(--text);font-size:1.25rem;font-weight:700;line-height:1.25;text-decoration:none}
.site-name,.links a,.site-company{overflow:hidden}
.links{display:flex;flex-wrap:wrap;gap:0 var(--space);padding:0;list-style:none}
.links a{display:inline-flex;align-items:center;min-block-size:44px;min-inline-size:44px;
color:var(--text);text-decoration:none}
.links a:hover,.links [aria-current]{text-decoration:underline;text-decoration-thickness:2px}
.menu-wide{display:none}
.menu-narrow summary{display:inline-flex;align-items:center;justify-content:center;
min-block-size:44px;min-inline-size:44px;padding-inline:1rem;border:1px solid var(--line);
border-radius:var(--radius);font-weight:600;cursor:pointer}
.menu-narrow .links{position:absolute;inset-inline:0;inset-block-start:100%;flex-direction:column;
padding:.5rem var(--gutter);background:var(--surface);border-block-end:1px solid var(--line)}
.part{padding-block:calc(var(--space)*3);
padding-inline:max(var(--gutter),calc((100% - var(--wide))/2))}
.part{clip-path:inset(0 -100vmax)}
.part>*+*{margin-block-start:var(--space)}
.page-title{padding-block-end:0;clip-path:inset(0 -100vmax -1rem)}
.prose>*+*{margin-block-start:var(--space)}
.prose>*{max-inline-size:44rem}
.prose ul,.prose ol{padding-inline-start:1.5rem}
.prose li+li{margin-block-start:.25rem}
.picture{inline-size:100%;border-radius:var(--radius)}
.action{display:inline-flex;align-items:center;justify-content:center;min-block-size:44px;
min-inline-size:44px;padding:.625rem 1.25rem;border:2px solid var(--main);
border-radius:var(--radius);background:var(--main);color:var(--onMain);font-weight:600;
line-height:1.25;text-align:center;text-decoration:none}
.action:hover{text-decoration:underline}
.action-quiet{background:var(--page);border-color:var(--line);color:var(--link)}
.action-band{background:var(--onMain);border-color:var(--onMain);color:var(--main)}
.on-accent .action-band{background:var(--onAccent);border-color:var(--onAccent);color:var(--accent)}
.site-footer{position:relative;z-index:1;display:grid;gap:var(--space);
padding-block:calc(var(--space)*2);background:var(--page);
padding-inline:max(var(--gutter),calc((100% - var(--wide))/2));border-block-start:1px solid var(--line)}
.visits{position:sticky;z-index:2;inset-block-end:0;max-block-size:75vh;overflow:auto;
padding-block:var(--space);padding-inline:max(var(--gutter),calc((100% - var(--wide))/2));
border-block-start:2px solid var(--line)}
body:has(>.visits:not([hidden])) :is(.site-header,main) *{scroll-margin-block-end:75vh}
.visits h2{font-size:1.25rem}
.visits>*+*,.visits-form>*+*,.visits-page>form>*+*{margin-block-start:.5rem}
.visits p{max-inline-size:60rem;font-size:.9375rem;line-height:1.4}
.visits-page p{max-inline-size:44rem}
.visits-buttons{display:grid;align-items:start;gap:.5rem;max-inline-size:30rem}
.visits-buttons>form{display:contents}
:is(.visits,.visits-page) .action{padding-inline:.25rem;font-family:inherit;font-size:1rem;
cursor:pointer}
.visits-buttons summary{display:flex;list-style:none}
.visits-buttons summary::-webkit-details-marker{display:none}
.visits-choice label{display:flex;align-items:center;gap:.75rem;min-block-size:44px}
.visits-choice input{flex:none;inline-size:1.5rem;block-size:1.5rem;margin:0}
.visits-choice .action,.visits-page>form .action{padding-inline:1.25rem}
@media (min-width:20rem){
.visits-buttons{grid-template-columns:repeat(3,minmax(0,1fr))}
.visits-choice{inline-size:calc(300% + 1rem);margin-inline-start:calc(-200% - 1rem)}
}
@media (min-width:48rem){
.menu-wide{display:flex}
.menu-narrow{display:none}
.part{padding-block:calc(var(--space)*4)}
.page-title{padding-block-end:0}
}
@media (prefers-reduced-motion:reduce){
*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;
transition-duration:.01ms!important;scroll-behavior:auto!important}
}`;

const HEADERS = new Map<unknown, string>([
  ['bar', ''],
  [
    'center',
    '.site-bar{flex-direction:column;text-align:center}.site-bar .links{justify-content:center}',
  ],
]);

const DEFAULT_COLORS = designFrom({ main: null, accent: null, dark: false });

/**
 * The colours of a design. One that is none becomes the default of its role; when a pair can then not
 * be read, all of them become the defaults, which can: in white on white a page would hide who the
 * company is and what the server adds to the footer.
 */
function colorsOf(value: unknown): SiteColors {
  const colors = Object.fromEntries(
    SITE_COLOR_ROLES.map((role) => {
      const color = member(value, role);
      if (typeof color === 'string' && COLOR_PATTERN.test(color)) return [role, color];
      return [role, DEFAULT_COLORS[role]];
    }),
  ) as Record<SiteColorRole, string>;
  return weakPairs(colors).length > 0 ? DEFAULT_COLORS : colors;
}

/** `siteCss` with other parts than ours, for the tests; not exported by the package. */
export function createSiteCss(parts: readonly PartDef<unknown>[]): (design: SiteDesign) => string {
  const rest = BASE.replaceAll('\n', '');
  const ofParts = parts.map((part) => part.css ?? '').join('');
  return (design) => {
    const colors = colorsOf(member(design, 'colors'));
    const pick = <T>(from: ReadonlyMap<unknown, T>, name: keyof SiteDesign, or: string): T =>
      from.get(member(design, name)) ?? (from.get(or) as T);
    const font = pick(FONTS, 'font', 'system');
    const dark = contrast(colors.page, '#ffffff') > contrast(colors.page, '#000000');
    const root = [
      `color-scheme:${dark ? 'dark' : 'light'}`,
      ...SITE_COLOR_ROLES.map((role) => `--${role}:${colors[role]}`),
      '--anchor:var(--link)',
      '--ring:var(--focus)',
      '--edge:var(--line)',
      `--radius:${pick(RADII, 'radius', 'small')}`,
      `--space:${pick(SPACES, 'density', 'normal')}`,
      '--gutter:1rem',
      '--wide:70rem',
      `--font:${font.family}`,
    ];
    return `${font.faces.replaceAll('\n', '')}:root{${root.join(';')}}${rest}${pick(HEADERS, 'header', 'bar')}${ofParts}`;
  };
}

/**
 * The style sheet of a site, the same bytes for the same design. It names the files of
 * `SITE_FONTS` relative to itself, so the server serves them beside it.
 */
export const siteCss = createSiteCss(PARTS);
