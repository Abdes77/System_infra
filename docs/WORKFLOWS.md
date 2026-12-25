# The workflow format

This document is the format of a workflow body: every member, the scope rules, the template
syntax, the limits, the issue codes and the feature keys. The code is `packages/workflow`
(`@erp/workflow`, design `docs/design/part-08.md` 2.18 to 2.21, 2.29 and 4.2a). Step types added
later (T13B, T19) and the steps that build on this one (T08C configuration kind, T08D editor,
T08E engine) read this document first.

Every example below is a file of `packages/workflow/test/corpus/*.json`. A test reads this
document, finds each line `<!-- corpus: <file>.json -->`, and checks that the `json` block after
it equals the `body` of that file; the same test runs every corpus file through `treeIssues` and
compares the issues with the file's `issues`. So the examples cannot drift from the code. The
ids in the examples (steps, record types, fields, roles, users, connections) are made-up UUIDs.

## What a body is and where it lives

A workflow body is a JSON object that says when a workflow starts (its trigger), what it does (a
tree of steps) and who it runs as. A workflow is stored as a configuration object of kind
`workflow` (T08C); the body is its content, and the definition hash is the hash of
`canonicalJson(body)` (keys sorted at every depth). Editing a workflow needs
`config.edit.workflows`; publishing checks the body with `workflowIssues` and the feature keys
below.

`@erp/workflow` is browser-safe and imports no workspace package. It knows the shapes, the tree,
the scope and the templates. It does not parse formulas (formulas are part 7's language,
`@erp/records/formula`): checking a formula goes through a checker that the caller passes to
`workflowIssues`. A formula is plain data, `{ "formula": "…" }`; no value anywhere in a body is
code.

## The members of a body

Every object of a body is strict: a member that this document does not list is an `invalid_shape`
issue at the member's path.

| Member | Meaning |
| --- | --- |
| `name` | Language map of the workflow's name. Required. |
| `description` | Language map. Optional. |
| `enabled` | `true` or `false`. Required. |
| `trigger` | What starts a run: one of the five kinds below. Required. |
| `runAs` | `{ "kind": "trigger" }` (the user of the trigger) or `{ "kind": "role", "roleId": "<id>" }`. Required. |
| `start` | The id of the first step. Absent: no step, which is allowed while drafting and refused at publish. |
| `steps` | The steps, in any order, at most 100. Required (may be empty). |

Common shapes:

- An id (step, record type, field, role, user, connection) is a lower-case UUID.
- A name (`saveAs`, an input or output `name`, a key of `callConnector.input`, an `operation`,
  `target.name`, `record.var`) matches `^[a-z][a-z0-9_]{0,39}$`.
- A language map (`LocalizedText`) is `{ "en": "…", "sv": "…" }`: `en` is always present, a
  language tag looks like `en` or `pt-BR`, each text has 1 to N characters (N below), at most 20
  languages. Characters are counted in code points.
- A formula is `{ "formula": "…" }` with at most 4,000 characters. An empty formula passes the
  shape; the checker refuses it at publish.
- Recipients (`Recipients`) are `{ "users": [id], "roles": [id], "userFields": [formula] }`, each
  member optional, at most 200 entries together. A `userFields` formula gives a user.
- A step is `{ "id", "type", "name"?, … }`. The `name` is a language map for the editor.

## Triggers

The `trigger` member is an object with a `kind`. The trigger decides the record the steps can
read (the trigger record, see "What a formula can name") and the first variables.

### `record`

A record was created, updated or deleted. Members: `typeId` (the record type), `on` (a non-empty
list without repeats of `created`, `updated`, `deleted`), `fields` (optional: only changes to
these field ids fire it, at most 100, no repeats) and `when` (optional formula, a condition
checked when the event happens). `deleted` fires alone: the record is gone, so a `deleted`
trigger names no record and no field. `deleted` together with another event is `deleted_alone` at
`trigger.on`.

<!-- corpus: trigger-record.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ],
    "fields": [
      "20000000-0000-4000-8000-000000000001",
      "20000000-0000-4000-8000-000000000002"
    ],
    "when": {
      "formula": "total > 1000"
    }
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "notify",
      "to": {
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ]
      },
      "title": {
        "en": "Large order {record} changed by {actor}"
      },
      "record": "trigger"
    }
  ]
}
```

A trigger on `deleted` alone:

<!-- corpus: trigger-record.deleted.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "deleted"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "notify",
      "to": {
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ]
      },
      "title": {
        "en": "A record was deleted by {actor}"
      }
    }
  ]
}
```

### `schedule`

Members: `every` (`hour`, `day`, `week` or `month`), `minute` (0 to 59), `hour` (0 to 23),
`weekday` (1 Monday to 7 Sunday), `monthDay` (1 to 28) and `timeZone` (an IANA name such as
`Europe/Stockholm` or `UTC`; offsets such as `+01:00` are not names). Which members go with which
`every`:

| `every` | `minute` | `hour` | `weekday` | `monthDay` |
| --- | --- | --- | --- | --- |
| `hour` | required | not given | not given | not given |
| `day` | required | required | not given | not given |
| `week` | required | required | required | not given |
| `month` | required | required | not given | required |

A member that is out of range, given where it does not belong, missing where it is required, or
a time zone the runtime does not know is `invalid_schedule` at `trigger.<member>`. The rules for
the next firing are under "Schedules".

<!-- corpus: trigger-schedule.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "schedule",
    "every": "week",
    "weekday": 1,
    "hour": 8,
    "minute": 30,
    "timeZone": "Europe/Stockholm"
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "email",
      "to": [
        {
          "formula": "\"office@example.com\""
        }
      ],
      "subject": {
        "en": "Weekly report"
      },
      "body": {
        "en": "The week starts."
      }
    }
  ]
}
```

An hourly schedule has a minute only:

<!-- corpus: trigger-schedule.hourly.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "schedule",
    "every": "hour",
    "minute": 15,
    "timeZone": "UTC"
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "notify",
      "to": {
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ]
      },
      "title": {
        "en": "Something happened, {actor}"
      }
    }
  ]
}
```

### `button`

A button on a record page. Members: `typeId` (optional record type) and `roles` (optional, who
may press it, at most 20 ids, no repeats). With a `typeId` the pressed-on record is the trigger
record; without it there is none.

<!-- corpus: trigger-button.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "button",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "roles": [
      "30000000-0000-4000-8000-000000000001",
      "30000000-0000-4000-8000-000000000002"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "notify",
      "to": {
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ]
      },
      "title": {
        "en": "{actor} pressed the button on {record}"
      },
      "record": "trigger"
    }
  ]
}
```

### `webhook`

An incoming call. Member: `inputs`, the declared inputs, `{ "name", "type" }` with `type` one of
`text`, `number`, `boolean`, `date`; at most 20, names unique. Formulas name them as
`input.<name>`.

<!-- corpus: trigger-webhook.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "webhook",
    "inputs": [
      {
        "name": "email",
        "type": "text"
      },
      {
        "name": "amount",
        "type": "number"
      }
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "email",
      "to": [
        {
          "formula": "input.email"
        }
      ],
      "subject": {
        "en": "Your payment of {{ input.amount }}"
      },
      "body": {
        "en": "Thank you."
      }
    }
  ]
}
```

### `event`

Something that happened in a module of the workspace. The events are a closed list, `WORKFLOW_EVENTS`
(`packages/workflow/src/events.ts`). Members:

| Member | Meaning |
| --- | --- |
| `topic` | The event: one topic of the list, compared exactly. Required. |
| `where` | Start only for some of these events: an object of input names, each with a list of values. Optional. |

The topics, and what a workflow can read of each as `input.<name>` (every input is a `text`):

| Topic | Inputs |
| --- | --- |
| `advertising.started` | `only` |
| `advertising.stopped` | `level`, `cause` |
| `advertising.change.applied` | `account_id`, `change_id`, `kind` |
| `advertising.limit.near` | `account_id` |
| `advertising.funds.received` | `charge_id`, `purpose` |
| `advertising.funds.failed` | `charge_id`, `code` |
| `advertising.lead.received` | `receipt_id`, `account_id`, `platform`, `type_id`, `record_id` |

- **Names.** An input has a name in the workflow, lower case with `_`, because a formula reads no
  other (`input.accountId` is a syntax error). The list also holds the `member` of the event's
  payload it comes from, written as the sender writes it (`account_id` comes from `accountId`).
  Formulas and `where` use the name.
- **`where`** has 1 to 5 names of the topic, each with 1 to 20 different texts of 1 to 200
  characters. An event fits when each named input equals one of its values, letter for letter; it
  is never a formula or a pattern. An unknown name is `invalid_shape` at `trigger.where.<name>`.
  While the topic is unknown, only `trigger.topic` is reported.
- **Values.** An input is cut at 200 characters, and `where` is compared with the cut text. An input
  that the event lacks, or that is no text, is empty in a formula and equals no value of `where`.
  Members of the event that are not in the list are not passed on.
- **`runAs`** is a role: an event has no person, so there is no `trigger_user`, and
  `{ "kind": "trigger" }` is `run_as_required` in the check and at publishing.
- **An event that nobody sends never comes.** That a topic is on the list says nothing about a
  sender; a workflow that waits for it is right and simply does not start.
- **The list only grows.** A topic or an input is never taken off, because a published body must stay
  readable. Another module offers an event by adding one entry, with its own feature key
  (`docs/HOWTO.md`, "Offer an event to workflows").
- **A build that does not know the topic or an input yet** (older than the entry) still reads the
  published workflow, so the rest of the workspace works. It does not start the workflow, and refuses
  a publish while the workflow is there (`invalid_workflow`).

Take the `record` trigger instead whenever the workflow works on a record, for example to change a
new lead or to tell its owner: there the steps can read and write the trigger record, `when` can test
its fields. An event gives texts only: the steps `updateRecord` and `notify` have no trigger record to
name. Take `event` for what has no record of its own.

<!-- corpus: trigger-event.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "event",
    "topic": "advertising.stopped",
    "where": {
      "cause": [
        "unpaid",
        "limit"
      ]
    }
  },
  "runAs": {
    "kind": "role",
    "roleId": "30000000-0000-4000-8000-000000000001"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "notify",
      "to": {
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ]
      },
      "title": {
        "en": "Advertising has stopped"
      }
    }
  ]
}
```

Without `where`, every event of the topic starts a run:

<!-- corpus: trigger-event.no-where.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "event",
    "topic": "advertising.change.applied"
  },
  "runAs": {
    "kind": "role",
    "roleId": "30000000-0000-4000-8000-000000000001"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "condition",
      "when": {
        "formula": "input.kind = \"budget\" and input.account_id <> \"\""
      }
    }
  ]
}
```

## The steps

The steps form a tree (2.18). `start` names the first step. Each step names the step after it in
a member: `next` for a step with one outcome, `then` and `else` for a `condition`, `approved` and
`rejected` for an `approval`. Every member is optional: a branch that ends is a member that is
absent. A step may be named by one member only (branches never join again), so a tree cannot loop
and a run is never longer than the number of steps. There are at most 100 steps; a run executes at
most 200 (`WORKFLOW_LIMITS.stepsPerRun`), a guard a tree never reaches.

Every step type is a file `src/steps/<type>.ts`, listed in `src/steps/index.ts`, and has a
feature key (see "Feature keys").

### `condition`

Members: `when` (formula, expected to give a boolean), `then`, `else`. No `next`. Feature
`workflows.core`.

<!-- corpus: step-condition.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "condition",
      "when": {
        "formula": "total > 1000"
      },
      "then": "00000000-0000-4000-8000-000000000002",
      "else": "00000000-0000-4000-8000-000000000003"
    },
    {
      "id": "00000000-0000-4000-8000-000000000002",
      "type": "notify",
      "to": {
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ]
      },
      "title": {
        "en": "Large order {record}"
      },
      "record": "trigger"
    },
    {
      "id": "00000000-0000-4000-8000-000000000003",
      "type": "email",
      "to": [
        {
          "formula": "trigger_user.email"
        }
      ],
      "subject": {
        "en": "Small order"
      },
      "body": {
        "en": "Nothing to do."
      }
    }
  ]
}
```

### `createRecord`

Members: `typeId`, `values` (field id to formula, at most 200), `saveAs` (optional name, taken by
the steps below), `next`. Declares `saveAs` as a record of that type (its own fields only).
Feature `workflows.core`.

<!-- corpus: step-createrecord.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "createRecord",
      "typeId": "10000000-0000-4000-8000-000000000002",
      "values": {
        "20000000-0000-4000-8000-00000000000b": {
          "formula": "number"
        },
        "20000000-0000-4000-8000-00000000000c": {
          "formula": "\"Follow up\""
        }
      },
      "saveAs": "task"
    }
  ]
}
```

### `updateRecord`

Members: `target`, `values` (field id to formula), `next`. The target is one of:

- `{ "kind": "trigger" }`: the trigger record (needs a trigger record type);
- `{ "kind": "var", "name": "<saveAs>" }`: a record that a `createRecord` above saved;
- `{ "kind": "formula", "typeId": "<id>", "id": { "formula": "…" } }`: a record of that type
  found by a formula that gives its id.

A target that names nothing in scope is `unknown_name` at `steps.<id>.target`. Feature
`workflows.core`.

<!-- corpus: step-updaterecord.trigger.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "updateRecord",
      "target": {
        "kind": "trigger"
      },
      "values": {
        "20000000-0000-4000-8000-000000000003": {
          "formula": "\"checked\""
        }
      }
    }
  ]
}
```

<!-- corpus: step-updaterecord.var.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "createRecord",
      "typeId": "10000000-0000-4000-8000-000000000002",
      "values": {
        "20000000-0000-4000-8000-00000000000b": {
          "formula": "number"
        }
      },
      "saveAs": "task",
      "next": "00000000-0000-4000-8000-000000000002"
    },
    {
      "id": "00000000-0000-4000-8000-000000000002",
      "type": "updateRecord",
      "target": {
        "kind": "var",
        "name": "task"
      },
      "values": {
        "20000000-0000-4000-8000-00000000000c": {
          "formula": "\"Started\""
        }
      }
    }
  ]
}
```

<!-- corpus: step-updaterecord.formula.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "updateRecord",
      "target": {
        "kind": "formula",
        "typeId": "10000000-0000-4000-8000-000000000002",
        "id": {
          "formula": "parent_task"
        }
      },
      "values": {
        "20000000-0000-4000-8000-00000000000c": {
          "formula": "\"Done\""
        }
      }
    }
  ]
}
```

### `email`

Members: `to` (up to 20 formulas, each giving an address), `subject` and `body` (templates, see
"Templates and author text"), `next`. Feature `workflows.core`.

<!-- corpus: step-email.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "email",
      "to": [
        {
          "formula": "trigger_user.email"
        }
      ],
      "subject": {
        "en": "Order {{ number }} approved",
        "sv": "Order {{ number }} godkänd"
      },
      "body": {
        "en": "Use {{\"{{\"}} to write two braces. Total: {{ total }}"
      }
    }
  ]
}
```

### `notify`

An in-app notification. Members: `to` (recipients), `title` (author text), `body` (optional
author text), `record` (optional: `"trigger"` or `{ "var": "<saveAs>" }`, the record the
notification is about), `next`. Feature `workflows.core`.

<!-- corpus: step-notify.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "notify",
      "to": {
        "users": [
          "40000000-0000-4000-8000-000000000001"
        ],
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ],
        "userFields": [
          {
            "formula": "owner"
          }
        ]
      },
      "title": {
        "en": "{actor} changed {record}"
      },
      "body": {
        "en": "{count} records changed."
      },
      "record": "trigger"
    }
  ]
}
```

### `approval`

Members: `approvers` (recipients), `mode` (`any` or `all`), `title` (author text), `dueHours`
(optional, 1 to 2,160), `escalateTo` (optional recipients, who is asked when the due time passes),
`approved` and `rejected` (the branches). No `next`. Feature `workflows.approvals`.

<!-- corpus: step-approval.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "approval",
      "approvers": {
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ]
      },
      "mode": "any",
      "title": {
        "en": "Approve {record}"
      },
      "dueHours": 48,
      "escalateTo": {
        "roles": [
          "30000000-0000-4000-8000-000000000002"
        ]
      },
      "approved": "00000000-0000-4000-8000-000000000002",
      "rejected": "00000000-0000-4000-8000-000000000003"
    },
    {
      "id": "00000000-0000-4000-8000-000000000002",
      "type": "notify",
      "to": {
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ]
      },
      "title": {
        "en": "{record} was approved"
      },
      "record": "trigger"
    },
    {
      "id": "00000000-0000-4000-8000-000000000003",
      "type": "notify",
      "to": {
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ]
      },
      "title": {
        "en": "{record} was rejected"
      },
      "record": "trigger"
    }
  ]
}
```

### `wait`

Members: `hours` (1 to 8,760) or `until` (a formula giving a date or date-time), exactly one of
the two, and `next`. Neither or both is `invalid_shape` at `steps.<id>`. Feature
`workflows.core`.

<!-- corpus: step-wait.hours.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "wait",
      "hours": 24,
      "next": "00000000-0000-4000-8000-000000000002"
    },
    {
      "id": "00000000-0000-4000-8000-000000000002",
      "type": "notify",
      "to": {
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ]
      },
      "title": {
        "en": "Something happened, {actor}"
      }
    }
  ]
}
```

<!-- corpus: step-wait.until.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "wait",
      "until": {
        "formula": "due_date"
      },
      "next": "00000000-0000-4000-8000-000000000002"
    },
    {
      "id": "00000000-0000-4000-8000-000000000002",
      "type": "notify",
      "to": {
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ]
      },
      "title": {
        "en": "Something happened, {actor}"
      }
    }
  ]
}
```

### `callConnector`

Members: `connectionId`, `operation` (a name), `input` (a name to formula or template, at most 50
keys), `outputs` (optional, at most 20, no repeats of a name: `{ "name", "pointer", "type" }` with a
JSON pointer of at most 200 characters), `saveAs` (optional) and `next`. An input that is
`{ "formula": "…" }` is a formula; any other language map is a template. With `saveAs` the call
declares an outputs variable: `status` (a number, every call has it) first, then the declared
outputs; an output named `status` is `name_taken`. Feature `workflows.connectors` (and, at run
time, the connector's own key).

<!-- corpus: step-callconnector.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "callConnector",
      "connectionId": "50000000-0000-4000-8000-000000000001",
      "operation": "get_rate",
      "input": {
        "currency": {
          "formula": "currency"
        },
        "note": {
          "en": "Order {{ number }}"
        }
      },
      "outputs": [
        {
          "name": "rate",
          "pointer": "/data/rate",
          "type": "number"
        }
      ],
      "saveAs": "lookup",
      "next": "00000000-0000-4000-8000-000000000002"
    },
    {
      "id": "00000000-0000-4000-8000-000000000002",
      "type": "email",
      "to": [
        {
          "formula": "trigger_user.email"
        }
      ],
      "subject": {
        "en": "Rate {{ lookup.rate }}"
      },
      "body": {
        "en": "Status {{ lookup.status }}"
      }
    }
  ]
}
```

### `ai`

Members: `instruction` (a template: text with `{{ formula }}` placeholders, rendered from the run
when the step starts), `output` (what the answer is), `saveAs` (required, a variable name) and
`next`. `output` is one of `{ "kind": "text", "maxChars"? }` (`maxChars` an integer from 1 to
4,000; absent means 2,000 at run time, the runner applies it and the stored body keeps it
absent), `{ "kind": "choice", "options": […] }` (1 to 20 options of 1 to 80 characters each, no
option twice) and `{ "kind": "number" }`. Every member is strict: a `number` with `options` is
refused. The step declares an outputs variable `<saveAs>` with one output, `answer`: a number for
`number`, a text for `text` and `choice`; the steps below read it as `{{ rating.answer }}`. The
placeholders of the instruction are checked like those of an email subject. Feature
`workflows.ai`. The step is in the format only here: the engine runs it from a later step of the
build (until then a run reaches it as `step_unknown`).

<!-- corpus: step-ai.valid.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "ai",
      "instruction": {
        "en": "Rate this lead: {{ name }}"
      },
      "output": {
        "kind": "choice",
        "options": [
          "Hot",
          "Warm",
          "Cold"
        ]
      },
      "saveAs": "rating",
      "next": "00000000-0000-4000-8000-000000000002"
    },
    {
      "id": "00000000-0000-4000-8000-000000000002",
      "type": "email",
      "to": [
        {
          "formula": "trigger_user.email"
        }
      ],
      "subject": {
        "en": "Lead is {{ rating.answer }}"
      },
      "body": {
        "en": "Rated {{ rating.answer }}"
      }
    }
  ]
}
```

## What a formula can name

Every condition and value is a formula of part 7, checked with the purpose `condition` or
`value`. A formula in a workflow can name (2.21):

- The fields of the trigger record, as of when the step runs. The trigger record type is the
  `typeId` of a record trigger unless it fires on `deleted` alone, or the `typeId` of a button
  trigger when present. A schedule, a webhook, an event and a button without `typeId` have none.
- `old`: the trigger record before the change. Only a record trigger whose `on` includes
  `updated` has it.
- `trigger_user`: a user. Record and button triggers have it; schedules, incoming calls and events
  do not.
- `input`: the declared inputs, with a webhook trigger; the inputs of the topic, all `text`, with
  an event trigger.
- The `saveAs` name of every step above (on the path from `start` to the step, the step itself
  excluded): a record of the created type (its own fields only, no further dots) or the declared
  outputs of a connector call.

`scopeAt(body, stepId)` returns exactly these entries (`ScopeEntry`), the trigger's first, then
the declarations of the steps above, top down. A step that cannot be reached from `start` sees
the trigger's variables only. Another branch is never in scope: a `var` target or a `notify`
record that names a variable which is not a `createRecord` above is `unknown_name`.

<!-- corpus: step-updaterecord.unknown-name.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "condition",
      "when": {
        "formula": "total > 1000"
      },
      "then": "00000000-0000-4000-8000-000000000002",
      "else": "00000000-0000-4000-8000-000000000003"
    },
    {
      "id": "00000000-0000-4000-8000-000000000002",
      "type": "createRecord",
      "typeId": "10000000-0000-4000-8000-000000000002",
      "values": {},
      "saveAs": "task"
    },
    {
      "id": "00000000-0000-4000-8000-000000000003",
      "type": "updateRecord",
      "target": {
        "kind": "var",
        "name": "task"
      },
      "values": {
        "20000000-0000-4000-8000-00000000000c": {
          "formula": "\"Done\""
        }
      }
    }
  ]
}
```

`saveAs` may not be `old`, `input`, `trigger_user` or `id` (`invalid_name`) and may not be used
twice in the workflow, in any branch (`name_taken`).

`workflowIssues(body, checker)` calls the checker, in this order: `trigger.when` (purpose
`condition`, expecting a boolean, with the trigger's variables); then each step in array order
with the scope at that step: the formulas of its type in their order, then the placeholders of its
template texts. The checker gets `{ path, formula, purpose, expect?, scope }` and returns issues.
The `expect` of a formula is where the format fixes the type: `boolean` (a condition), `text` (an
email address), `user` (a `userFields` entry), `date_or_datetime` (`wait.until`), the type of the
field it fills (`{ field, typeId }`) and the record type of a formula target (`{ record }`).

## Templates and author text

A template (`Template`) is a language map whose texts hold `{{ formula }}` placeholders. The
email `subject` and `body`, and a `callConnector` input given as a language map, are templates.

- `{{` opens a placeholder and the first `}}` outside a text literal closes it. The formula is the
  text between, trimmed. Inside, a text literal `"…"` may hold `}}`; `""` inside a literal is one
  quote.
- `{{"{{"}}` is the literal text `{{`. A `}}` outside a placeholder is plain text.
- A placeholder may not be empty, may have at most 4,000 characters, and a text has at most 20
  placeholders.
- `parseTemplate(text)` gives the parts (text and `{ formula, from, to }`) or the issues. `from`
  and `to` are UTF-16 indices into the text. An `invalid_template` issue has these positions: an
  unclosed `{{` from the `{{` to the end of the text, an empty placeholder from its `{{` to one
  past its `}}`, a formula over the limit at the trimmed formula, a 21st placeholder at its
  formula.

<!-- corpus: step-email.unclosed-placeholder.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "email",
      "to": [
        {
          "formula": "trigger_user.email"
        }
      ],
      "subject": {
        "en": "Order {{ number"
      },
      "body": {
        "en": "Hello"
      }
    }
  ]
}
```

Author text (`AuthorText`) is the title and body of a `notify` and the title of an `approval`.
It names only `{record}`, `{actor}` and `{count}`; never a formula, because a notification stores
no record data and is drawn for each reader. Each `{{` is an `author_text_formula` issue (`from` at
it, `to` two further on, counted left to right without overlap); each `{word}` other than the
three is `invalid_template` (`from` at `{`, `to` one past `}`), unless it is part of a `{{` or
`}}`. An issue of a text is at `<template path>.<language>`, for example `steps.<id>.title.en`.

<!-- corpus: step-notify.unknown-word.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "notify",
      "to": {
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ]
      },
      "title": {
        "en": "Hello {name}"
      }
    }
  ]
}
```

<!-- corpus: step-notify.formula-in-author-text.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "notify",
      "to": {
        "roles": [
          "30000000-0000-4000-8000-000000000001"
        ]
      },
      "title": {
        "en": "Total {{ total }}"
      }
    }
  ]
}
```

## Limits

`WORKFLOW_LIMITS` (exported):

| Name | Value | Meaning |
| --- | --- | --- |
| `steps` | 100 | steps in a body |
| `stepsPerRun` | 200 | steps one run executes |
| `chainDepth` | 5 | a workflow's write triggering another workflow |
| `recipients` | 200 | users, roles and user formulas of one `Recipients` |
| `emailTo` | 20 | addresses of an email |
| `templatePlaceholders` | 20 | placeholders of one template text |
| `formulaChars` | 4,000 | characters of a formula |
| `webhookInputs` | 20 | inputs of a webhook trigger |
| `eventWhereNames` | 5 | names in the `where` of an event trigger |
| `eventWhereValues` | 20 | values of one name there |
| `eventInputChars` | 200 | characters of one value there, and of an input of an event |
| `outputs` | 20 | declared outputs of a connector call |
| `waitHoursMax` | 8,760 | hours of a `wait` |
| `dueHoursMax` | 2,160 | hours of an approval's `dueHours` |

`AI_STEP_LIMITS` (exported) holds the bounds of the `ai` step:

| Name | Value | Meaning |
| --- | --- | --- |
| `options` | 20 | options of a `choice` output |
| `optionChars` | 80 | characters of one option |
| `maxChars` | 4,000 | the most a `text` output's `maxChars` may be |
| `defaultMaxChars` | 2,000 | `maxChars` when the step leaves it out (applied at run time) |
| `inputChars` | 20,000 | the most characters of a rendered instruction (enforced at run time) |

Bounds of the shape that the package keeps to itself: 200 characters for the `name` of a
workflow or a step, 1,000 for the `description`, 10,000 for a template or author text; 20
languages per language map; 100 `fields` of a record trigger; 20 `roles` of a button; 200 keys of
`values`; 50 keys of a connector `input`; 200 characters for an output `pointer`; 64 characters
for a time zone. Going over a limit is `too_large`, except 101 steps (`too_many_steps`) and the
schedule members (`invalid_schedule`).

<!-- corpus: limits-formula-too-long.json -->

```json
{
  "name": {
    "en": "Example workflow"
  },
  "enabled": true,
  "trigger": {
    "kind": "record",
    "typeId": "10000000-0000-4000-8000-000000000001",
    "on": [
      "created",
      "updated"
    ]
  },
  "runAs": {
    "kind": "trigger"
  },
  "start": "00000000-0000-4000-8000-000000000001",
  "steps": [
    {
      "id": "00000000-0000-4000-8000-000000000001",
      "type": "condition",
      "when": {
        "formula": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      }
    }
  ]
}
```

## Issue codes

`treeIssues(body)` takes any JSON value, never throws and returns issues
`{ path, code, from?, to? }` sorted by `path`, then `code`, then `from` (an issue without `from`
first), by UTF-16 code unit. While the shape fails, only the shape issues are returned; the other
checks run on a body of the right shape. A path is the members joined by `.`, with
`steps.<index>` written as `steps.<step id>` (for example `trigger.when`,
`steps.<id>.values.<field id>`, `steps.<id>.to.0`); the root is `''`.

| Code | Path | When | Example file |
| --- | --- | --- | --- |
| `invalid_shape` | the member | any shape failure not named below, an unknown member (one issue per key), an unknown step `type` (at `steps.<id>.type`), a `next` on a condition or approval | `tree-unknown-member.json`, `step-condition.next-refused.json` |
| `duplicate_step` | `steps.<id>` | a step whose id occurs earlier | `tree-duplicate-step.json` |
| `unknown_step` | `start` or `steps.<id>.<member>` | a target that names no step | `tree-unknown-step.json` |
| `step_reached_twice` | the second member | two members name one step, or a step names itself | `tree-step-reached-twice.json` |
| `unreachable_step` | `steps.<id>` | a step not reached from `start` | `tree-unreachable-step.json` |
| `start_missing` | `start` | steps exist and `start` is absent | `tree-start-missing.json` |
| `too_many_steps` | `steps` | more than 100 steps | `tree-too-many-steps.json` |
| `invalid_name` | the name | a name that fails its pattern, or a `saveAs` of `old`, `input`, `trigger_user` or `id` | `step-createrecord.reserved-name.json`, `trigger-webhook.bad-input-name.json` |
| `name_taken` | `steps.<id>.saveAs`, `steps.<id>.outputs.<i>.name` | a `saveAs` used before, an output named `status` | `step-createrecord.name-taken.json`, `step-callconnector.output-status.json` |
| `deleted_alone` | `trigger.on` | `deleted` with another event | `trigger-record.deleted-alone.json` |
| `invalid_schedule` | `trigger.<member>` | a schedule member out of range, misplaced or unknown | `trigger-schedule.invalid-minute.json` |
| `invalid_template` | `<template path>.<language>` with `from` and `to` | an unclosed or empty placeholder, a formula too long, a 21st placeholder, a `{word}` in author text | `step-email.unclosed-placeholder.json`, `step-notify.unknown-word.json` |
| `author_text_formula` | `<template path>.<language>` with `from` and `to` | `{{` in author text | `step-notify.formula-in-author-text.json` |
| `too_large` | the member | a limit of the shape: text length, languages, formula length, list sizes, recipients | `limits-formula-too-long.json`, `step-email.too-many-addresses.json` |
| `unknown_name` | `steps.<id>.target`, `steps.<id>.record` | a record named by a step that is not in scope | `step-updaterecord.unknown-name.json`, `step-notify.unknown-name.json` |

A formula checker adds its own issues, with its own codes; they pass through `workflowIssues`
with `from` and `to` moved from the placeholder into the whole text. `old` without an `updated`
trigger is not a code: `old` is simply not in scope. No issue has a `message`; the editor and T08C
map the code to text.

Corpus files that show a refused body for each trigger kind and each step type are the files
named in the table and in the sections above; `trigger-record.deleted-alone.json`,
`trigger-schedule.unknown-zone.json`, `trigger-button.bad-role.json` and
`trigger-webhook.repeated-input.json` are the others for triggers, with the five refused files
`trigger-event.*.json`.

## Feature keys

`workflowFeatureUnits(body)` returns the keys a body needs, unique and sorted (it reads what it can
from a body that fails the shape):

| Key | Needed by |
| --- | --- |
| `workflows.core` | every workflow; the steps `condition`, `createRecord`, `updateRecord`, `email`, `notify`, `wait` |
| `workflows.schedule` | a `schedule` trigger |
| `workflows.incoming` | a `webhook` trigger |
| the key of the topic, now always `advertising.workflows` | an `event` trigger; an unknown topic adds none |
| `workflows.approvals` | an `approval` step |
| `workflows.connectors` | a `callConnector` step (and, at run time, the connector's own key) |
| `workflows.ai` | an `ai` step |

Publishing checks them as part 4 checks its own (`feature_off` at `ops.<index>`). What a
published configuration already holds keeps running only while its keys are on: a run whose key
is off when a step starts fails with `feature_off`. A new step type brings its own key, which
starts off. `workflowRefs(body)` lists what a body names (record types, fields, roles, users,
connections) with the path of each, for the reference checks of T08C.

## Schedules

`nextRunAt(trigger, after)` gives the earliest firing strictly after `after`, as a UTC instant with
seconds and milliseconds zero. The wall time is the local time of `timeZone`.

- `hour` fires at every instant whose local minute is `minute`. At a change of clocks nothing is
  moved or merged: the skipped hour has no firing and the repeated hour fires twice, once per
  instant. A zone that changes by 30 minutes is followed exactly.
- `day`, `week` and `month` fire once per matching local date at the wall time of `hour` and
  `minute`. A wall time that exists once fires then; a repeated one fires at its first instant
  only; a skipped one (clocks forward) fires at the transition, the first valid local minute after
  the gap (Stockholm 02:30 on 2027-03-28 fires at 01:00 UTC, which is 03:00 local).
- A trigger that fails the schedule shape and an invalid `after` throw a `RangeError`.
- The function assumes that two offset changes of one zone are never within two days of each
  other.

## Walking a tree

`nextStep(body, stepId, outcome)` gives the step after the first step with that id for an outcome,
or `null` for an unknown step, an absent member, or an outcome the type does not have. The
outcomes are `next` for every type except `condition` (`then`, `else`) and `approval`
(`approved`, `rejected`); a member that the type does not have is never followed, even if the
object holds it.

`simulate(body, outcomes)` walks from `start` and returns `{ path, end }`. A step ends with
`outcomes[id]`, by default `then` for a condition, `approved` for an approval and `next` for the
rest; the outcome `fail` ends the walk `failed`; no following step ends it `done`; a path that
already holds 200 steps ends it `limit`. The engine (T08E) and the editor's preview (T08D) follow
the same members. A wait or an approval is just a step here.

## Adding a step type

Add the member to `Step` in `src/types.ts`, the zod schema and `defineStepType({ … })` in
`src/steps/<type>.ts` (branches, refs, formulas, templates, `declares`, feature) and its entry in
both lists of `src/steps/index.ts`. The feature key starts off. Then add a valid and a refused
file to the corpus and an example to this document.

## The corpus

`packages/workflow/test/corpus/*.json` are the examples, one per file, named
`<area>-<what>.json` in lower case. A file is `{ "about": "<one line>", "body": <body>, "issues": [
{ "path", "code", "from"?, "to"? } ] }`: `issues` is `[]` for a valid body and lists every issue of
a refused one. `test/corpus.test.ts` checks that `treeIssues` gives exactly the listed issues,
that every valid body passes `workflowIssues` with an empty checker and walks to `done` without
repeating a step, that there is a valid and a refused file for each trigger kind and step type and
that the refused files show every code, and that the examples of this document are those files.

The corpus only grows. A rule that changes adds files that show the new behaviour; a file is not
edited to make the code pass. `test/exports.test.ts` pins the public names of the package to the
list of design 4.2a.
