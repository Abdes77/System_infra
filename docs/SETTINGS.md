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
| `unpaid.website` | Website of a company that does not pay | one of: `until_shut`, `keep`, `until_restricted` | `"until_shut"` | preset | no |

## Kept by the module itself

The values of these modules live in a table of the module. They are read and written with the two
procedures named here, whose feature and grant decide who may. No staff preset holds one, and the
server's settings reader refuses these modules: their own code reads them.

### device

Read with `device.settingsGet`, written with `device.settingsSet`. Page: `/settings/device`.

| Key | Label | Accepts | Default | Layers | Tenant-editable |
| --- | --- | --- | --- | --- | --- |
| `mode` | What this workspace's devices keep | one of: `device`, `memory` | `"device"` | tenant | yes |

### email

Read with `emailSettings.get`, written with `emailSettings.set`. Page: `/settings/email`.

| Key | Label | Accepts | Default | Layers | Tenant-editable |
| --- | --- | --- | --- | --- | --- |
| `alert_email` | Alert address | text, up to 254 characters | `""` | tenant | yes |
| `reply_to` | Reply address | text, up to 254 characters | `""` | tenant | yes |

### schedule

Read with `schedule.settings.get`, written with `schedule.settings.set`. Page: `/settings/scheduling`.

| Key | Label | Accepts | Default | Layers | Tenant-editable |
| --- | --- | --- | --- | --- | --- |
| `buffer_after_minutes` | Free time after (minutes) | whole number, 0 to 240 | `30` | tenant | yes |
| `buffer_before_minutes` | Free time before (minutes) | whole number, 0 to 240 | `0` | tenant | yes |
| `max_days_ahead` | How far ahead (days) | whole number, 1 to 180 | `14` | tenant | yes |
| `max_per_day` | Most meetings a day | whole number, 1 to 50, or empty | `null` | tenant | yes |
| `meeting_minutes` | Meeting length (minutes) | whole number, 10 to 480 | `60` | tenant | yes |
| `min_lead_hours` | Shortest notice (hours) | whole number, 0 to 720 | `24` | tenant | yes |
| `slot_step_minutes` | A new time every (minutes) | whole number, 5 to 240 | `30` | tenant | yes |
| `time_zone` | Time zone | text, up to 64 characters | `"UTC"` | tenant | yes |
| `weekly` | Hours | { monday: list (up to 4) of: { open: time of day (HH:MM, 24-hour); close: time of day (HH:MM, 24-hour) }; tuesday: list (up to 4) of: { open: time of day (HH:MM, 24-hour); close: time of day (HH:MM, 24-hour) }; wednesday: list (up to 4) of: { open: time of day (HH:MM, 24-hour); close: time of day (HH:MM, 24-hour) }; thursday: list (up to 4) of: { open: time of day (HH:MM, 24-hour); close: time of day (HH:MM, 24-hour) }; friday: list (up to 4) of: { open: time of day (HH:MM, 24-hour); close: time of day (HH:MM, 24-hour) }; saturday: list (up to 4) of: { open: time of day (HH:MM, 24-hour); close: time of day (HH:MM, 24-hour) }; sunday: list (up to 4) of: { open: time of day (HH:MM, 24-hour); close: time of day (HH:MM, 24-hour) } } | `{"monday":[{"open":"09:00","close":"16:00"}],"tuesday":[{"open":"09:00","close":"16:00"}],"wednesday":[{"open":"09:00","close":"16:00"}],"thursday":[{"open":"09:00","close":"16:00"}],"friday":[{"open":"09:00","close":"16:00"}],"saturday":[],"sunday":[]}` | tenant | yes |
