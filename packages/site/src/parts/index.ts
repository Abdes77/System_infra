// Every part a document can name: one line a part, in the order of its key.
import type { PartDef } from '../part.ts';
import { area } from './area/index.tsx';
import { booking } from './booking/index.tsx';
import { contact } from './contact/index.tsx';
import { cta } from './cta/index.tsx';
import { faq } from './faq/index.tsx';
import { form } from './form/index.tsx';
import { gallery } from './gallery/index.tsx';
import { hero } from './hero/index.tsx';
import { hours } from './hours/index.tsx';
import { legal } from './legal/index.tsx';
import { quotes } from './quotes/index.tsx';
import { services } from './services/index.tsx';
import { team } from './team/index.tsx';
import { text } from './text/index.tsx';

export const PARTS: readonly PartDef<unknown>[] = [
  area,
  booking,
  contact,
  cta,
  faq,
  form,
  gallery,
  hero,
  hours,
  legal,
  quotes,
  services,
  team,
  text,
];
