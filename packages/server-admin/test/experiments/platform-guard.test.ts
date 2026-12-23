// The stories of the guard told to the platform, group by group as its steps connect them.
import { afterAll } from 'vitest';
import { tellGuardStories } from './guard/tell.ts';
import { PlatformGuardHome } from './platform-guard-home.ts';

const home = new PlatformGuardHome();
afterAll(() => home.close());

tellGuardStories(home, 'platform', ['list', 'start']);
