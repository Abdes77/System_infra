// The small parts the sections of Settings, Scheduling share: the id of a field by its path, its
// error, a section and its card.
import { useTranslation } from '@erp/i18n';
import type { ReactNode } from 'react';
import type { Problem } from './model';

export const fieldId = (path: string): string => `scheduling-${path}`;
export const errorId = (path: string): string => `${fieldId(path)}-error`;

export type ProblemAt = (path: string) => Problem | undefined;

/** `aria-invalid` and the error's id for the control of `path`. */
export function invalidProps(problem: Problem | undefined) {
  return problem
    ? { 'aria-invalid': true, 'aria-describedby': errorId(problem.path) }
    : { 'aria-invalid': false };
}

export function FieldError({ problem }: { problem: Problem | undefined }) {
  const { t } = useTranslation('meetings');
  if (!problem) return null;
  return (
    <p id={errorId(problem.path)} className="text-[13px] text-destructive">
      {t(`settings.problem.${problem.key}`, problem.params ?? {})}
    </p>
  );
}

export const CARD = 'rounded-[12px] border border-border bg-card px-4 py-3.5 md:px-5 md:py-4';
/** Inputs are 36 px high, 44 px on the phone. */
export const CONTROL = 'h-9 max-md:h-11';
/** A checkbox is small: on the phone its label is what a finger hits. */
export const CHECK_LABEL = 'max-md:min-h-11';

export function Section({
  name,
  title,
  intro,
  children,
}: {
  name: string;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`scheduling-${name}-title`} className="flex flex-col gap-3">
      <div>
        <h2 id={`scheduling-${name}-title`} className="text-base font-bold">
          {title}
        </h2>
        <p className="text-[13px] text-muted-foreground">{intro}</p>
      </div>
      <div className={CARD}>{children}</div>
    </section>
  );
}
