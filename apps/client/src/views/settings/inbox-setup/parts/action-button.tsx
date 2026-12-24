// The button of every action in these pages. It is never `disabled`: a button that holds the focus
// keeps it while it works, and one that is off can still be reached and says why. Off or working,
// it is `aria-disabled` and its click does nothing (a submit button then submits nothing either).
import { Button, cn } from '@erp/ui';
import type { ComponentProps, ReactNode } from 'react';

type ActionButtonProps = Omit<ComponentProps<typeof Button>, 'disabled' | 'aria-disabled'> & {
  /** The action is on its way: `workingLabel` stands in the button and presses are ignored. */
  working?: boolean;
  workingLabel?: ReactNode;
  /** The id of the text that says why the button is off; undefined while it is on. */
  offBecause?: string | undefined;
};

export function ActionButton({
  working = false,
  workingLabel,
  offBecause,
  type = 'button',
  className,
  children,
  onClick,
  ...props
}: ActionButtonProps) {
  const still = working || offBecause !== undefined;
  return (
    <Button
      {...props}
      type={type}
      aria-disabled={still || undefined}
      aria-describedby={offBecause ?? props['aria-describedby']}
      className={cn(
        'font-semibold aria-disabled:opacity-50 max-md:h-11',
        still && 'cursor-not-allowed',
        className,
      )}
      onClick={(event) => {
        if (still) event.preventDefault();
        else onClick?.(event);
      }}
    >
      {working && workingLabel !== undefined ? workingLabel : children}
    </Button>
  );
}
