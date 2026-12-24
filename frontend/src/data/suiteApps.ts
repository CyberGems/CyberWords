import suiteManifest from './suite.json';

/**
 * The other published CyberGems apps shown in the About view and the tray
 * menu.
 *
 * Identity only: the one-line description is a user-facing string and lives in
 * every shipped catalog as `suiteAppShort.<slug>`. The manifest is the
 * canonical suite catalog, copied verbatim from CyberLauncher's
 * `public/assets/suite/suite.json`; only slug, name and site are taken from
 * it. The icons are local copies of the official cyan/teal PNGs in
 * `public/suite/`, refreshed from the app repositories by the About icon
 * workflow.
 */
interface ManifestApp {
  slug: string;
  name: string;
  site: string;
}

const APPS: readonly ManifestApp[] = suiteManifest.apps;

export interface SuiteApp {
  slug: string;
  name: string;
  site: string;
  icon: string;
}

export const SUITE_APPS: SuiteApp[] = APPS.map((app) => ({
  slug: app.slug,
  name: app.name,
  site: app.site,
  icon: `/suite/${app.slug}.png`,
}));
