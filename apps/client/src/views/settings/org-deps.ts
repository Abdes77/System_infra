// What the lazy screens of the organisation that read and write data (`groups.tsx`,
// `member-org.tsx`) get from the shell as one prop: the API client, the TanStack Query hooks and
// two helpers. The shell already holds all of these, so passing them costs nothing; a lazy page
// that imported `api.ts` and TanStack Query itself forced them out of the main chunk into chunks
// of their own and grew the shell past the 1 kB that K6 allows (docs/DECISIONS.md, T12BS06 and
// T12BS07). Data still comes only from `api.*` through TanStack Query.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorCode, meQuery } from '../../api';

export const orgDeps = { api, errorCode, meQuery, useQuery, useMutation, useQueryClient };
export type OrgDeps = typeof orgDeps;
