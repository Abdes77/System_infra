# Settings

GENERATED from the declared settings by `pnpm settings:docs`. Do not edit by hand: change the
declaration and run the command.

A value is resolved per setting through three layers, the later one winning: the default in
code, the staff preset the tenant is assigned, the tenant's own value. The Layers column says
where a value may be stored; a stored value that is not valid is skipped and the layer below
applies.

## assistant

| Key | Label | Accepts | Default | Layers | Tenant-editable |
| --- | --- | --- | --- | --- | --- |
| `voice.keep_recordings` | Keep voice recordings | yes / no | `false` | tenant | yes |

## intake

| Key | Label | Accepts | Default | Layers | Tenant-editable |
| --- | --- | --- | --- | --- | --- |
| `ai.sends` | What an import may send to the AI provider | one of: `off`, `names`, `examples`, `rows` | `"examples"` | preset, tenant | yes |

## knowledge

| Key | Label | Accepts | Default | Layers | Tenant-editable |
| --- | --- | --- | --- | --- | --- |
| `ai.sends` | What the AI may be sent | one of: `off`, `public`, `all` | `"public"` | tenant | yes |

## personal

| Key | Label | Accepts | Default | Layers | Tenant-editable |
| --- | --- | --- | --- | --- | --- |
| `fields` | Own fields | yes / no | `true` | preset, tenant | yes |
| `keep_visible` | Always visible | list (up to 200) of: text, up to 36 characters | `[]` | tenant | yes |
| `layout` | Own layout | yes / no | `true` | preset, tenant | yes |
| `off_for` | Members this is off for | list (up to 400) of: text, up to 36 characters | `[]` | tenant | yes |
| `pages` | Own pages | yes / no | `true` | preset, tenant | yes |
| `share` | Showing own pages to others | one of: `off`, `users`, `users_and_teams` | `"off"` | tenant | yes |

## shell

| Key | Label | Accepts | Default | Layers | Tenant-editable |
| --- | --- | --- | --- | --- | --- |
| `modules.locked` | Modules that are not in the plan | one of: `show`, `hide` | `"show"` | preset | no |
| `navigation.desktop` | Desktop | one of: `side`, `bottom`, `both` | `"side"` | preset, tenant | yes |
| `navigation.members` | Members with their own choice | list (up to 100) of: { user: text, up to 36 characters; desktop: one of: `side`, `bottom`, `both`, or empty; mobile: one of: `side`, `bottom`, `both`, or empty } | `[]` | tenant | yes |
| `navigation.mobile` | Phone | one of: `side`, `bottom`, `both` | `"side"` | preset, tenant | yes |

## sites

| Key | Label | Accepts | Default | Layers | Tenant-editable |
| --- | --- | --- | --- | --- | --- |
| `binding` | Where the leads of your websites go | { lead: { typeId: text, up to 36 characters; name: text, up to 36 characters; email: text, up to 36 characters; phone: text, up to 36 characters; assignee: text, up to 36 characters, or empty } }, or empty | `null` | tenant | yes |
| `booking.per_day` | Bookings a day on each of your websites | whole number, 0 to 500 | `30` | preset, tenant | yes |
| `unpaid.website` | Website of a company that does not pay | one of: `until_shut`, `keep`, `until_restricted` | `"until_shut"` | preset | no |
