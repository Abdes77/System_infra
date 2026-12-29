// From the list to the conversation (TUI17): the pressed row goes away with its page, and the browser
// would leave the keyboard at the top of the next one. The list notes the lead that was opened, and
// its conversation takes the focus, once.
let opened: string | null = null;

export function noteOpened(leadId: string): void {
  opened = leadId;
}

/** Whether `leadId` was opened from the list just now; true for the first who asks. */
export function takeOpened(leadId: string): boolean {
  if (opened !== leadId) return false;
  opened = null;
  return true;
}
