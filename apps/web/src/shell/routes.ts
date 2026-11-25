/**
 * Where the app's pages are, and which screen each belongs to. Pure, so `update`, the view and
 * the tests share it.
 */

/** Every page the app has. Anything else goes back to the front door. */
const PAGES: ReadonlyArray<RegExp> = [
  /^\/$/, /^\/compose$/, /^\/read\/[^/]+$/, /^\/library$/, /^\/studio(\/[^/]+)?$/,
  /^\/practice$/, /^\/voices$/, /^\/settings$/, /^\/linux$/, /^\/auth$/,
];

/** The router matched with or without one trailing slash, as React Router did. */
const trimmed = (pathname: string) => (pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname).toLowerCase();

export const isPage = (pathname: string) => PAGES.some((page) => page.test(trimmed(pathname)));

export const isPractice = (pathname: string) => trimmed(pathname) === "/practice";
export const isAuth = (pathname: string) => trimmed(pathname) === "/auth";
/** The Web Share Target: what the share sheet sends, on its way into the Reader. */
export const isShare = (pathname: string) => trimmed(pathname) === "/read/new";
export const isReader = (pathname: string) => pathname.startsWith("/read/");
export const isStudio = (pathname: string) => /^\/studio(\/[^/]+)?$/.test(trimmed(pathname));
export const isSettings = (pathname: string) => trimmed(pathname) === "/settings";
export const isLinux = (pathname: string) => trimmed(pathname) === "/linux";
export const isLibrary = (pathname: string) => trimmed(pathname) === "/library";

export type IconName = "compose" | "library" | "voices" | "studio" | "practice" | "settings";

export interface Screen {
  readonly to: string;
  readonly label: string;
  readonly icon: IconName;
}

/** Adding a document. A wide screen keeps it at the front door; a phone opens on the Library instead. */
export const COMPOSE: Screen = { to: "/compose", label: "Compose", icon: "compose" };
export const LIBRARY: Screen = { to: "/library", label: "Library", icon: "library" };
/** Everything that is not the library: reached by an icon, on the sidebar's foot or a phone's bottom bar. */
export const SCREENS: ReadonlyArray<Screen> = [
  { to: "/voices", label: "Voices", icon: "voices" },
  { to: "/studio", label: "Studio", icon: "studio" },
  { to: "/practice", label: "Practice", icon: "practice" },
  { to: "/settings", label: "Settings", icon: "settings" },
];

/** The front door is Compose on a screen wide enough to show the sidebar, and the Library on a phone. */
export const isCurrent = (screen: Screen, pathname: string, phone: boolean) =>
  pathname === screen.to || pathname.startsWith(`${screen.to}/`) || (pathname === "/" && screen === (phone ? LIBRARY : COMPOSE));

/** Wide enough for a title and when it was added, the way a list of documents reads. */
export const RAIL_WIDTH = 300;
