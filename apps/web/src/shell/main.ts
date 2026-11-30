/**
 * ReadAloud's shell as a Foldkit application: The Elm Architecture on Effect. It owns the URL
 * and the frame around every screen; Practice runs inside it as a child program, and the
 * screens that are still React draw into slots it leaves for them. Definitions only; the page
 * boots it in src/main.tsx.
 *
 *   model.ts          Model + Messages (Schemas), and the World copied from the React stores
 *   routes.ts         the app's pages and screens
 *   history.ts        the one browser history the shell and React Router share
 *   islands.ts        the slots React draws into
 *   commands.ts       side effects as values
 *   subscriptions.ts  the stores, the screen's width, keys, the library's sync; Practice's own
 *   update.ts         update + init
 *   view.ts           the frame: sidebar, phone tab bar, banners, toast, keyboard sheet
 *   react/            the React root that fills the slots
 */
import { Runtime } from "foldkit";
import { Flags, Message, Model } from "./model";
import { managedResources, subscriptions } from "./subscriptions";
import { init, update } from "./update";
import { view } from "./view";

export { Flags, Message, Model } from "./model";
export { init, update } from "./update";
export { view } from "./view";

export const shellApplication = (container: HTMLElement | null) =>
  Runtime.makeApplication({
    Model, Flags, init, update, view, subscriptions, managedResources, container,
    routing: {
      onUrlRequest: (request) => Message.RequestedUrl({ request }),
      onUrlChange: (url) => Message.ChangedUrl({ url }),
    },
  });
