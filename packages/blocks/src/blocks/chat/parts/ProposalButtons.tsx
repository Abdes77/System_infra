// The buttons of the card of a proposed change, and where the focus goes when they do. A press
// disables them, and a browser takes the focus from a disabled button: it comes back to the button
// when it can be pressed again, and goes to the card's state line when the button is gone.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import {
  type ComponentProps,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import type { Decision } from '../decisions.ts';
import { focusIsLost } from '../focus.ts';

export interface CardFocus {
  /** The line that says how the proposal stands. */
  state: RefObject<HTMLParagraphElement | null>;
  /** The button that was pressed with the focus on it. */
  pressed: RefObject<HTMLButtonElement | null>;
  /** The whole card is going: its state line goes too. */
  leaving: RefObject<boolean>;
}

const QUIET = { preventScroll: true } as const;

/** Hands the focus of a card that goes to the message it stood in. */
export function useCardFocus(card: RefObject<HTMLElement | null>): CardFocus {
  const state = useRef<HTMLParagraphElement>(null);
  const pressed = useRef<HTMLButtonElement>(null);
  const leaving = useRef(false);
  useLayoutEffect(() => {
    const el = card.current;
    leaving.current = false;
    return () => {
      leaving.current = true;
      const had =
        el?.contains(document.activeElement) || (pressed.current !== null && focusIsLost(el));
      if (had) el?.closest<HTMLElement>('[data-role]')?.focus(QUIET);
    };
  }, [card]);
  return useMemo(() => ({ state, pressed, leaving }), []);
}

function CardButton({
  focus,
  disabled = false,
  onClick,
  ...props
}: Omit<ComponentProps<typeof Button>, 'onClick'> & { focus: CardFocus; onClick(): void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      const { leaving, pressed, state } = focus;
      const mine = pressed.current === el;
      if (mine) pressed.current = null;
      if (leaving.current) return;
      if (document.activeElement === el || (mine && focusIsLost(el))) state.current?.focus(QUIET);
    };
  }, [focus]);
  useEffect(() => {
    const { pressed } = focus;
    if (disabled || pressed.current !== ref.current) return;
    pressed.current = null;
    if (focusIsLost(ref.current)) ref.current?.focus(QUIET);
  }, [disabled, focus]);
  return (
    <Button
      ref={ref}
      type="button"
      disabled={disabled}
      onClick={() => {
        focus.pressed.current = document.activeElement === ref.current ? ref.current : null;
        onClick();
      }}
      {...props}
    />
  );
}

export interface ProposalButtonsProps {
  focus: CardFocus;
  busy: Decision['busy'];
  /** Nothing can be pressed: a press is on its way, or its answer is being read. */
  disabled: boolean;
  /** Confirm was pressed before and its result is not known. */
  again: boolean;
  /** Set for what the card offers. */
  dismiss: (() => void) | null;
  confirm: (() => void) | null;
  check: (() => void) | null;
  ask: (() => void) | null;
  /** The one that stands out. */
  main: 'confirm' | 'ask' | null;
}

export function ProposalButtons({
  focus,
  busy,
  disabled,
  again,
  dismiss,
  confirm,
  check,
  ask,
  main,
}: ProposalButtonsProps) {
  const { t } = useTranslation('records');
  if (!dismiss && !confirm && !check && !ask) return null;
  const common = { focus, disabled };
  const confirmKey = busy === 'confirm' ? 'confirming' : again ? 'again' : 'confirm';
  return (
    <div className="flex w-full flex-wrap justify-end gap-2 border-t pt-3">
      {dismiss ? (
        <CardButton key="dismiss" variant="outline" onClick={dismiss} {...common}>
          {t(busy === 'dismiss' ? 'chat.proposal.dismissing' : 'chat.proposal.dismiss')}
        </CardButton>
      ) : null}
      {check ? (
        <CardButton key="check" variant="outline" onClick={check} {...common}>
          {t('chat.proposal.check')}
        </CardButton>
      ) : null}
      {confirm ? (
        <CardButton
          key="confirm"
          variant={main === 'confirm' ? 'default' : 'outline'}
          onClick={confirm}
          {...common}
        >
          {t(`chat.proposal.${confirmKey}`)}
        </CardButton>
      ) : null}
      {ask ? (
        <CardButton
          key="ask"
          variant={main === 'ask' ? 'default' : 'outline'}
          onClick={ask}
          {...common}
        >
          {t('chat.proposal.askAgain')}
        </CardButton>
      ) : null}
    </div>
  );
}
