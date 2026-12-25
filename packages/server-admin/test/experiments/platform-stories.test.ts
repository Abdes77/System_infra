// The 20 life stories and the 8 stories of the units (TAB1S02), told to the platform home.
import { afterAll, beforeAll } from 'vitest';
import { type PlatformHome, platformHome } from './platform-home.ts';
import { tellStories } from './stories/tell.ts';

let home: PlatformHome;
beforeAll(() => {
  home = platformHome();
});
afterAll(() => home.close());

tellStories(() => home, 'platform', ['life', 'units']);
