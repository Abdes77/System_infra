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
