// Whether the blocks below stand on a surface that only shows (a screen the assistant made): there
// a text is words without links, and the tabs leave the browser's address alone. Set by the
// surface that draws the blocks, never by a block or its settings.
import { createContext } from 'react';

export const ShowOnlyContext = createContext(false);
ShowOnlyContext.displayName = 'ShowOnlyContext';
