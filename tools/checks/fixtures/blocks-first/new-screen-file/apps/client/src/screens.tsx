import { type AnyRoute, createRoute } from '@tanstack/react-router';

export const screenPath = (file: string) =>
  `/${file.slice(file.lastIndexOf('/') + 1, -4).split('.').join('/')}`;

export function screenRoutes(modules: Record<string, () => Promise<unknown>>, parent: AnyRoute) {
  return Object.entries(modules).map(([file, importer]) => {
    const path = screenPath(file);
    return createRoute({ getParentRoute: () => parent, path, loader: importer, component: Screen });
  });
}

function Screen() {
  return null;
}
