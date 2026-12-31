// A group file the index does not import: its row counts for nothing.
import { allRules } from './index.ts';

allRules().set('missing.unimported', { class: 'read', about: 'Reads.', grounds: 'none' });
