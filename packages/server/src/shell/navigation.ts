// The navigation in force for one member (autobuild/designs/vanyre/BRIEF.md section 6): the
// member's own choice for a device class when the workspace stored one, else the workspace's
// (`shell.navigation.desktop`, `shell.navigation.mobile`, resolved default -> preset -> tenant).
import type { ModuleSettingsReader } from '../settings-module/index.ts';
import {
  type MemberNavigation,
  NAVIGATION_DESKTOP,
  NAVIGATION_MEMBERS,
  NAVIGATION_MOBILE,
  type NavigationMode,
  SHELL_MODULE,
} from './settings.ts';

export interface NavigationInForce {
  desktop: NavigationMode;
  mobile: NavigationMode;
}

/** The navigation `userId` sees, read through the request's settings reader. */
export async function navigationOf(
  reader: Pick<ModuleSettingsReader, 'value'>,
  userId: string,
): Promise<NavigationInForce> {
  const [desktop, mobile, members] = await Promise.all([
    reader.value<NavigationMode>(SHELL_MODULE, NAVIGATION_DESKTOP),
    reader.value<NavigationMode>(SHELL_MODULE, NAVIGATION_MOBILE),
    reader.value<readonly MemberNavigation[]>(SHELL_MODULE, NAVIGATION_MEMBERS),
  ]);
  const own = members.find((member) => member.user === userId);
  return { desktop: own?.desktop ?? desktop, mobile: own?.mobile ?? mobile };
}

/** The side menu on both device classes: what the shell shows without a choice. */
export const DEFAULT_NAVIGATION: NavigationInForce = Object.freeze({
  desktop: 'side',
  mobile: 'side',
});

/**
 * As `navigationOf`, for `me.get`: a failed read answers the default and is logged, never thrown.
 * The navigation is how the shell looks; who is signed in must be answered without it.
 */
export async function navigationOrDefault(
  reader: Pick<ModuleSettingsReader, 'value'>,
  userId: string,
  tenantId: string,
): Promise<NavigationInForce> {
  try {
    return await navigationOf(reader, userId);
  } catch (error) {
    console.warn('shell.navigation.read_failed', {
      tenantId,
      error: error instanceof Error ? error.message : String(error),
    });
    return DEFAULT_NAVIGATION;
  }
}
