// The place of the shell's reminder of a cancelled subscription (TUI26). Few workspaces are cancelled,
// so what it draws (`ending-reminder.tsx`) is not in the first load: it is loaded once `me.get` names
// a last day. Until then nothing is asked and nothing drawn. It is no `lazy` part: one that cannot be
// loaded would take the whole shell with it, and this one is only missing then.
import { type ComponentType, useEffect, useState } from 'react';

interface Props {
  endsAt: string | undefined;
}

export function EndingBanner({ endsAt }: Props) {
  const [Reminder, setReminder] = useState<ComponentType<Props>>();
  const wanted = endsAt !== undefined && !Reminder;
  useEffect(() => {
    if (!wanted) return;
    let here = true;
    import('./ending-reminder').then(
      ({ EndingReminder }) => {
        if (here) setReminder(() => EndingReminder);
      },
      // The app says by itself that it has to be read again (`vite:preloadError`).
      () => {},
    );
    return () => {
      here = false;
    };
  }, [wanted]);
  return Reminder ? <Reminder endsAt={endsAt} /> : null;
}
