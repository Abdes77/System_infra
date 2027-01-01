// The ground of the inbox and the meetings (TUI17S02b): when the runtime offers its members `inbox`
// and `meetings` and what they say about the member, that they stay the same object from render to
// render, and what the three blocks show before their data layers exist.
import { type InboxAccess, type MeetingsAccess, useInbox, useMeetings } from '@erp/blocks';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inboxPrefix, ME_KEY, meetingsPrefix } from '../../src/data/keys.ts';
import type { RuntimeApi } from '../../src/index.ts';
import { fakeApi, flush, type Mounted, meOf, mountRuntime } from '../data/helpers.tsx';
import { type Access, i18n, type MountedBlock, mountBlock } from '../mount-block.tsx';

// The data layers are loaded when a block first uses one (`data/inbox.ts`, `data/meetings.ts`), which
// takes the machine's time and not the test's clock: they are here before the first test begins.
await import('../../src/data/inbox/access.ts');
await import('../../src/data/meetings/access.ts');

const CLIENT = { inbox: {}, schedule: {}, files: {} };
const ALL = ['core', 'inbox.core', 'inbox.ai.reply', 'files.attachments', 'schedule.core'];
// Taken before a test fakes the timers, which puts another `Intl` in place over this one.
const ZONES = Intl.DateTimeFormat.prototype;
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** A client with the given namespaces, whose `me` has the features and the grants. */
function apiOf(
  namespaces: Record<string, unknown>,
  features: readonly string[],
  grants: Record<string, boolean> = {},
): RuntimeApi {
  const get = async () => ({ ...meOf(), features: [...features], grants });
  return { ...fakeApi().api, ...namespaces, me: { get } } as unknown as RuntimeApi;
}

describe('the members `inbox` and `meetings` of the runtime', () => {
  let mounted: Mounted | undefined;
  let inbox: InboxAccess | null | undefined;
  let meetings: MeetingsAccess | null | undefined;
  let renders = 0;
  function Members() {
    inbox = useInbox();
    meetings = useMeetings();
    renders++;
    return null;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    inbox = undefined;
    meetings = undefined;
    renders = 0;
  });
  afterEach(async () => {
    await mounted?.unmount();
    mounted = undefined;
    vi.useRealTimers();
  });
  const mount = async (api: RuntimeApi) => {
    mounted = await mountRuntime(api, <Members />);
    return mounted;
  };
  const AI = ['takeOver', 'release', 'approveDraft', 'discardDraft'] as const;
  const FILES = ['useFiles', 'fileLink'] as const;
  const offered = (...names: (keyof InboxAccess)[]) =>
    names.filter((name) => inbox && name in inbox);
  const without = (...keys: string[]) => ALL.filter((key) => !keys.includes(key));

  it('are there with their feature and the client’s namespace', async () => {
    await mount(apiOf(CLIENT, ALL, { customize: true }));
    expect(inbox).toMatchObject({ ai: true, files: true, mayCustomize: true });
    expect(meetings).toMatchObject({ timeZoneOfMember: ZONE, mayCustomize: true });
    expect(Object.keys(meetings ?? {}).sort()).toEqual([
      'book',
      'cancel',
      'mayCustomize',
      'timeZoneOfMember',
      'useBooking',
      'useForm',
      'useFreeTimes',
      'useUpcoming',
    ]);
  });

  it('are absent without their feature, each on its own', async () => {
    await mount(apiOf(CLIENT, without('inbox.core')));
    expect(inbox).toBeNull();
    expect(meetings).not.toBeNull();
    await mounted?.unmount();
    await mount(apiOf(CLIENT, without('schedule.core')));
    expect(inbox).not.toBeNull();
    expect(meetings).toBeNull();
  });

  it('are absent without the client’s namespace, each on its own', async () => {
    await mount(apiOf({ schedule: {}, files: {} }, ALL));
    expect(inbox).toBeNull();
    expect(meetings).not.toBeNull();
    await mounted?.unmount();
    await mount(apiOf({ inbox: {}, files: {} }, ALL));
    expect(inbox).not.toBeNull();
    expect(meetings).toBeNull();
  });

  it('`ai` follows the feature `inbox.ai.reply`', async () => {
    await mount(apiOf(CLIENT, ALL));
    expect(offered(...AI, ...FILES)).toEqual([...AI, ...FILES]);
    await mounted?.unmount();
    await mount(apiOf(CLIENT, without('inbox.ai.reply')));
    expect(inbox).toMatchObject({ ai: false, files: true });
    // Its calls are absent, not refused.
    expect(offered(...AI, ...FILES)).toEqual(FILES);
  });

  it('`files` follows the feature `files.attachments` and the client’s `files`', async () => {
    await mount(apiOf(CLIENT, without('files.attachments')));
    expect(inbox).toMatchObject({ ai: true, files: false });
    expect(offered(...AI, ...FILES)).toEqual(AI);
    await mounted?.unmount();
    await mount(apiOf({ inbox: {}, schedule: {} }, ALL));
    expect(inbox).toMatchObject({ ai: true, files: false });
  });

  it('`mayCustomize` is true only for the grant `customize`', async () => {
    const others: Record<string, boolean>[] = [{}, { customize: false }, { manageUsers: true }];
    for (const grants of others) {
      await mount(apiOf(CLIENT, ALL, grants));
      expect(inbox?.mayCustomize).toBe(false);
      expect(meetings?.mayCustomize).toBe(false);
      await mounted?.unmount();
    }
    mounted = undefined;
  });

  it('follow a new answer of `me`', async () => {
    let features = ALL;
    let grants: Record<string, boolean> = {};
    const api = {
      ...fakeApi().api,
      ...CLIENT,
      me: { get: async () => ({ ...meOf(), features, grants }) },
    } as unknown as RuntimeApi;
    const { client } = await mount(api);
    expect(inbox).toMatchObject({ ai: true, files: true, mayCustomize: false });
    features = without('inbox.ai.reply', 'schedule.core');
    grants = { customize: true };
    await act(async () => {
      await client.refetchQueries({ queryKey: ME_KEY });
    });
    await flush();
    expect(inbox).toMatchObject({ ai: false, files: true, mayCustomize: true });
    expect(meetings).toBeNull();
  });

  // One member alone each time: a change of the other would renew the runtime for both.
  it.each(['inbox.core', 'schedule.core'])(
    'follow a new grant while the features stay as they are (%s)',
    async (feature) => {
      let grants: Record<string, boolean> = {};
      const api = {
        ...fakeApi().api,
        ...CLIENT,
        me: { get: async () => ({ ...meOf(), features: ['core', feature], grants }) },
      } as unknown as RuntimeApi;
      const { client } = await mount(api);
      expect([inbox, meetings].filter(Boolean)).toHaveLength(1);
      for (const customize of [true, false]) {
        grants = { customize };
        await act(async () => {
          await client.refetchQueries({ queryKey: ME_KEY });
        });
        await flush();
        expect((inbox ?? meetings)?.mayCustomize).toBe(customize);
      }
    },
  );

  it('`timeZoneOfMember` is the zone of the browser, and UTC when it names none', async () => {
    // The machine's own zone may be UTC, which would prove nothing.
    const real = ZONES.resolvedOptions;
    let timeZone = 'America/New_York';
    const spy = vi.spyOn(ZONES, 'resolvedOptions').mockImplementation(function (
      this: Intl.DateTimeFormat,
    ) {
      return { ...real.call(this), timeZone };
    });
    try {
      await mount(apiOf(CLIENT, ALL));
      expect(meetings?.timeZoneOfMember).toBe('America/New_York');
      await mounted?.unmount();
      timeZone = '';
      await mount(apiOf(CLIENT, ALL));
      expect(meetings?.timeZoneOfMember).toBe('UTC');
    } finally {
      spy.mockRestore();
    }
  });

  it('stay the same object over a render, with a client that answers each read anew', async () => {
    // An oRPC client gives a new proxy for every property read.
    const base = apiOf({}, ALL) as unknown as Record<string, unknown>;
    const api = new Proxy(base, {
      get: (target, key) => (key in CLIENT ? {} : Reflect.get(target, key)),
    }) as unknown as RuntimeApi;
    expect(api.inbox).not.toBe(api.inbox);
    let name = 'T';
    base.me = { get: async () => ({ ...meOf(), features: [...ALL], tenant: { id: 't1', name } }) };
    const { client } = await mount(api);
    const first = { inbox, meetings, renders };
    expect(first.inbox).toBeTruthy();
    // A changed `me` renders the provider again; nothing the members hang on has changed.
    name = 'Renamed';
    await act(async () => {
      await client.refetchQueries({ queryKey: ME_KEY });
    });
    await flush();
    expect(client.getQueryData(ME_KEY)).toMatchObject({ tenant: { name: 'Renamed' } });
    expect(inbox).toBe(first.inbox);
    expect(meetings).toBe(first.meetings);
  });
});

describe('the query keys', () => {
  it('have the tenant second, where the feed’s `all` looks, and are not under `records`', () => {
    expect(inboxPrefix('t1', 'u1')).toEqual(['inbox', 't1', 'u1']);
    expect(meetingsPrefix('t1')).toEqual(['meetings', 't1']);
  });
});

describe('the three blocks before their data layers', () => {
  let block: MountedBlock | undefined;
  afterEach(async () => {
    await block?.unmount();
    block = undefined;
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  });

  const LEAD = '0190a2c4-0000-7000-8000-0000000000a1';
  const unanswered = () => new Promise<never>(() => {});
  const BLOCKS: {
    type: string;
    slot: string;
    ns: string;
    feature: string;
    client: Record<string, unknown>;
    settings: Record<string, unknown>;
    /** What a member may be missing: each alone gives the state `missingFields`. */
    gone: Access[];
    /** A block that says `noRight` for a type the member may not see at all. */
    unseen?: Access;
  }[] = [
    {
      type: 'inboxLeads',
      slot: 'inbox-leads-block',
      ns: 'inbox',
      feature: 'inbox.core',
      // The list is built (TUI17S06): it stays loading while its first read is under way.
      client: { inbox: { leads: { list: () => new Promise(() => {}) } } },
      settings: {},
      gone: [{ lead: false }, { lead: { hide: ['last_message_at'] } }],
    },
    {
      type: 'inboxConversation',
      slot: 'inbox-conversation-block',
      ns: 'inbox',
      feature: 'inbox.core',
      // Built (TUI17S07), so it reads: these calls have not been answered yet.
      client: { inbox: { leads: { timeline: unanswered }, conversations: { list: unanswered } } },
      settings: { leadId: { value: LEAD } },
      gone: [
        { lead: false },
        { inbox_message: false },
        { inbox_conversation: false },
        { inbox_message: { hide: ['body'] } },
        { inbox_conversation: { hide: ['channel'] } },
      ],
    },
    {
      type: 'meetings',
      slot: 'meetings-block',
      ns: 'meetings',
      feature: 'schedule.core',
      // Reads that are never answered: the block has its data layer (TUI17S14) and stays loading.
      client: {
        schedule: { slots: unanswered, bookings: { upcoming: unanswered } },
      },
      settings: {},
      gone: [{ schedule_booking: { hide: ['ends_at'] } }],
      unseen: { schedule_booking: false },
    },
  ];

  describe.each(BLOCKS)('$type', ({ type, slot, ns, feature, client, settings, gone, unseen }) => {
    const mount = async (
      over: { client?: Record<string, unknown>; features?: string[]; access?: Access } = {},
    ) => {
      await block?.unmount();
      block = await mountBlock({
        type,
        settings,
        api: { ...fakeApi().api, ...(over.client ?? client) } as unknown as RuntimeApi,
        features: over.features ?? ['core', feature],
        ...(over.access ? { access: over.access } : {}),
      });
      return block.host;
    };
    const shown = (host: HTMLElement) => {
      const section = host.querySelector(`[data-slot="${slot}"]`);
      // The block, or the one part of it that is loading.
      expect(host.querySelectorAll('[role="status"]')).toHaveLength(1);
      expect(section?.closest('[role="status"]') ?? section?.querySelector('[role="status"]')).toBe(
        host.querySelector('[role="status"]'),
      );
      return { state: section?.getAttribute('data-state'), text: section?.textContent };
    };

    it('draws nothing without its feature', async () => {
      expect((await mount({ features: ['core'] })).textContent).toBe('');
    });

    it('says that it is not available when the client cannot call it', async () => {
      const text = i18n.t(`${ns}:unavailable`);
      expect(text).toMatch(/not available/);
      expect(shown(await mount({ client: {} }))).toEqual({ state: 'unavailable', text });
    });

    it('says one sentence when a type or a field it needs is not there', async () => {
      const text = i18n.t(`${ns}:missingFields`);
      expect(text).toContain('You may not see it, or it was changed');
      for (const access of gone) {
        const host = await mount({ access });
        expect(shown(host), JSON.stringify(access)).toEqual({ state: 'missingFields', text });
      }
      if (unseen) {
        const host = await mount({ access: unseen });
        expect(shown(host)).toEqual({ state: 'noRight', text: i18n.t(`${ns}:noRight`) });
      }
    });

    it('says that it is loading when everything is there, in the user’s language', async () => {
      const host = await mount();
      expect(shown(host)).toEqual({ state: 'loading', text: i18n.t(`${ns}:loading`) });
      const english = shown(host).text;
      await act(async () => {
        await i18n.changeLanguage('ar-XB');
      });
      expect(shown(host).text).toMatch(/^⟦.+⟧$/);
      expect(shown(host).text).not.toBe(english);
    });
  });
});
