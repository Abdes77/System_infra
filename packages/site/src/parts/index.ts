// Every part a document can name: one line a part, in the order of its key.
import type { PartDef } from '../part.ts';
import { contact } from './contact/index.tsx';
import { hero } from './hero/index.tsx';
import { hours } from './hours/index.tsx';
import { legal } from './legal/index.tsx';
import { services } from './services/index.tsx';
import { text } from './text/index.tsx';

export const PARTS: readonly PartDef<unknown>[] = [contact, hero, hours, legal, services, text];
