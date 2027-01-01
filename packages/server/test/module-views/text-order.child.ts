// Run by list.test.ts in a process of another language: how texts are ordered there.
import { compareText, TEXT_COLLATOR } from '../../src/module-views/text-order.ts';

const letters = process.argv.slice(2);
console.log(
  JSON.stringify({
    process: new Intl.Collator().resolvedOptions().locale,
    own: [...letters].sort(new Intl.Collator().compare),
    locale: TEXT_COLLATOR.resolvedOptions().locale,
    sorted: [...letters].sort(compareText),
  }),
);
