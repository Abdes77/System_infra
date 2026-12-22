export interface WatchVerdict {
  accountId: string;
  verdict: 'ok' | 'near' | 'pause';
  cause: 'limit' | 'total' | 'funds' | 'blind' | null;
  knownMinor: number;
  couldComeMinor: number;
  nextCheckMinutes: 15 | 60 | 180;
}
