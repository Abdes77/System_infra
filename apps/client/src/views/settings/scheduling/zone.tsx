// The time zone of the hours: a searchable list of the browser's zones, in a dialog. Made of parts
// the shell already holds: the command menu and the popover of `@erp/ui` would grow its first load.
import { useTranslation } from '@erp/i18n';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Input, Label } from '@erp/ui';
import { useMemo, useState } from 'react';
import { CONTROL, FieldError, fieldId, invalidProps } from './fields';
import { matchingZones, type Problem, timeZones } from './model';

export function TimeZoneField({
  value,
  saved,
  problem,
  onChange,
}: {
  value: string;
  /** The stored zone, offered even when the browser's list does not have it. */
  saved: string;
  problem: Problem | undefined;
  onChange(zone: string): void;
}) {
  const { t } = useTranslation('meetings');
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const zones = useMemo(() => (open ? timeZones(saved, value) : []), [open, saved, value]);
  const found = matchingZones(zones, search);
  const id = fieldId('timeZone');
  const show = (next: boolean) => {
    setSearch('');
    setOpen(next);
  };
  const choose = (zone: string) => {
    onChange(zone);
    show(false);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <Label id={`${id}-label`} htmlFor={id}>
        {t('settings.zone.label')}
      </Label>
      <Button
        id={id}
        type="button"
        variant="outline"
        className={`${CONTROL} w-full max-w-80 justify-start font-normal`}
        aria-labelledby={`${id}-label ${id}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => show(true)}
        {...invalidProps(problem)}
      >
        {value}
      </Button>
      <FieldError problem={problem} />
      <Dialog open={open} onOpenChange={show}>
        <DialogContent
          closeLabel={t('book.close')}
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            // A dialog without a trigger of its own would leave the keyboard nowhere.
            e.preventDefault();
            document.getElementById(id)?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('settings.zone.label')}</DialogTitle>
          </DialogHeader>
          <Input
            type="search"
            className={CONTROL}
            aria-label={t('settings.zone.search')}
            placeholder={t('settings.zone.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              // Without a search the first of the list is nobody's choice.
              const first = search.trim() ? found[0] : undefined;
              if (e.key === 'Enter' && first) {
                e.preventDefault();
                choose(first);
              }
            }}
          />
          <ul className="max-h-[45vh] overflow-y-auto p-1">
            {found.map((zone) => (
              <li key={zone}>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full justify-start font-normal max-md:h-11"
                  aria-current={zone === value || undefined}
                  onClick={() => choose(zone)}
                >
                  {zone}
                </Button>
              </li>
            ))}
          </ul>
          {found.length === 0 ? (
            <p role="status" className="text-sm text-muted-foreground">
              {t('settings.zone.none')}
            </p>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
