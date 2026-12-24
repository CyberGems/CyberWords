export interface SuiteApp {
  slug: string;
  name: string;
  site: string;
  icon: string;
}

/**
 * The other published CyberGems apps shown in the About view.
 *
 * Identity only: the one-line description is a user-facing string and lives in
 * every shipped catalog as `suiteAppShort.<slug>`. The icons are local copies
 * of the official cyan/teal PNGs in `public/suite/`, refreshed from the app
 * repositories by the About icon workflow.
 */
export const SUITE_APPS: SuiteApp[] = [
  {
    slug: 'cyberclock',
    name: 'CyberClock',
    site: 'https://cybergems.org/apps/cyberclock/',
    icon: '/suite/cyberclock.png',
  },
  {
    slug: 'cyberfeeds',
    name: 'CyberFeeds',
    site: 'https://cybergems.org/apps/cyberfeeds/',
    icon: '/suite/cyberfeeds.png',
  },
  {
    slug: 'cyberlauncher',
    name: 'CyberLauncher',
    site: 'https://cybergems.org/apps/cyberlauncher/',
    icon: '/suite/cyberlauncher.png',
  },
  {
    slug: 'cybermanager',
    name: 'CyberManager',
    site: 'https://cybergems.org/apps/cybermanager/',
    icon: '/suite/cybermanager.png',
  },
  {
    slug: 'cybernotes',
    name: 'CyberNotes',
    site: 'https://cybergems.org/apps/cybernotes/',
    icon: '/suite/cybernotes.png',
  },
  {
    slug: 'cyberpaste',
    name: 'CyberPaste',
    site: 'https://cybergems.org/apps/cyberpaste/',
    icon: '/suite/cyberpaste.png',
  },
  {
    slug: 'cybersnap',
    name: 'CyberSnap',
    site: 'https://cybergems.org/apps/cybersnap/',
    icon: '/suite/cybersnap.png',
  },
  {
    slug: 'cybertray',
    name: 'CyberTray',
    site: 'https://cybergems.org/apps/cybertray/',
    icon: '/suite/cybertray.png',
  },
  {
    slug: 'cyberviewer',
    name: 'CyberViewer',
    site: 'https://cybergems.org/apps/cyberviewer/',
    icon: '/suite/cyberviewer.png',
  },
  {
    slug: 'cyberwall',
    name: 'CyberWall',
    site: 'https://cybergems.org/apps/cyberwall/',
    icon: '/suite/cyberwall.png',
  },
];
