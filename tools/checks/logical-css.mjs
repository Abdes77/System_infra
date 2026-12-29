// Fails on physical-direction class names and CSS properties in apps/** and packages/**.
// Use ms-, me-, ps-, pe-, start-, end-, text-start, text-end (ARCHITECTURE section 2).
import { codeExtensions, finish, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
// A class token starts after whitespace, a quote, a backtick, ":" (variant), "!" or "-" (negative).
const start = '(?<![\\w/.-])';
const classRules = [
  { name: 'ml-/mr-/pl-/pr-', re: new RegExp(`${start}-?[mp][lr]-[\\w\\[]`, 'g') },
  { name: 'left-/right-', re: new RegExp(`${start}-?(left|right)-[\\w\\[]`, 'g') },
  { name: 'text-left/text-right', re: new RegExp(`${start}text-(left|right)(?![\\w-])`, 'g') },
  {
    name: 'rounded-l/r',
    re: new RegExp(`${start}rounded-(l|r|tl|tr|bl|br)(?=-|\\s|['"\`]|$)`, 'g'),
  },
  { name: 'border-l/r', re: new RegExp(`${start}border-(l|r)(?=-|\\s|['"\`]|$)`, 'g') },
];
const jsProps = [
  {
    name: 'marginLeft/marginRight/paddingLeft/paddingRight',
    re: /\b(margin|padding)(Left|Right)\b/g,
  },
  { name: 'borderLeft/borderRight', re: /\bborder(Left|Right)(Width|Color|Style)?\b/g },
  { name: 'border*Radius corner', re: /\bborder(Top|Bottom)(Left|Right)Radius\b/g },
  { name: 'textAlign left/right', re: /\btextAlign\s*:\s*['"](left|right)['"]/g },
  { name: 'float/clear left/right', re: /\b(float|clear)\s*:\s*['"](left|right)['"]/g },
];
// `left`/`right` properties are matched where the line is clearly a style.
const styleLine = /\b(left|right)\s*:/g;
const cssProps = [
  { name: 'margin/padding-left/right', re: /(?<![\w-])(margin|padding)-(left|right)\b/g },
  { name: 'border-left/right', re: /(?<![\w-])border-(left|right)(-[a-z]+)?\s*:/g },
  { name: 'border-*-radius corner', re: /(?<![\w-])border-(top|bottom)-(left|right)-radius\b/g },
  { name: 'left/right property', re: /(?<![\w-])(left|right)\s*:/g },
  { name: 'text-align left/right', re: /text-align\s*:\s*(left|right)\b/g },
  { name: 'float/clear left/right', re: /(?<![\w-])(float|clear)\s*:\s*(left|right)\b/g },
];

const errors = [];
const files = sourceFiles(root, {
  extensions: [...codeExtensions, '.css', '.html', '.scss', '.mdx'],
});
for (const rel of files) {
  const text = read(root, rel);
  const isStyleFile = /\.(css|scss|html)$/.test(rel);
  // @erp/print writes CSS for printed pages inside TypeScript strings, and @erp/site the style
  // sheet of a website: their sources are held to the CSS-property rules too (the style-file rules
  // and the JS ones both apply).
  const isCssInCode = /^packages\/(print|site)\/src\//.test(rel);
  const rules = [
    ...classRules,
    ...(isStyleFile || isCssInCode ? cssProps : []),
    ...(isStyleFile ? [] : jsProps),
  ];
  for (const r of rules) {
    for (const m of text.matchAll(r.re)) errors.push(`${rel}:${lineOf(text, m.index)}: ${r.name}`);
  }
  if (!isStyleFile && !isCssInCode) {
    for (const m of text.matchAll(styleLine)) {
      const lineStart = text.lastIndexOf('\n', m.index) + 1;
      const line = text.slice(lineStart, text.indexOf('\n', m.index) + 1 || text.length);
      if (/style|css/i.test(line))
        errors.push(`${rel}:${lineOf(text, m.index)}: left/right property`);
    }
  }
}
finish('logical-css', errors, `${files.length} files`);
