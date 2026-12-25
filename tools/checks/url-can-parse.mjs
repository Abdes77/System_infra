// Fails on a call of `URL.canParse` in apps/**, packages/** and tools/**: once the engine has
// optimised the call (Node 22, after some thousand), it answers false for a host with a letter such
// as the one in `müller.de`. Ask `parseUrl` of @erp/egress, or `new URL` in a try where a package
// may not import it. Not seen: the function under another name.
import { codeExtensions, finish, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
const files = sourceFiles(root, {
  extensions: codeExtensions,
  folders: ['apps', 'packages', 'tools'],
  // The violations the selftest runs this check against.
  skip: (rel) => rel === 'tools/checks/fixtures',
});
const errors = [];
for (const rel of files) {
  const text = read(root, rel);
  for (const m of text.matchAll(/\bURL\s*(?:\?\.|\.)\s*canParse\s*(?:\?\.\s*)?\(/g)) {
    errors.push(`${rel}:${lineOf(text, m.index)}: URL.canParse; use parseUrl of @erp/egress`);
  }
}
finish('url-can-parse', errors, `${files.length} files`);
