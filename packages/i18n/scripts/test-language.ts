import { readFileSync, writeFileSync } from 'node:fs';
import { type Catalog, renderTestLanguage } from '../src/test-language.ts';

const root = new URL('../locales/', import.meta.url);
const en = JSON.parse(readFileSync(new URL('en.json', root), 'utf8')) as Catalog;
writeFileSync(new URL('ar-XB.json', root), renderTestLanguage(en));
