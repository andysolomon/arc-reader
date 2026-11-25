/**
 * The React that is left: one root that draws the screens which have not moved to Foldkit yet,
 * and the sidebar's documents, the player and pull to reload, each into the slot the Foldkit
 * shell leaves for it (../islands.ts). One root keeps them in one React tree, so they share the
 * router, the voices' pictures and the clipboard import as they did inside the React shell.
 */
import { StrictMode, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { Route, Router, Routes, useLocation, useParams, useSearchParams, type NavigationType } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { AvatarProvider } from "../../components/AvatarProvider";
import { PlayerHost } from "../../components/PlayerHost";
import { PullToRefresh } from "../../components/PullToRefresh";
import { SidebarLibrary } from "../../components/SidebarLibrary";
import { useHistoryTrail } from "../../hooks/useBack";
import { ClipboardImportContext, useClipboardImportController } from "../../hooks/useClipboardImport";
import { Compose } from "../../routes/Compose";
import { LibraryPage } from "../../routes/Library";
import { LinuxPage } from "../../routes/Linux";
import { Reader } from "../../routes/Reader";
import { SettingsPage } from "../../routes/Settings";
import { Dubbing } from "../../components/studio/Dubbing";
import { ModelTerms } from "../../components/studio/ModelTerms";
import { RerecordVoice } from "../../components/studio/RerecordVoice";
import { Transcription } from "../../components/studio/Transcription";
import { VoiceGallery } from "../../components/studio/VoiceGallery";
import { VoiceWorkshop } from "../../components/studio/VoiceWorkshop";
import { toolOf } from "../../studio/view";
import { VoicesPage } from "../../routes/Voices";
import { useLinkToasts } from "../../state/links";
import * as history from "../history";
import * as islands from "../islands";
import { navigator } from "./router";

/**
 * The front door. A phone opens on its documents; a wider screen already lists them in the
 * sidebar, so it opens ready to add one. Decided once per visit, so turning or resizing the
 * screen never swaps the page under you.
 */
function Home() {
  const [phone] = useState(() => window.matchMedia("(max-width: 639.98px)").matches);
  return phone ? <LibraryPage /> : <Compose />;
}

/** The screens still drawn by React. Practice, sign-in, the share page and Studio's frame are the shell's own; an unknown page is sent home by the shell. */
function Pages() {
  return (
    <Routes>
      <Route index element={<Home />} />
      <Route path="/compose" element={<Compose />} />
      <Route path="/read/:id" element={<Reader />} />
      <Route path="/library" element={<LibraryPage />} />
      <Route path="/voices" element={<VoicesPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/linux" element={<LinuxPage />} />
      <Route path="*" element={null} />
    </Routes>
  );
}

/** The selected Studio tool, under the shell's Studio frame. */
function StudioTool() {
  const { tool } = useParams();
  const selected = toolOf(`/studio/${tool ?? ""}`);
  // Voices links "Re-record" here with the clone's id.
  const [params] = useSearchParams();
  const rerecording = selected === "clone" ? params.get("voice") : null;
  return (
    <>
      <ModelTerms />
      {selected === "gallery" ? <VoiceGallery /> : rerecording ? <RerecordVoice key={rerecording} id={rerecording} /> : selected === "clone" || selected === "design" ? <VoiceWorkshop key={selected} mode={selected} /> : selected === "dub" ? <Dubbing /> : <Transcription key={selected} dictate={selected === "dictate"} />}
    </>
  );
}

function Slots({ slots }: { slots: islands.Slots }) {
  useHistoryTrail();
  useLinkToasts();
  const { pathname } = useLocation();
  const clipboard = useClipboardImportController(pathname !== "/auth");
  // Pull to reload works on the shell's <main>, which scrolls the pages.
  const pullTarget = useMemo(() => ({ current: slots.pull?.closest("main") ?? null }), [slots.pull]);
  const into = (slot: islands.Slot, children: ReactNode) => {
    const element = slots[slot];
    return element ? createPortal(children, element, slot) : null;
  };
  return (
    <ClipboardImportContext.Provider value={clipboard}>
      {into("pull", <PullToRefresh target={pullTarget} />)}
      {into("sidebar", <SidebarLibrary />)}
      {into("page", <Pages />)}
      {into("studio-tool", <Routes><Route path="/studio" element={<StudioTool />} /><Route path="/studio/:tool" element={<StudioTool />} /></Routes>)}
      {into("player", <PlayerHost />)}
    </ClipboardImportContext.Provider>
  );
}

function Islands() {
  const place = useSyncExternalStore(history.subscribe, history.snapshot);
  const slots = useSyncExternalStore(islands.subscribe, islands.snapshot);
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}>
      <AvatarProvider>
        <Router location={place.location} navigationType={place.action as NavigationType} navigator={navigator}>
          <Slots slots={slots} />
        </Router>
      </AvatarProvider>
    </MotionConfig>
  );
}

/** Start React in `container`, which stays empty: everything it draws goes into the shell's slots. */
export function startIslands(container: HTMLElement) {
  createRoot(container).render(
    <StrictMode>
      <Islands />
    </StrictMode>,
  );
}
