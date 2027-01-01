// What a member is shown follows their own access policy, not only their roles (configuration.md
// §5.5, §5.8, §5.9, §5.11). A role with a condition on the member's colleagues is refused for a member
// of more colleagues than a condition may hold; what only that role shows is then hidden from them in
// the record store, and no part of the configuration may name it: no type, field, view or page,
// published or in a preview. Nobody else's configuration changes, and no attribute is ever in one.
import { buildAccessPolicy, type PolicyUser } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import { effectiveConfig, resolveConfig, rolesOf } from '../src/index.ts';
import { policyShape, withinMember } from '../src/member-policy.ts';
import { resolvePreview, resolveWithin } from '../src/resolve.ts';
import {
  AMOUNT,
  DEAL,
  FEW,
  HELD,
  id,
  input,
  MANY,
  member,
  NAME,
  PAGE,
  TEAM_FIELD,
  TEAM_ONLY,
  VIEW_NAME,
} from './member-policy-support.ts';

const held = rolesOf(effectiveConfig(input), HELD);
const policyOf = (user: PolicyUser) => buildAccessPolicy(held, user);
const forMember = (user: PolicyUser) => resolveWithin(input, HELD, { id: user.id }, policyOf(user));
const text = (x: unknown) => JSON.stringify(x);

describe('the configuration within the policy of a member', () => {
  it('the member of too many colleagues is refused the role that names them (the premise)', () => {
    expect(policyOf(FEW).types[DEAL]?.hidden).toEqual([]);
    expect(policyOf(MANY).types[DEAL]?.hidden).toEqual([AMOUNT]);
    expect(policyOf(MANY).types[TEAM_ONLY]?.read).toEqual({ allow: false });
    // Made from the roles alone, the configuration names both.
    expect(text(resolveConfig(input, HELD, MANY))).toContain(AMOUNT);
  });

  it('names no field, type, view or page part that the policy of the member hides', () => {
    const shown = forMember(MANY);
    expect(shown.recordTypes.map((t) => [t.id, t.fields.map((f) => f.id)])).toEqual([
      [DEAL, [NAME]],
    ]);
    expect(shown.views?.map((v) => v.id)).toEqual([VIEW_NAME]);
    for (const hidden of [AMOUNT, TEAM_ONLY, TEAM_FIELD]) expect(text(shown)).not.toContain(hidden);
    // What the member may see stays.
    expect(shown.pages.map((p) => p.id)).toEqual([PAGE]);
    expect(text(shown.pages)).toContain(NAME);
    expect(shown.heldRoleIds).toEqual(HELD);
  });

  it('is that of the roles for a member whose policy opens as much', () => {
    expect(forMember(FEW)).toEqual(resolveConfig(input, HELD, { id: FEW.id }));
    expect(text(forMember(FEW))).toContain(AMOUNT);
  });

  it('holds no attribute of a member', () => {
    for (const user of [FEW, MANY]) {
      expect(text(forMember(user))).not.toContain(id(1000));
      expect(policyShape(policyOf(user))).not.toContain(id(1000));
      expect(text(withinMember(policyOf({ id: user.id }), policyOf(user)))).not.toContain(id(1000));
    }
  });

  it('has one shape for every member with the rights of the roles, another for less', () => {
    const roles = policyShape(policyOf({ id: 'anyone' }));
    expect(policyShape(policyOf(FEW))).toBe(roles);
    expect(policyShape(policyOf(member([])))).toBe(roles);
    expect(policyShape(policyOf(MANY))).not.toBe(roles);
  });

  it('holds in a preview too, for what is drawn and for what the server works with', () => {
    const live = { effective: effectiveConfig(input), held };
    const seen = resolvePreview(
      input,
      HELD,
      { id: MANY.id },
      {
        ...live,
        member: policyOf(MANY),
      },
    );
    for (const config of [seen.config, seen.drawn]) {
      for (const hidden of [AMOUNT, TEAM_ONLY, TEAM_FIELD]) {
        expect(text(config)).not.toContain(hidden);
      }
    }
    const few = resolvePreview(input, HELD, { id: FEW.id }, { ...live, member: policyOf(FEW) });
    expect(few).toEqual(resolvePreview(input, HELD, { id: FEW.id }, live));
  });

  it('keeps named actions within the policy of the member', () => {
    const base = policyOf({ id: 'anyone' });
    const deal = base.types[DEAL];
    if (!deal) throw new Error('no policy of the type');
    const named = (rule: { allow: boolean }) => ({
      types: { [DEAL]: { ...deal, actions: { export: rule } } },
    });
    const within = withinMember(named({ allow: true }), named({ allow: false }));
    expect(within.types[DEAL]?.actions).toEqual({ export: { allow: false } });
    expect(policyShape(named({ allow: true }))).not.toBe(policyShape(named({ allow: false })));
  });
});
