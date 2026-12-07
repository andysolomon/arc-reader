import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Link, useNavigate, useNavigationType } from "react-router-dom";
import { ArrowUp, Search, Play, RotateCw, Trash2, Zap, Check, Sparkles, Tag, Star, Speech, CalendarArrowDown, ArrowDownNarrowWide, ArrowDownWideNarrow, BookOpen, ChevronRight, ListPlus, ListChecks, X, HardDriveDownload, CloudCheck, CloudOff, CloudUpload, RefreshCw, LoaderCircle } from "lucide-react";
import { Button, EmptyState, IconButton, Input, ProgressRing, VoiceServiceName, fmtTime, cn } from "@readaloud/ui";
import { voiceSource } from "../data/voices";
import { getVoice, useVoices } from "../state/voices";
import { searchable, useLibrary, type LibraryItem } from "../state/library";
import { useSettings } from "../state/settings";
import { usePlayer } from "../state/player";
import { usePreparation } from "../state/preparation";
import { toast } from "../state/toast";
import { agoLabel, dateLabel } from "../lib/dates";
import { listenTo, openDocument } from "../lib/openDoc";
import { FOCUS_SEARCH_EVENT } from "../shell/shortcuts";
import { useBreakpoint, useIsTouch } from "../hooks/useMedia";
import { audioCache } from "../lib/db";
import { syncLibrary, useLibrarySync } from "../lib/librarySync";
import { ICON_ON, IconMenu, MenuAction, MenuDivider, MenuGroup, MenuOption } from "../components/IconMenu";
import { PreparationDetails, PreparationQueue, PrepareDialog, PreparedStatus, ShelfSummary, type Reading } from "../components/LibraryPreparation";
import { useCategories } from "../state/categories";
import { useJev } from "../state/llm";
import { useFavorites } from "../state/favorites";
import { usePremiumContext } from "../state/premium";
import { estimatePremium, type PremiumEstimate } from "../lib/premiumEstimate";
import { PREMIUM_FIT_LABELS, hasPremiumFit } from "../lib/premiumFit";
import { formatUsd } from "../lib/usage";
import { catalogue } from "../lib/postTitle";
import { entriesOf, finished, nextInSeries, nextUnread, seriesOf, shelves, useBooks, type LibraryEntry, type Series, type Shelf } from "../state/books";
import { BookMark, DocMark, SeriesMark } from "../components/SourceMark";
import { partNames } from "../lib/book";
import { ExportAudioDialog } from "../components/AudioExport";
import type { DocRecord } from "../lib/db";

/** The author the documents share, for an audiobook's tags. */
const authorOf = (documents: DocRecord[]) => {
  const authors = new Set(documents.map((rec) => catalogue(rec).author).filter(Boolean));
  return authors.size === 1 ? [...authors][0] : undefined;
};

/** Category filter value for documents not yet on a shelf */
const UNCATEGORIZED = "\u0000uncategorized";

const SORTS = [["created", "Newest first"], ["shortest", "Shortest first"], ["longest", "Longest first"]] as const;

/** Books left open stay open while you go and read a chapter. */
const openBooks = new Set<string>();

/** How the Library was left, so stepping back from a document lands on the same row. */
const left = { q: "", vf: null as string | null, cf: null as string | null, favoritesOnly: false, top: 0 };

/** A click on a row is for the row (open its document, or pick it while selecting) unless it landed on one of the row's own controls or finished a text selection. */
const opensDocument = (e: MouseEvent<HTMLElement>) => !(e.target as Element).closest("button, a, input, label") && !window.getSelection()?.toString();

export function LibraryPage() {
  const navigate = useNavigate();
  const bp = useBreakpoint();
  const touch = useIsTouch();
  const { items, loaded, refresh, remove } = useLibrary();
  const libView = useSettings((s) => s.libView);
  const libSort = useSettings((s) => s.libSort);
  const set = useSettings((s) => s.set);
  const defaultVoice = useSettings((s) => s.voice);
  const openaiModel = useSettings((s) => s.openaiModel);
  const voices = useVoices((s) => s.voices);
  const hasDoc = usePlayer((s) => !!s.doc);
  const sync = useLibrarySync();
  // Back and forward return to the Library as it was; arriving any other way starts it afresh.
  const returning = useNavigationType() === "POP";
  const [q, setQ] = useState(returning ? left.q : "");
  const [vf, setVf] = useState<string | null>(returning ? left.vf : null);
  const [cf, setCf] = useState<string | null>(returning ? left.cf : null);
  const [favoritesOnly, setFavoritesOnly] = useState(returning && left.favoritesOnly);
  const [filing, setFiling] = useState(false);
  const jevReady = useJev((s) => !!s.config?.configured);
  // Selecting is a mode: rows show no checkboxes until you ask to pick several, and it ends once they are queued.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const stopSelecting = useCallback(() => { setSelecting(false); setSelected(new Set()); }, []);
  const [prepareIds, setPrepareIds] = useState<string[] | null>(null);
  const [deviceVoice, setDeviceVoice] = useState<string>();
  const closePrepare = useCallback(() => { setPrepareIds(null); setDeviceVoice(undefined); }, []);
  const [details, setDetails] = useState<Reading | null>(null);
  const [exporting, setExporting] = useState<{ title: string; author?: string; album?: string; documents: DocRecord[] } | null>(null);
  const closeExport = useCallback(() => setExporting(null), []);
  const closeDetails = useCallback(() => setDetails(null), []);
  const detailsItem = details ? items.find((it) => it.rec.id === details.docId) : undefined;
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Once a screen's worth has scrolled away, a button offers the way back up.
  const [farDown, setFarDown] = useState(false);
  const onScroll = (el: HTMLElement) => {
    left.top = el.scrollTop;
    setFarDown(el.scrollTop > el.clientHeight);
  };
  const toTop = () => {
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scrollRef.current?.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
    // The button goes away at the top, so focus lands where the page starts rather than nowhere.
    headingRef.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    if (returning && scrollRef.current) { scrollRef.current.scrollTop = left.top; onScroll(scrollRef.current); }
    else left.top = 0;
    // Only how the Library was entered matters.
  }, []);
  useEffect(() => { Object.assign(left, { q, vf, cf, favoritesOnly }); }, [q, vf, cf, favoritesOnly]);
  useEffect(() => {
    void refresh();
  }, [refresh, voices, openaiModel]);
  useEffect(() => { void useJev.getState().load(); }, []);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = audioCache.subscribe(() => {
      if (!timer) timer = setTimeout(() => { timer = undefined; void refresh(); }, 100);
    });
    return () => { unsubscribe(); clearTimeout(timer); };
  }, [refresh]);
  useEffect(() => {
    const on = () => searchRef.current?.focus();
    window.addEventListener(FOCUS_SEARCH_EVENT, on);
    return () => window.removeEventListener(FOCUS_SEARCH_EVENT, on);
  }, []);

  useEffect(() => {
    if (!selecting || prepareIds) return;
    const on = (e: KeyboardEvent) => { if (e.key === "Escape") stopSelecting(); };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [selecting, prepareIds, stopSelecting]);

  const usedVoices = useMemo(() => Array.from(new Set(items.flatMap((i) => [i.rec.voice ?? defaultVoice, ...i.prepared.map((v) => v.voiceId)]))), [items, defaultVoice]);
  const voiceName = (id: string) => voices.find((v) => v.id === id)?.name ?? items.flatMap((i) => i.prepared).find((v) => v.voiceId === id)?.name ?? getVoice(id).name;
  const sourceOf = (id: string) => voiceSource(items.flatMap((it) => it.prepared).find((v) => v.voiceId === id) ?? getVoice(id));
  /** How many documents each voice reads or has prepared: what choosing it would show. */
  const voiceCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of items) for (const id of new Set([it.rec.voice ?? defaultVoice, ...it.prepared.map((v) => v.voiceId)])) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
  }, [items, defaultVoice]);
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of items) if (it.rec.category) counts.set(it.rec.category.name, (counts.get(it.rec.category.name) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [items]);
  const uncategorized = items.filter((it) => !it.rec.category);
  const favorites = useMemo(() => items.filter((it) => it.rec.favoritedAt), [items]);
  const premium = usePremiumContext();
  const estimates = useMemo(() => new Map(favorites.map((it) => [it.rec.id, estimatePremium(it.rec, premium.calibration, { explainable: premium.explainable })])), [favorites, premium]);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter((it) => {
      if (favoritesOnly && !it.rec.favoritedAt) return false;
      const v = it.rec.voice ?? defaultVoice;
      if (vf && v !== vf && !it.prepared.some((p) => p.voiceId === vf)) return false;
      if (cf && (cf === UNCATEGORIZED ? !!it.rec.category : it.rec.category?.name !== cf)) return false;
      if (!needle) return true;
      return searchable(it).includes(needle);
    });
  }, [items, q, vf, cf, favoritesOnly, defaultVoice]);
  const library = useMemo(() => shelves(items), [items]);
  const librarySeries = useMemo(() => seriesOf(library), [library]);
  const entries = useMemo(() => {
    const list = entriesOf(filtered);
    // Items arrive newest first; equal durations keep that order.
    if (libSort === "created") return list;
    const length = (entry: LibraryEntry) => entry.kind === "doc" ? entry.it.duration : entry.duration;
    return list.sort((a, b) => libSort === "shortest" ? length(a) - length(b) : length(b) - length(a));
  }, [filtered, libSort]);
  const [, setOpened] = useState(0);
  const toggleBook = (id: string) => {
    if (!openBooks.delete(id)) openBooks.add(id);
    setOpened((n) => n + 1);
  };
  const fileUncategorized = async () => {
    setFiling(true);
    try {
      const filed = await useCategories.getState().suggestAll(uncategorized.map((it) => it.rec));
      const missed = uncategorized.length - filed;
      toast(missed ? `Jev filed ${filed} of ${uncategorized.length}. Open a document's details to retry.` : `Jev filed ${filed} ${filed === 1 ? "document" : "documents"}`);
    } finally {
      setFiling(false);
    }
  };

  const grid = bp === "md" || libView === "grid";
  // Fingers get the full 44px; a pointer can do with less.
  const size = touch ? 44 : 36;
  const glyph = touch ? 20 : 18;
  const SortIcon = libSort === "created" ? CalendarArrowDown : libSort === "longest" ? ArrowDownWideNarrow : ArrowDownNarrowWide;
  const syncLabel = sync.status === "synced" ? "Shared library · Synced" : sync.status === "syncing" ? "Shared library · Syncing…" : sync.pending ? "Saved on this device · Waiting to sync" : "Server unavailable · Showing saved library";
  const documentCount = sync.status === "synced" ? sync.documents : items.length;
  /** The filters in force, each removable where the list starts. */
  const narrowed = [
    favoritesOnly && { name: "Favorites", label: <span className="inline-flex items-center gap-1.5"><Star size={12} strokeWidth={1.5} fill="currentColor" className="text-accent" aria-hidden />Favorites</span>, clear: () => setFavoritesOnly(false) },
    vf !== null && { name: voiceName(vf), label: <VoiceServiceName source={sourceOf(vf)}>{voiceName(vf)}</VoiceServiceName>, clear: () => setVf(null) },
    cf !== null && { name: cf === UNCATEGORIZED ? "Uncategorized" : cf, label: cf === UNCATEGORIZED ? "Uncategorized" : cf, clear: () => setCf(null) },
  ].filter((filter) => !!filter);
  const narrowing = narrowed.length > 0 || q.trim() !== "";
  const selectedItems = items.filter((it) => selected.has(it.rec.id));
  const allVisibleSelected = filtered.length > 0 && filtered.every((it) => selected.has(it.rec.id));
  const toggleSelected = (id: string) => {
    setSelecting(true);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const toggleVisible = () => setSelected((prev) => {
    const next = new Set(prev);
    for (const it of filtered) { if (allVisibleSelected) next.delete(it.rec.id); else next.add(it.rec.id); }
    return next;
  });

  const act = {
    open: (it: LibraryItem) => void openDocument(it.rec, navigate, { resume: it.progress < 1 }),
    resume: (it: LibraryItem) => void listenTo(it.rec, navigate, { resume: it.progress < 1 }),
    revoice: (it: LibraryItem) => navigate(`/voices?for=${it.rec.id}`),
    prepare: (it: LibraryItem) => setPrepareIds([it.rec.id]),
    details: setDetails,
    favorite: (it: LibraryItem) => {
      void useFavorites.getState().toggle(it.rec);
      toast(it.rec.favoritedAt ? "Removed from favorites" : "Added to favorites · estimating a premium read");
    },
    toggleSelected,
    del: async (it: LibraryItem) => {
      if (usePlayer.getState().doc?.id === it.rec.id) usePlayer.getState().close();
      await remove(it.rec.id);
      toast("Removed from library");
    },
  };

  /** A series as the whole library has it, whatever the filters leave of it. */
  const seriesProps = (series: Series) => {
    const whole = librarySeries.get(series.volumes[0].shelf.id) ?? series;
    const documents = whole.volumes.flatMap(({ shelf }) => shelf.items.map((it) => it.rec));
    return {
      series, whole, grid, open: openBooks.has(series.id), onToggle: () => toggleBook(series.id), onContinue: () => act.resume(nextInSeries(whole)),
      onExport: () => setExporting({ title: whole.title, author: authorOf(documents), documents }),
    };
  };
  const bookProps = (shelf: Shelf) => {
    const whole = library.get(shelf.id) ?? shelf;
    const source = whole.items.find((it) => it.rec.book?.contents) ?? whole.items.find((it) => it.rec.meta?.url);
    return {
      shelf, whole, grid, open: openBooks.has(shelf.id),
      onToggle: () => toggleBook(shelf.id),
      onContinue: () => act.resume(nextUnread(whole)),
      onPrepare: () => setPrepareIds(whole.items.map((it) => it.rec.id)),
      onExport: () => {
        const documents = whole.items.map((it) => it.rec);
        const series = [...librarySeries.values()].find((sr) => sr.volumes.some((v) => v.shelf.id === whole.id));
        setExporting({ title: whole.title, author: authorOf(documents), album: series?.title, documents });
      },
      onComplete: source ? () => void useBooks.getState().complete(source.rec) : undefined,
    };
  };

  const row = (it: LibraryItem, inBook = false) => grid
    ? <CardItem key={it.rec.id} it={it} inBook={inBook} defaultVoice={defaultVoice} selecting={selecting} selected={selected.has(it.rec.id)} estimate={estimates.get(it.rec.id)} {...act} />
    : <Row key={it.rec.id} it={it} inBook={inBook} touch={touch} defaultVoice={defaultVoice} selecting={selecting} selected={selected.has(it.rec.id)} estimate={estimates.get(it.rec.id)} {...act} />;
  /** A book's chapters under its name; a volume goes by the part of its title its series doesn't already say. */
  const book = (shelf: Shelf, title?: string) => (
    <BookGroup key={shelf.id} {...bookProps(shelf)} title={title}>
      {shelf.items.map((it) => row(it, true))}
    </BookGroup>
  );

  return (
    <>
    <section ref={scrollRef} onScroll={(e) => onScroll(e.currentTarget)} data-screen="library" className="min-h-0 flex-1 overflow-y-auto px-5 pt-3 sm:px-10 sm:pt-10 animate-fadein" style={{ paddingBottom: hasDoc ? 160 : 64 }}>
      <div className="mx-auto flex max-w-[880px] flex-col gap-4">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-1 items-baseline gap-2.5 sm:flex-none">
            <h1 ref={headingRef} tabIndex={-1} className="m-0 font-serif text-[26px] font-medium focus:outline-none">Library</h1>
            {loaded && items.length > 0 && (
              <span className="truncate text-[13px] tabular-nums text-fg2" aria-label={sync.status === "synced" ? "Synced document count" : undefined}>
                {narrowing ? `${filtered.length} of ${items.length}` : documentCount} {documentCount === 1 ? "document" : "documents"}
              </span>
            )}
          </div>
          {/* On a phone the search and its filters take the second line; from a tablet up everything shares one, and the search gives way first. */}
          <div className="order-last -mr-2 flex min-w-0 basis-full items-center gap-1 sm:order-none sm:mr-0 sm:flex-1 sm:basis-0 sm:justify-end">
            <Input ref={searchRef} leading={<Search size={16} strokeWidth={1.5} aria-hidden />} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search  /" aria-label="Search library" wrapperClassName={cn("min-w-0 flex-1 sm:max-w-[240px]", touch && "h-10")} />
            {items.length > 0 && (
              <div className="flex gap-0.5" role="group" aria-label="Filters">
                {(favorites.length > 0 || favoritesOnly) && (
                  <IconButton label="Favorites" size={size} active={favoritesOnly} onClick={() => setFavoritesOnly(!favoritesOnly)} className={cn(favoritesOnly && ICON_ON)}>
                    <Star size={glyph} strokeWidth={1.5} fill={favoritesOnly ? "currentColor" : "none"} />
                  </IconButton>
                )}
                <IconMenu label="Filter by voice" icon={<Speech size={glyph} strokeWidth={1.5} />} on={vf !== null} size={size} width={264}>
                  {(close) => (
                    <>
                      <MenuOption checked={vf === null} onSelect={() => { setVf(null); close(); }}>All voices</MenuOption>
                      {usedVoices.map((id) => (
                        <MenuOption key={id} checked={vf === id} count={voiceCounts.get(id)} onSelect={() => { setVf(id); close(); }}>
                          <VoiceServiceName source={sourceOf(id)}>{voiceName(id)}</VoiceServiceName>
                        </MenuOption>
                      ))}
                    </>
                  )}
                </IconMenu>
                {(categories.length > 0 || (jevReady && uncategorized.length > 0)) && (
                  <IconMenu label="Filter by category" icon={filing ? <LoaderCircle size={glyph} strokeWidth={1.5} className="animate-spin motion-reduce:animate-none" /> : <Tag size={glyph} strokeWidth={1.5} />} on={cf !== null} size={size} width={288}>
                    {(close) => (
                      <>
                        {categories.length > 0 && (
                          <>
                            <MenuOption checked={cf === null} onSelect={() => { setCf(null); close(); }}>All categories</MenuOption>
                            {categories.map(([name, count]) => (
                              <MenuOption key={name} checked={cf === name} count={count} onSelect={() => { setCf(name); close(); }}>{name}</MenuOption>
                            ))}
                            {uncategorized.length > 0 && (
                              <MenuOption checked={cf === UNCATEGORIZED} count={uncategorized.length} onSelect={() => { setCf(UNCATEGORIZED); close(); }}>Uncategorized</MenuOption>
                            )}
                          </>
                        )}
                        {jevReady && uncategorized.length > 0 && (
                          <>
                            {categories.length > 0 && <MenuDivider />}
                            <MenuAction icon={<Sparkles size={15} strokeWidth={1.5} />} disabled={filing} onSelect={() => { close(); void fileUncategorized(); }}>
                              {filing ? "Jev is filing…" : `File ${uncategorized.length} uncategorized with Jev`}
                            </MenuAction>
                          </>
                        )}
                      </>
                    )}
                  </IconMenu>
                )}
              </div>
            )}
          </div>
          <div className="-mr-2 flex sm:mr-0" role="group" aria-label="Library tools">
            <IconButton
              label={sync.status === "offline" ? "Retry sync" : "Sync now"}
              title={`${syncLabel} · ${sync.status === "offline" ? "Retry sync" : "Sync now"}`}
              size={size}
              disabled={sync.status === "syncing"}
              className={cn(sync.status === "offline" && "text-danger")}
              onClick={() => { void syncLibrary().then(() => usePreparation.getState().refreshShared()).then(() => refresh()); }}
            >
              {sync.status === "syncing" ? <RefreshCw size={glyph} strokeWidth={1.5} className="animate-spin motion-reduce:animate-none" />
                : sync.status === "synced" ? <CloudCheck size={glyph} strokeWidth={1.5} />
                : sync.pending ? <CloudUpload size={glyph} strokeWidth={1.5} /> : <CloudOff size={glyph} strokeWidth={1.5} />}
            </IconButton>
            <IconMenu label="Sort and view" icon={<SortIcon size={glyph} strokeWidth={1.5} />} size={size} width={216}>
              {(close) => (
                <>
                  <MenuGroup label="Sort">
                    {SORTS.map(([id, name]) => (
                      <MenuOption key={id} checked={libSort === id} onSelect={() => { set("libSort", id); close(); }}>{name}</MenuOption>
                    ))}
                  </MenuGroup>
                  {/* A tablet always shows cards. */}
                  {bp !== "md" && (
                    <>
                      <MenuDivider />
                      <MenuGroup label="View">
                        <MenuOption checked={!grid} onSelect={() => { set("libView", "list"); close(); }}>List</MenuOption>
                        <MenuOption checked={grid} onSelect={() => { set("libView", "grid"); close(); }}>Cards</MenuOption>
                      </MenuGroup>
                    </>
                  )}
                </>
              )}
            </IconMenu>
            {items.length > 0 && (
              <IconButton label="Select" size={size} active={selecting} onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
                <ListChecks size={glyph} strokeWidth={1.5} />
              </IconButton>
            )}
          </div>
        </header>
        {/* Syncing well is the cloud icon's to say; trouble is spelled out. */}
        <p role="status" aria-label="Library sync" className={cn("m-0 text-[13px] text-fg2", sync.status !== "offline" && "sr-only")}>
          <span>{syncLabel}</span>
          {sync.status === "offline" && sync.error && <span className="block">{sync.error}</span>}
        </p>
        {narrowed.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Active filters">
            {narrowed.map((filter) => (
              <button key={filter.name} type="button" aria-label={`Remove filter: ${filter.name}`} title="Remove filter" onClick={filter.clear} className="inline-flex h-8 max-w-full items-center gap-1 rounded-pill border border-line bg-bg2 pl-3 pr-2 text-[13px] text-fg transition-colors duration-fast hover:bg-bg3">
                <span className="truncate">{filter.label}</span>
                <X size={14} strokeWidth={1.5} className="shrink-0 text-fg2" aria-hidden />
              </button>
            ))}
            {favoritesOnly && <FavoritesEstimate count={favorites.length} estimates={[...estimates.values()]} />}
          </div>
        )}
        {selecting && (
          <div role="toolbar" aria-label="Selection" className="sticky top-2 z-20 -mx-2 flex flex-wrap items-center gap-1.5 rounded-panel border border-line bg-bg2 py-1.5 pl-1.5 pr-2 shadow-overlay">
            <IconButton label="Done selecting" onClick={stopSelecting}>
              <X size={18} strokeWidth={1.5} />
            </IconButton>
            <span className="min-w-0 flex-1 truncate text-[13px] text-fg" role="status">{selectedItems.length > 0 ? `${selectedItems.length} selected` : "Choose documents to prepare or save together"}</span>
            <Button variant="ghost" aria-pressed={allVisibleSelected} disabled={filtered.length === 0} onClick={toggleVisible}>Select {q || vf || cf || favoritesOnly ? "visible" : "all"}</Button>
            <Button variant="ghost" leading={<HardDriveDownload size={15} />} disabled={selectedItems.length === 0} onClick={() => {
              const documents = selectedItems.map((it) => it.rec);
              setExporting({ title: documents.length === 1 ? catalogue(documents[0]).title : `${documents.length} documents`, author: authorOf(documents), documents });
            }}>Save audio</Button>
            <Button variant="primary" leading={<Zap size={15} />} disabled={selectedItems.length === 0} onClick={() => setPrepareIds(selectedItems.map((it) => it.rec.id))}>Prepare selected</Button>
          </div>
        )}
        <PreparationQueue onDetails={setDetails} />
        {loaded && items.length === 0 && (
          <EmptyState action={<Link to="/compose">Paste something to listen to</Link>}>Nothing here yet. Documents you listen to appear here with your place saved.</EmptyState>
        )}
        {items.length > 0 && filtered.length === 0 && (
          <EmptyState
            action={
              <button type="button" onClick={() => { setQ(""); setVf(null); setCf(null); setFavoritesOnly(false); }} className="border-0 bg-transparent p-0 text-accent hover:text-fg">
                Clear filters
              </button>
            }
          >
            Nothing here matches.
          </EmptyState>
        )}
        {filtered.length > 0 && !grid && (
          <ul className="m-0 -mx-5 flex list-none flex-col border-t border-line p-0 sm:-mx-4">
            {entries.map((entry) => entry.kind === "doc" ? row(entry.it) : entry.kind === "book" ? book(entry.shelf) : (
              <SeriesGroup key={entry.series.id} {...seriesProps(entry.series)}>
                {entry.series.volumes.map(({ shelf, title }) => book(shelf, title))}
              </SeriesGroup>
            ))}
          </ul>
        )}
        {filtered.length > 0 && grid && (
          <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3.5 p-0">
            {entries.map((entry) => entry.kind === "doc" ? row(entry.it) : entry.kind === "book" ? book(entry.shelf) : (
              <SeriesGroup key={entry.series.id} {...seriesProps(entry.series)}>
                {entry.series.volumes.map(({ shelf, title }) => book(shelf, title))}
              </SeriesGroup>
            ))}
          </ul>
        )}
      </div>
      {detailsItem && details && !prepareIds && !exporting && (
        <PreparationDetails it={detailsItem} reading={details} defaultVoice={defaultVoice} onClose={closeDetails} onChooseVoices={(voice) => { setDeviceVoice(voice); setDetails(null); setPrepareIds([details.docId]); }}
          onSaveAudio={() => { setDetails(null); setExporting({ title: catalogue(detailsItem.rec).title, author: catalogue(detailsItem.rec).author, documents: [detailsItem.rec] }); }} />
      )}
      {exporting && <ExportAudioDialog {...exporting} onClose={closeExport} />}
      {prepareIds && <PrepareDialog deviceVoice={deviceVoice} documents={items.filter((it) => prepareIds.includes(it.rec.id))} onClose={closePrepare} onQueued={stopSelecting} />}
    </section>
    {/* Floats over the list's bottom corner, clear of the player when one is open. */}
    {farDown && (
      <div className="absolute right-5 z-20 animate-rise motion-reduce:animate-none sm:right-10" style={{ bottom: hasDoc ? 156 : 24 }}>
        <IconButton label="Back to top" round size={touch ? 48 : 44} onClick={toTop} className="border border-line bg-bg2 text-fg shadow-overlay backdrop-blur-xl hover:bg-bg3">
          <ArrowUp size={touch ? 22 : 20} strokeWidth={1.5} />
        </IconButton>
      </div>
    )}
    </>
  );
}

interface ItemProps {
  it: LibraryItem;
  /** Listed under its book, which already names the book and orders the chapters */
  inBook?: boolean;
  defaultVoice: string;
  /** Picking several documents: a press picks one instead of opening it */
  selecting: boolean;
  selected: boolean;
  /** Premium read estimate, for favorites */
  estimate?: PremiumEstimate;
  toggleSelected: (id: string) => void;
  prepare: (it: LibraryItem) => void;
  /** Show what one voice has prepared for a document. */
  details: (reading: Reading) => void;
  favorite: (it: LibraryItem) => void;
  /** Open in the Reader without starting playback. */
  open: (it: LibraryItem) => void;
  resume: (it: LibraryItem) => void;
  revoice: (it: LibraryItem) => void;
  del: (it: LibraryItem) => void;
}

/** Open a document, or pick it while selecting. Ctrl or ⌘ starts a selection from an ordinary click. */
function activate(e: MouseEvent<HTMLElement>, { it, selecting, toggleSelected, open }: ItemProps) {
  if (selecting || e.metaKey || e.ctrlKey) toggleSelected(it.rec.id);
  else open(it);
}

const TITLE = "line-clamp-2 border-0 bg-transparent p-0 text-left text-[16px] font-medium leading-[22px] text-fg sm:text-[15px]";
const PICKED = "!bg-[color-mix(in_oklch,var(--accent)_8%,var(--bg))]";

function Actions({ it, resume, revoice, prepare, favorite, del, size = 36, className }: ItemProps & { size?: 32 | 36 | 44; className?: string }) {
  const starred = !!it.rec.favoritedAt;
  return (
    <div className={cn("flex gap-0.5", className)}>
      <IconButton label="Favorite" size={size} active={starred} onClick={() => favorite(it)}>
        <Star size={size === 32 ? 16 : 20} strokeWidth={1.5} fill={starred ? "currentColor" : "none"} className={starred ? "text-accent" : undefined} />
      </IconButton>
      <IconButton label={it.progress > 0 && it.progress < 1 ? "Resume" : "Play"} size={size} onClick={() => resume(it)}>
        <Play size={size === 32 ? 16 : 20} strokeWidth={1.5} />
      </IconButton>
      <IconButton label="Prepare audio" size={size} onClick={() => prepare(it)}>
        <Zap size={size === 32 ? 16 : 20} strokeWidth={1.5} />
      </IconButton>
      <IconButton label="Re-voice" size={size} onClick={() => revoice(it)}>
        <RotateCw size={size === 32 ? 16 : 20} strokeWidth={1.5} />
      </IconButton>
      <IconButton label="Delete" size={size} onClick={() => del(it)} className="hover:!text-danger">
        <Trash2 size={size === 32 ? 16 : 20} strokeWidth={1.5} />
      </IconButton>
    </div>
  );
}

/** What leads a row: where the document came from, or while selecting, whether it is picked. */
function Lead({ it, inBook, selecting, selected, className }: Pick<ItemProps, "it" | "inBook" | "selecting" | "selected"> & { className?: string }) {
  if (selecting) {
    return (
      <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center", className)}>
        <span className={cn("grid size-[22px] place-items-center rounded-full border-[1.5px] transition-colors duration-fast", selected ? "border-accent bg-accent text-accent-fg" : "border-fg3")}>
          {selected && <Check size={13} strokeWidth={3} />}
        </span>
      </span>
    );
  }
  // A chapter is listed under its book, which already shows where it came from.
  if (inBook) return null;
  return <DocMark rec={it.rec} className={className} />;
}

/**
 * Facts about a document, shortest first so a narrow row breaks before the long ones.
 * Each separator belongs to the fact after it and the one starting a line is clipped,
 * so a wrap never strands a dot. The reading voice is in the prepared-audio chips.
 */
function Meta({ it, inBook, card, estimate, className }: { it: LibraryItem; inBook?: boolean; /** A card has no trailing edge, so its facts carry the date and readings too */ card?: boolean; estimate?: PremiumEstimate; className?: string }) {
  const { author } = catalogue(it.rec);
  return (
    <div className={cn("min-w-0 overflow-hidden text-[13px] leading-5 text-fg2", className)}>
      <div className="-ml-4 flex flex-wrap items-center gap-y-0.5">
        {author && <Fact title="Author"><span className="truncate">{author}</span></Fact>}
        <Fact><span className="truncate">{it.rec.domain}</span></Fact>
        <Fact className="tabular-nums">{fmtTime(it.duration)}</Fact>
        {it.rec.book && !inBook && (
          <Fact title={`${partNames(it.rec.book).One} ${it.rec.book.chapter} of ${it.rec.book.title}`}>
            <BookOpen size={12} strokeWidth={1.5} className="shrink-0 text-fg3" aria-hidden />
            <span className="truncate">{partNames(it.rec.book).short} {it.rec.book.chapter} · {it.rec.book.title}</span>
          </Fact>
        )}
        {card && <Fact title={`Added ${dateLabel(it.rec.createdAt)}`} className="tabular-nums">{agoLabel(it.rec.createdAt)}</Fact>}
        {card && it.reads > 0 && <Fact><ReadBadge reads={it.reads} /></Fact>}
        {it.rec.category && (
          <Fact title={it.rec.category.by === "jev" ? "Filed by Jev" : "Category"}>
            <Tag size={12} strokeWidth={1.5} className="shrink-0 text-fg3" aria-hidden />
            <span className="truncate">{it.rec.category.name}</span>
          </Fact>
        )}
        {it.rec.favoritedAt && <Fact><PremiumBadge it={it} estimate={estimate} /></Fact>}
      </div>
    </div>
  );
}

/** A chapter listed under its book leads with its number. */
const rowTitle = ({ it, inBook }: Pick<ItemProps, "it" | "inBook">) => `${inBook && it.rec.book ? `${it.rec.book.chapter}. ` : ""}${catalogue(it.rec).title}`;

/**
 * A book's chapters behind one row: how far through the book you are, with the chapters
 * a press away. Continue picks up at the first chapter you haven't finished.
 */
function BookGroup({ shelf, whole, title = shelf.title, grid, open, onToggle, onContinue, onPrepare, onExport, onComplete, children }: {
  /** The chapters that pass the current filters */
  shelf: Shelf;
  /** What to call it where a series above already names the work */
  title?: string;
  /** Every chapter in the library */
  whole: Shelf;
  grid: boolean;
  open: boolean;
  onToggle: () => void;
  onContinue: () => void;
  onPrepare: () => void;
  /** Save the book's audio to a file */
  onExport: () => void;
  /** Fetch the chapters the library is missing */
  onComplete?: () => void;
  children: ReactNode;
}) {
  const adding = useBooks((s) => s.adding[shelf.id]);
  const total = whole.items.reduce((sum, it) => sum + it.duration, 0);
  const heard = whole.items.reduce((sum, it) => sum + it.duration * (finished(it) ? 1 : it.progress), 0);
  const read = whole.items.filter(finished).length;
  const have = new Set(whole.items.map((it) => it.rec.book!.chapter)).size;
  const missing = whole.chapters - have;
  const { one, many, One } = partNames(whole);
  // A course posts lectures as it runs, so its page is worth asking again even when nothing is missing.
  const growing = whole.kind === "course" && !!whole.contents;
  const started = heard > 0;
  const panel = `book-${shelf.id.replace(/\W/g, "-")}`;
  return (
    <li data-book={shelf.title} className={cn(grid ? "col-span-full overflow-hidden rounded-card border border-line bg-bg2" : "border-b border-line")}>
      <div
        onClick={(e) => { if (opensDocument(e)) onToggle(); }}
        className={cn("grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 transition-colors duration-fast", grid ? "p-4" : "px-5 py-3.5 active:bg-bg2 sm:px-4 [@media(hover:hover)]:hover:bg-bg2")}
      >
        <BookMark docIds={whole.items.map((it) => it.rec.id)} />
        <div className={cn(TITLE, "min-w-0")}>{title}</div>
        <button type="button" aria-expanded={open} aria-controls={open ? panel : undefined} aria-label={`${open ? "Hide" : "Show"} ${many} of ${shelf.title}`} onClick={onToggle} className="-mr-1 grid size-[22px] shrink-0 place-items-center rounded-control border-0 bg-transparent text-fg3 hover:text-fg">
          <ChevronRight size={16} strokeWidth={1.5} className={cn("transition-transform duration-fast motion-reduce:transition-none", open && "rotate-90")} aria-hidden />
        </button>
        <div className="col-span-2 col-start-2 mt-0.5 min-w-0 overflow-hidden text-[13px] leading-5 text-fg2">
          <div className="-ml-4 flex flex-wrap items-center gap-y-0.5">
            <Fact>{whole.kind === "course" ? "Course" : "Book"}</Fact>
            <Fact className="tabular-nums">{missing > 0 ? `${have} of ${whole.chapters} ${many}` : `${have} ${many}`}</Fact>
            <Fact className="tabular-nums">{fmtTime(total)}</Fact>
            {read > 0 && <Fact className="tabular-nums text-accent">{read === have ? "All read" : `${read} read`}</Fact>}
            {shelf.items.length < whole.items.length && <Fact className="tabular-nums">{shelf.items.length} shown</Fact>}
          </div>
          <ShelfSummary items={whole.items} className="mt-1.5" />
        </div>
        <div className="col-span-2 col-start-2 mt-1 flex items-start justify-between gap-3">
          <div className="-ml-2 flex flex-wrap items-center gap-x-1 text-[13px] text-fg2">
            <Button variant="ghost" className="px-2" aria-label={`${started ? "Continue" : "Start"} ${shelf.title}`} leading={<Play size={15} strokeWidth={1.5} />} onClick={onContinue}>{started ? "Continue" : "Start"}</Button>
            <Button variant="ghost" className="px-2" aria-label={`Prepare audio for ${shelf.title}`} leading={<Zap size={15} strokeWidth={1.5} />} onClick={onPrepare}>Prepare</Button>
            <Button variant="ghost" className="px-2" aria-label={`Save audio of ${shelf.title}`} leading={<HardDriveDownload size={15} strokeWidth={1.5} />} onClick={onExport}>Save</Button>
            {adding
              ? <span role="status" className="px-2 tabular-nums">{adding.total ? `Adding ${many} · ${adding.done} of ${adding.total}` : `Checking for new ${many}…`}</span>
              : (missing > 0 || growing) && onComplete && <Button variant="ghost" className="px-2" leading={<ListPlus size={15} strokeWidth={1.5} />} onClick={onComplete}>{missing <= 0 ? `Check for new ${many}` : missing === 1 ? `Add the missing ${one}` : `Add the ${missing} missing ${many}`}</Button>}
          </div>
          <Progress value={total ? heard / total : 0} className="h-[34px]" />
        </div>
      </div>
      {open && (
        <ul id={panel} aria-label={`${One}s of ${shelf.title}`} className={cn("m-0 list-none border-t border-line p-0", grid ? "grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3.5 bg-bg p-4" : "flex flex-col [&>li:last-child]:border-b-0")}>
          {children}
        </ul>
      )}
    </li>
  );
}

function SeriesGroup({ series, whole, grid, open, onToggle, onContinue, onExport, children }: {
  /** The volumes that pass the current filters */
  series: Series;
  /** Every volume in the library */
  whole: Series;
  grid: boolean;
  open: boolean;
  onToggle: () => void;
  onContinue: () => void;
  /** Save the series' audio to a file */
  onExport: () => void;
  children: ReactNode;
}) {
  const items = whole.volumes.flatMap(({ shelf }) => shelf.items);
  const total = items.reduce((sum, it) => sum + it.duration, 0);
  const heard = items.reduce((sum, it) => sum + it.duration * (finished(it) ? 1 : it.progress), 0);
  const read = items.filter(finished).length;
  const have = whole.volumes.reduce((sum, { shelf }) => sum + new Set(shelf.items.map((it) => it.rec.book!.chapter)).size, 0);
  const chapters = whole.volumes.reduce((sum, { shelf }) => sum + shelf.chapters, 0);
  const started = heard > 0;
  const panel = `series-${series.id.replace(/\W/g, "-")}`;
  return (
    <li data-series={series.title} className={cn(grid ? "col-span-full overflow-hidden rounded-card border border-line bg-bg2" : "border-b border-line")}>
      <div
        onClick={(e) => { if (opensDocument(e)) onToggle(); }}
        className={cn("grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 transition-colors duration-fast", grid ? "p-4" : "px-5 py-3.5 active:bg-bg2 sm:px-4 [@media(hover:hover)]:hover:bg-bg2")}
      >
        <SeriesMark docIds={items.map((it) => it.rec.id)} />
        <div className={cn(TITLE, "min-w-0")}>{series.title}</div>
        <button type="button" aria-expanded={open} aria-controls={open ? panel : undefined} aria-label={`${open ? "Hide" : "Show"} volumes of ${series.title}`} onClick={onToggle} className="-mr-1 grid size-[22px] shrink-0 place-items-center rounded-control border-0 bg-transparent text-fg3 hover:text-fg">
          <ChevronRight size={16} strokeWidth={1.5} className={cn("transition-transform duration-fast motion-reduce:transition-none", open && "rotate-90")} aria-hidden />
        </button>
        <div className="col-span-2 col-start-2 mt-0.5 min-w-0 overflow-hidden text-[13px] leading-5 text-fg2">
          <div className="-ml-4 flex flex-wrap items-center gap-y-0.5">
            <Fact>Series</Fact>
            <Fact className="tabular-nums">{whole.volumes.length} volumes</Fact>
            <Fact className="tabular-nums">{have < chapters ? `${have} of ${chapters} chapters` : `${have} chapters`}</Fact>
            <Fact className="tabular-nums">{fmtTime(total)}</Fact>
            {read > 0 && <Fact className="tabular-nums text-accent">{read === have ? "All read" : `${read} read`}</Fact>}
            {series.volumes.length < whole.volumes.length && <Fact className="tabular-nums">{series.volumes.length} shown</Fact>}
          </div>
          <ShelfSummary items={items} whole="series" className="mt-1.5" />
        </div>
        <div className="col-span-2 col-start-2 mt-1 flex items-start justify-between gap-3">
          <div className="-ml-2 flex flex-wrap items-center gap-x-1 text-[13px] text-fg2">
            <Button variant="ghost" className="px-2" aria-label={`${started ? "Continue" : "Start"} ${series.title}`} leading={<Play size={15} strokeWidth={1.5} />} onClick={onContinue}>{started ? "Continue" : "Start"}</Button>
            <Button variant="ghost" className="px-2" aria-label={`Save audio of ${series.title}`} leading={<HardDriveDownload size={15} strokeWidth={1.5} />} onClick={onExport}>Save</Button>
          </div>
          <Progress value={total ? heard / total : 0} className="h-[34px]" />
        </div>
      </div>
      {open && (
        <ul id={panel} aria-label={`Volumes of ${series.title}`} className={cn("m-0 list-none border-t border-line p-0", grid ? "flex flex-col gap-3.5 bg-bg p-4" : "flex flex-col [&>li:last-child]:border-b-0")}>
          {children}
        </ul>
      )}
    </li>
  );
}

function Fact({ children, title, className }: { children: ReactNode; title?: string; className?: string }) {
  return (
    <span title={title} className={cn("relative inline-flex min-w-0 max-w-full items-center gap-1.5 pl-4", className)}>
      <span aria-hidden className="absolute left-0 w-4 text-center text-fg3">·</span>
      {children}
    </span>
  );
}

const costRange = (low: number, high: number) => formatUsd(low) === formatUsd(high) ? formatUsd(low) : `${formatUsd(low)}–${formatUsd(high)}`;

/** A favorite's premium read: what it would cost across paid voices, and Jev's verdict. */
function PremiumBadge({ it, estimate }: { it: LibraryItem; estimate?: PremiumEstimate }) {
  const assessing = useFavorites((s) => !!s.assessing[it.rec.id]);
  const costs = estimate?.options.map((o) => o.costUsd) ?? [];
  const fit = hasPremiumFit(it.rec) ? it.rec.premium! : null;
  const detail = estimate?.options.map((o) => `${o.label}: ≈${formatUsd(o.costUsd)}`).join("\n");
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-fg2" title={detail ? `Premium read, whole document once\n${detail}` : undefined}>
      <Star size={12} strokeWidth={1.5} fill="currentColor" className="shrink-0 text-accent" aria-hidden />
      {costs.length > 0 && <span className="tabular-nums" aria-label={`Premium read about ${costRange(Math.min(...costs), Math.max(...costs))}`}>Premium ≈{costRange(Math.min(...costs), Math.max(...costs))}</span>}
      {fit ? <span className={fit.fit === "strong" ? "text-accent" : undefined}>· {PREMIUM_FIT_LABELS[fit.fit]}</span> : assessing ? <span>· Assessing…</span> : null}
    </span>
  );
}

/** What a premium read of every favorite would cost per paid voice, shown while the favorites are what is listed. */
function FavoritesEstimate({ count, estimates }: { count: number; estimates: PremiumEstimate[] }) {
  const totals = new Map<string, { label: string; cost: number }>();
  for (const estimate of estimates) {
    for (const option of estimate.options) {
      const total = totals.get(option.id) ?? { label: option.label, cost: 0 };
      total.cost += option.costUsd;
      totals.set(option.id, total);
    }
  }
  if (!totals.size) return null;
  return (
    <span className="basis-full text-[12px] text-fg2" aria-label="Premium read estimate for all favorites">
      Premium read of {count === 1 ? "your favorite" : `all ${count} favorites`}: {[...totals.values()].map((t) => `${t.label} ≈${formatUsd(t.cost)}`).join(" · ")}
    </span>
  );
}

/** Finished readings stay on record while the ring tracks the current pass. */
function ReadBadge({ reads }: { reads: number }) {
  const label = reads === 1 ? "Read once" : `Read ${reads} times`;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-accent" aria-label={label} title={label}>
      <Check size={12} strokeWidth={2} aria-hidden />
      {reads === 1 ? "Read" : `Read ${reads}×`}
    </span>
  );
}

const percentOf = (value: number) => Math.round(Math.max(0, Math.min(1, value || 0)) * 100);

/** Listening progress for a card: a ring with the percentage inside, or a check once finished. */
function ReadProgress({ value, className }: { value: number; className?: string }) {
  const percent = percentOf(value);
  return (
    <div className={cn("relative grid size-9 shrink-0 place-items-center", className)}>
      <ProgressRing value={value} size={36} />
      <span aria-hidden className="absolute inset-0 grid place-items-center text-[10px] font-medium tabular-nums text-fg2">
        {percent >= 100 ? <Check size={14} strokeWidth={2} className="text-accent" /> : `${percent}%`}
      </span>
    </div>
  );
}

/** Listening progress on a row's trailing edge: past readings, the percentage once begun, and a small ring. */
function Progress({ value, reads = 0, className }: { value: number; reads?: number; className?: string }) {
  const percent = percentOf(value);
  return (
    <span className={cn("flex h-7 shrink-0 items-center gap-1.5 text-[12px] text-fg2", className)}>
      {reads > 0 && <ReadBadge reads={reads} />}
      {percent > 0 && percent < 100 && <span aria-hidden className="tabular-nums">{percent}%</span>}
      {percent >= 100 && reads === 0 && <Check size={13} strokeWidth={2} className="text-accent" aria-hidden />}
      <ProgressRing value={value} size={22} stroke={2} />
    </span>
  );
}

/** Five 44px actions, their gaps and the panel's padding. */
const SWIPE_W = 5 * 44 + 4 * 2 + 16;

/**
 * List row, edge to edge: a press anywhere opens the document. Hover reveals its actions
 * over the trailing edge; on touch, swipe left reveals them.
 */
function Row(props: ItemProps & { touch: boolean }) {
  const { it, touch, selecting, selected, inBook } = props;
  // A chapter has no mark of its own, so on a phone its words get the row's whole width.
  const bare = inBook && !selecting;
  const [dx, setDx] = useState(0);
  const [open, setOpen] = useState(false);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  /** The press now ending was a swipe, so it must not also open the document */
  const swiped = useRef(false);

  const onDown = (e: PointerEvent<HTMLLIElement>) => {
    swiped.current = false;
    if (!touch || e.pointerType === "mouse") return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onMove = (e: PointerEvent<HTMLLIElement>) => {
    if (!start.current || e.pointerId !== start.current.id) return;
    const ddx = e.clientX - start.current.x;
    const ddy = e.clientY - start.current.y;
    if (Math.abs(ddy) > Math.abs(ddx)) return;
    if (Math.abs(ddx) > 8) swiped.current = true;
    setDx(Math.max(-SWIPE_W, Math.min(0, (open ? -SWIPE_W : 0) + ddx)));
  };
  const onUp = () => {
    if (!start.current) return;
    start.current = null;
    const o = dx < -SWIPE_W / 2;
    setOpen(o);
    setDx(o ? -SWIPE_W : 0);
  };
  const offset = touch ? dx : 0;
  const press = (e: MouseEvent<HTMLElement>) => {
    // The click that ends a swipe only reveals the actions.
    if (swiped.current) { swiped.current = false; return; }
    // With its actions swiped into view, a press on the row puts them away.
    if (touch && open) { setOpen(false); setDx(0); return; }
    activate(e, props);
  };

  return (
    <li
      className="group relative touch-pan-y overflow-hidden border-b border-line"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      data-swipe-open={open || undefined}
    >
      {touch && (
        <div className="absolute inset-y-0 right-0 flex items-center bg-bg3 px-2" style={{ width: SWIPE_W }} aria-hidden={!open}>
          <Actions {...props} size={44} />
        </div>
      )}
      <div
        onClick={(e) => { if (opensDocument(e)) press(e); }}
        className={cn(
          "relative grid cursor-pointer items-start gap-x-3 bg-bg px-5 py-3.5 transition-[background-color,transform] duration-fast active:bg-bg2 sm:px-4 [@media(hover:hover)]:group-hover:bg-bg2",
          bare ? "grid-cols-[minmax(0,1fr)_auto]" : "grid-cols-[auto_minmax(0,1fr)_auto]",
          selected && PICKED,
        )}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined, transitionProperty: start.current ? "background-color" : undefined }}
      >
        <Lead {...props} />
        <div className="min-w-0">
          <button type="button" aria-pressed={selecting ? selected : undefined} onClick={press} className={cn(TITLE, inBook && "font-normal")}>
            {rowTitle(props)}
          </button>
        </div>
        <time dateTime={Number.isFinite(it.rec.createdAt) ? new Date(it.rec.createdAt).toISOString() : undefined} title={`Added ${dateLabel(it.rec.createdAt)}`} className="shrink-0 text-[12px] leading-[22px] tabular-nums text-fg2">
          {agoLabel(it.rec.createdAt)}
        </time>
        <Meta it={it} inBook={inBook} estimate={props.estimate} className={cn("col-span-2 mt-0.5", bare ? "col-start-1" : "col-start-2")} />
        <div className={cn("col-span-2 mt-2 flex items-start justify-between gap-3", bare ? "col-start-1" : "col-start-2")}>
          <PreparedStatus it={it} defaultVoice={props.defaultVoice} onDetails={props.details} className="min-w-0" />
          <Progress value={it.progress} reads={it.reads} />
        </div>
        {!touch && !selecting && (
          <Actions {...props} size={32} className="absolute right-2 top-2 rounded-control bg-bg2 opacity-0 shadow-[-12px_0_10px_var(--bg2)] transition-opacity duration-fast group-hover:opacity-100 group-focus-within:opacity-100 sm:right-2.5" />
        )}
      </div>
    </li>
  );
}

function CardItem(props: ItemProps) {
  const { it, selecting, selected } = props;
  return (
    <li
      onClick={(e) => { if (opensDocument(e)) activate(e, props); }}
      className={cn("group flex min-h-[170px] cursor-pointer flex-col gap-3 rounded-card border border-line bg-bg2 p-4 transition-colors duration-fast hover:border-fg3", selected && "!border-accent")}
    >
      <div className="flex h-9 items-center justify-between gap-2">
        <div className="flex items-center gap-2.5"><Lead {...props} inBook={false} className="[&_[data-cover-thumb]]:w-7" /><ReadProgress value={it.progress} /></div>
        {!selecting && <Actions {...props} size={32} className="-mr-1.5 opacity-0 transition-opacity duration-fast group-hover:opacity-100 group-focus-within:opacity-100 [@media(pointer:coarse)]:opacity-100" />}
      </div>
      <div className="flex-1">
        <button type="button" aria-pressed={selecting ? selected : undefined} onClick={(e) => activate(e, props)} className={cn(TITLE, "line-clamp-3 sm:text-[16px]")}>
          {rowTitle(props)}
        </button>
        <Meta it={it} inBook={props.inBook} estimate={props.estimate} card className="mt-1" />
      </div>
      <div className="border-t border-line pt-3">
        <PreparedStatus it={it} defaultVoice={props.defaultVoice} onDetails={props.details} />
      </div>
    </li>
  );
}
