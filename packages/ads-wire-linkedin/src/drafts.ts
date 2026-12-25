// Q41.1586: the deletion of a draft. LinkedIn deletes this way only what cannot spend yet: a draft,
// or a creative of a draft. Anything that has run goes through `setStatus` and `removed`.
import { parsing } from './errors.ts';
import { objectPath } from './objects.ts';
import { restRequest } from './request.ts';
import type { WireOperation } from './wire.ts';

export const deleteDraft: WireOperation<
  { kind: 'campaign' | 'ad_group' | 'ad'; id: string },
  { id: string }
> = {
  effect: 'change',
  build: (ctx, { kind, id }) => {
    // `objectPath` throws a TypeError for a kind LinkedIn does not have and for an id of another form.
    return restRequest({
      method: 'DELETE',
      path: objectPath(ctx, kind, id),
      // LinkedIn's page asks for the header for a creative, and for no other kind.
      ...(kind === 'ad' ? { restliMethod: 'DELETE' as const } : {}),
    });
  },
  parse: parsing([204], (_ctx, { id }) => ({ ok: true, value: { id } })),
};
