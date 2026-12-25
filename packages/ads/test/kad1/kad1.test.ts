// @vitest-environment node
// The kept cases and the 500 generated histories (Q41.129 to Q41.131), 125 in each of four parts. In one file: every
// file starts with code that has yet to get quick, and four files took nearly twice the time of one.
import { holdsInPart } from './generated.ts';

for (const part of [0, 1, 2, 3]) holdsInPart(part);
