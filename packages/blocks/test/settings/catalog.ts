// The real English catalog and the i18n instance the tests draw with.
import { readFileSync } from 'node:fs';

export { i18n } from '../contract/helpers.tsx';
export const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
