// How the AI presents itself: its name and role, how it speaks, and what it says about being an AI
// (`persona` of the settings). The server's default texts are shown as they are.
import { useTranslation } from '@erp/i18n';
import { ChoiceField, type TabProps, TextField, type Variable } from './fields';

/** The two placeholders the server fills in these texts (`DISCLOSURE_VARIABLES`). */
const VARIABLES: readonly Variable[] = ['bot_name', 'business_name'];

export function MannerTab(props: TabProps) {
  const { t } = useTranslation('channels');
  const text = (key: string) => ({
    of: props,
    label: t(`ai.manner.${key}.label`),
    help: t(`ai.manner.${key}.help`),
  });
  const choice = (key: string, values: readonly string[]) => ({
    of: props,
    label: t(`ai.manner.${key}.label`),
    choices: values.map((value) => ({
      value,
      label: t(`ai.manner.${key}.${value}.label`),
      help: t(`ai.manner.${key}.${value}.help`),
    })),
  });
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div className="grid gap-4 md:grid-cols-2">
        <TextField name="persona.botName" {...text('botName')} />
        <TextField name="persona.roleTitle" {...text('roleTitle')} />
      </div>
      <TextField name="persona.description" {...text('description')} rows={5} />
      <ChoiceField name="persona.speaksAs" {...choice('speaksAs', ['team_member', 'business'])} />
      <ChoiceField
        name="persona.aiDisclosure"
        {...choice('aiDisclosure', ['upfront', 'when_asked'])}
      />
      <TextField
        name="persona.aiDisclosureWording"
        {...text('aiDisclosureWording')}
        rows={2}
        variables={VARIABLES}
      />
      <TextField
        name="persona.aiQuestionAnswer"
        {...text('aiQuestionAnswer')}
        rows={3}
        variables={VARIABLES}
      />
    </div>
  );
}
