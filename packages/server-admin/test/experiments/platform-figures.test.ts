// The stories of how a unit gets into the totals and of totals handed in (TAB2S01b), told to the platform home.
import { afterAll, beforeAll } from 'vitest';
import { tellFigureStories } from './figure-stories/tell.ts';
import { type FiguresPlatformHome, figuresPlatformHome } from './figures-platform-home.ts';

let home: FiguresPlatformHome;
beforeAll(() => {
  home = figuresPlatformHome();
});
afterAll(() => home.close());

tellFigureStories(() => home, 'platform', ['units', 'handed']);
