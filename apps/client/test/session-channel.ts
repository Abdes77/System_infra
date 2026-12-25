// The other tabs of the browser, for the tests of the sign-in between tabs: a `BroadcastChannel`
// whose messages arrive at once and are kept, copied as a browser copies them.
import { vi } from 'vitest';

export class FakeTabs {
  static open = new Set<FakeTabs>();
  /** Every message of `erp.session`, whoever sent it. */
  static sent: unknown[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor(readonly name: string) {
    FakeTabs.open.add(this);
  }
  postMessage(message: unknown): void {
    const data = structuredClone(message);
    if (this.name === 'erp.session') FakeTabs.sent.push(data);
    for (const tab of FakeTabs.open) {
      if (tab !== this && tab.name === this.name) tab.onmessage?.({ data });
    }
  }
  addEventListener(): void {}
  removeEventListener(): void {}
  close(): void {
    FakeTabs.open.delete(this);
  }
}

/** A browser with no other tab yet; `tell` is a message of another tab. */
export function otherTab(): { tell(message?: unknown): void; sent: unknown[] } {
  FakeTabs.open.clear();
  FakeTabs.sent = [];
  vi.stubGlobal('BroadcastChannel', FakeTabs);
  const tab = new FakeTabs('erp.session');
  return { tell: (message) => tab.postMessage(message), sent: FakeTabs.sent };
}
