import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Play, Upload, X } from "lucide-react";
import { IconButton, VoiceAvatar, VoiceServiceName, cn } from "@readaloud/ui";
import { voiceSource } from "../data/voices";
import { PLACEHOLDERS } from "../data/sample";
import { getVoice } from "../state/voices";
import { useSettings } from "../state/settings";
import { usePlayer } from "../state/player";
import { useLibrary } from "../state/library";
import { toast } from "../state/toast";
import { fetchReadable, hostOf, isWebAddress, looksLikeUrl, normalizeUrl, readPdfFile } from "../lib/fetchUrl";
import { EXPLAIN_MS, ReadError } from "../lib/readError";
import { listenTo, openDocument, type Open } from "../lib/openDoc";
import { finished, importPage, isContentsPage, nextUnread, shelves, useBooks } from "../state/books";
import { isBookFile, readBookFile } from "../lib/bookFile";
import type { Fetched } from "../lib/fetchUrl";
import { useClipboardImport } from "../hooks/useClipboardImport";
import { useIsTouch } from "../hooks/useMedia";

const DRAFT_KEY = "readaloud:draft";

/** What the one field takes: an address to fetch, or the words themselves. */
type Mode = "link" | "text";

/**
 * Compose: a question and one field under it, drawn as a rule with no box. The field takes a link
 * first, since most reading starts by pasting an address found elsewhere, and switches to a text
 * box from the two words at its end. Pasting a link opens it at once, so
 * there is no button to press; pasting prose switches to the text box instead. A link is a link in
 * the text box too: the page is fetched, the address is never read out as text.
 */
export function Compose() {
  const clipboard = useClipboardImport();
  const navigate = useNavigate();
  const layout = useSettings((s) => s.composeLayout);
  const voice = getVoice(useSettings((s) => s.voice));
  const hasDoc = usePlayer((s) => !!s.doc);
  const create = useLibrary((s) => s.create);
  const touch = useIsTouch();

  const [url, setUrl] = useState("");
  const [text, setText] = useState(() => sessionStorage.getItem(DRAFT_KEY) ?? "");
  const [title, setTitle] = useState<string | undefined>();
  const [mode, setMode] = useState<Mode>(() => (sessionStorage.getItem(DRAFT_KEY)?.trim() ? "text" : "link"));
  const [ph, setPh] = useState(0);
  const [busy, setBusy] = useState<"fetch" | "listen" | null>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  const focusField = useRef(false);

  useEffect(() => {
    const t = setInterval(() => setPh((i) => (i + 1) % PLACEHOLDERS.length), 3400);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    sessionStorage.setItem(DRAFT_KEY, text);
  }, [text]);
  const field = (m: Mode) => (m === "text" ? ta : linkRef).current;
  useEffect(() => {
    if (!focusField.current) return;
    focusField.current = false;
    field(mode)?.focus();
  }, [mode]);

  /** Switch the field. The other one is not on the page yet, so it takes focus once it is. */
  const show = (next: Mode, focus = true) => {
    if (next === mode) return void (focus && field(mode)?.focus());
    focusField.current = focus;
    setMode(next);
  };

  const clearText = () => {
    setText("");
    setTitle(undefined);
    ta.current?.focus();
  };

  /** A pasted link opens paused; only Enter (or the field's Listen button) starts reading it. */
  const readLink = async (raw: string, go: Open) => {
    const input = raw.trim();
    if (!input || busy) return;
    const host = hostOf(normalizeUrl(input));
    setBusy("fetch");
    toast(`Fetching ${host}…`);
    try {
      const f = await fetchReadable(input);
      const rec = await importPage(f, { source: "url" });
      // A contents page is there to be swapped for its chapters, so it opens without reading itself out.
      await (isContentsPage(f) ? openDocument : go)(rec, navigate, { resume: false });
    } catch (e) {
      if (e instanceof ReadError) toast(e.message, EXPLAIN_MS);
      else toast(`Couldn't read ${host} — try pasting the text`);
      linkRef.current?.focus();
      linkRef.current?.select();
    } finally {
      setBusy(null);
    }
  };

  const readText = async (t: string) => {
    setBusy("listen");
    try {
      const rec = await create({ text: t, title, source: "paste" });
      sessionStorage.removeItem(DRAFT_KEY);
      await listenTo(rec, navigate, { resume: false });
    } finally {
      setBusy(null);
    }
  };

  /** A link that ended up in the text box moves to the link field and is fetched from there. */
  const readLinkFromText = (link: string, go: Open) => {
    setText("");
    setTitle(undefined);
    show("link", false);
    setUrl(link);
    return readLink(link, go);
  };

  /** Only the field on screen is read: a draft left behind in the text box waits for its own turn. */
  const listen = async () => {
    if (busy) return;
    const t = text.trim();
    const link = url.trim();
    if (mode === "text" && t) return isWebAddress(t) ? readLinkFromText(t, listenTo) : readText(t);
    if (mode === "link" && link) return readLink(link, listenTo);
    toast("Paste a link or some text first");
    field(mode)?.focus();
  };

  const submitLink = (e: FormEvent) => {
    e.preventDefault();
    void listen();
  };

  const onLinkPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text/plain").trim();
    if (!pasted) return;
    e.preventDefault();
    if (looksLikeUrl(pasted)) {
      setUrl(pasted);
      void readLink(pasted, openDocument);
      return;
    }
    setText((prev) => (prev.trim() ? `${prev.replace(/\s+$/, "")}\n\n${pasted}` : pasted));
    setTitle(undefined);
    show("text");
  };

  const onTextPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData.getData("text/plain").trim();
    const { selectionStart, selectionEnd, value } = e.currentTarget;
    // Only when the link would be all there is in the box; one pasted into a sentence is part of the text.
    if (busy || !isWebAddress(pasted) || (value.slice(0, selectionStart) + value.slice(selectionEnd)).trim()) return;
    e.preventDefault();
    void readLinkFromText(pasted, openDocument);
  };

  const onLinkKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void listen();
    }
  };

  const onTextKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void listen();
    }
  };

  /** A PDF is read by the server and opens paused, like an uploaded book: uploading is not asking to listen. */
  const readPdf = async (file: File) => {
    if (busy) return;
    setBusy("fetch");
    toast(`Reading ${file.name}…`);
    try {
      const f = await readPdfFile(file);
      const rec = await create({ text: f.text, title: f.title || file.name.replace(/\.pdf$/i, ""), source: "file", domain: f.domain, meta: f.meta, links: f.links });
      await openDocument(rec, navigate, { resume: false });
    } catch {
      toast("Couldn't read that PDF. A scanned PDF has no text to read.");
    } finally {
      setBusy(null);
    }
  };

  /** A whole book goes into the Library at once, every chapter, and opens paused at its first: uploading is not asking to listen. */
  const shelveBook = async (f: Fetched) => {
    const book = f.book!;
    let opened = false;
    const { added } = await useBooks.getState().add(book, {
      async onFirst(first) {
        opened = true;
        await openDocument(first, navigate, { resume: false });
      },
    });
    if (added || opened) return;
    // Already shelved: pick it up where it was left.
    await useLibrary.getState().refresh();
    const shelf = shelves(useLibrary.getState().items).get(book.id);
    if (!shelf) return;
    const next = nextUnread(shelf);
    await openDocument(next.rec, navigate, { resume: !finished(next) });
  };

  /** An EPUB, or a text file with chapters, becomes a book; any other text file opens in the text box. */
  const readBook = async (file: File) => {
    if (busy) return;
    setBusy("fetch");
    toast(`Reading ${file.name}…`);
    try {
      const f = await readBookFile(file);
      if (f?.book) return await shelveBook(f);
      if (f) {
        const rec = await create({ text: f.text, title: f.title, source: "file", domain: f.domain, meta: f.meta });
        return await openDocument(rec, navigate, { resume: false });
      }
      setText(await file.text());
      setTitle(file.name.replace(/\.txt$/i, ""));
      show("text");
    } catch (e) {
      toast(e instanceof ReadError ? e.message : `Couldn't read ${file.name}`, EXPLAIN_MS);
    } finally {
      setBusy(null);
    }
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) return void readPdf(file);
    if (isBookFile(file)) return void readBook(file);
    const r = new FileReader();
    r.onload = () => {
      setText(String(r.result ?? ""));
      setTitle(file.name.replace(/\.(txt|md|markdown)$/i, ""));
      show("text");
    };
    r.onerror = () => toast("Couldn't read that file");
    r.readAsText(file);
  };

  const centered = layout !== "editorial";
  const fetching = busy === "fetch";
  const hasInput = !!(mode === "text" ? text : url).trim();
  const hint = fetching
    ? `Fetching ${hostOf(normalizeUrl(url))}…`
    : mode === "link"
      ? "Reading starts as soon as you paste a link."
      : touch
        ? "Tap play when you're ready to listen."
        : "Press ⌘↵ to listen.";

  return (
    <section
      data-screen="compose"
      className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto animate-fadein", centered ? "px-6 py-12" : "px-6 pb-12 pt-12 sm:px-16 sm:pt-[72px]")}
      style={{ paddingBottom: hasDoc ? 160 : undefined }}
    >
      <div className={cn("flex w-full flex-col", centered ? "m-auto max-w-compose" : "mr-auto max-w-editorial")}>
        <h1 className={cn("mb-10 font-serif font-normal leading-[1.05] tracking-[-.025em] text-fg", centered ? "text-[44px]" : "text-[44px] sm:text-[56px]")}>
          What should I read to you?
        </h1>

        <form onSubmit={submitLink}>
          {/* No box: the field is a rule under the question, and the toggle is two words at its end. */}
          <motion.div layoutId="doc-surface" className={cn("border-b transition-colors duration-base focus-within:border-fg", fetching ? "border-fg" : "border-fg3")}>
            {mode === "text" && (
              <textarea
                ref={ta}
                aria-label="Text to read"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setTitle(undefined);
                }}
                onPaste={onTextPaste}
                onKeyDown={onTextKey}
                placeholder={PLACEHOLDERS[ph]}
                rows={5}
                className="block min-h-[160px] w-full resize-none border-0 bg-transparent p-0 font-serif text-[20px] leading-[1.6] text-fg outline-none placeholder:text-fg3"
              />
            )}
            <div className="flex min-h-[52px] items-center gap-1 pb-1.5">
              {mode === "link" ? (
                <input
                  ref={linkRef}
                  type="text"
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  autoFocus={!touch}
                  aria-label="Link to read"
                  aria-busy={fetching || undefined}
                  placeholder="Paste a link…"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  onPaste={onLinkPaste}
                  onKeyDown={onLinkKey}
                  disabled={busy === "listen" || clipboard.busy}
                  className="h-11 min-w-0 flex-1 border-0 bg-transparent p-0 font-serif text-[24px] text-fg outline-none placeholder:text-fg3"
                />
              ) : (
                <span className="flex-1" />
              )}
              {mode === "text" && text && (
                <IconButton label="Clear text" size={36} round onClick={clearText} className="hit-44">
                  <X size={18} strokeWidth={1.5} aria-hidden />
                </IconButton>
              )}
              <div role="radiogroup" aria-label="Read from" className={cn("flex shrink-0", !hasInput && busy === null && "-mr-2")}>
                <ModeOption on={mode === "link"} onClick={() => show("link")}>
                  Link
                </ModeOption>
                <ModeOption on={mode === "text"} onClick={() => show("text")} draft={mode === "link" && !!text.trim()}>
                  Text
                </ModeOption>
              </div>
              {busy !== null ? (
                <span className="grid size-9 shrink-0 place-items-center text-fg2" aria-hidden>
                  <Spinner />
                </span>
              ) : (
                hasInput && (
                  <IconButton label="Listen" size={36} round tone="accent" onClick={() => void listen()} disabled={clipboard.busy} data-testid="listen" className="hit-44 shrink-0 animate-fadein">
                    <Play size={16} strokeWidth={1.5} fill="currentColor" className="translate-x-px" aria-hidden />
                  </IconButton>
                )
              )}
            </div>
          </motion.div>
          <p className="mt-3 text-[13px] text-fg2">{hint}</p>
        </form>

        <div className="mt-6 flex flex-col items-start text-[15px] text-fg2">
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-3 rounded-control hover:text-fg focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
            <Upload size={18} strokeWidth={1.5} className="shrink-0" aria-hidden />
            <span>
              <span className="text-fg">Upload a file</span> · PDF, EPUB or text
            </span>
            <input type="file" accept=".txt,.md,.markdown,.pdf,.epub,text/plain,text/markdown,application/pdf,application/epub+zip" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} className="sr-only" />
          </label>
          <button type="button" onClick={() => navigate("/voices")} aria-label={`Voice: ${voice.name} · ${voiceSource(voice)}. Change voice`} className="inline-flex min-h-[44px] items-center gap-3 rounded-control hover:text-fg">
            <VoiceAvatar voice={voice} size={18} />
            <span>
              Read by <VoiceServiceName source={voiceSource(voice)}>{voice.name}</VoiceServiceName>
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}

/** One side of the field's toggle: a word, underlined when it is the side showing. A radio rather than a tab, since both sides fill the same field. */
function ModeOption({ on, onClick, draft, children }: { on: boolean; onClick: () => void; /** Text is waiting on this side. */ draft?: boolean; children: ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} className={cn("hit-44 inline-flex h-9 items-center gap-1.5 px-2 text-[14px] transition-colors duration-fast", on ? "text-fg" : "text-fg2 hover:text-fg")}>
      <span className={cn("border-b-2 pb-[3px]", on ? "border-accent" : "border-transparent")}>{children}</span>
      {draft && (
        <>
          <span className="size-1.5 rounded-full bg-accent" aria-hidden />
          <span className="sr-only">, draft saved</span>
        </>
      )}
    </button>
  );
}

function Spinner() {
  return <span className="inline-block size-[18px] rounded-full border-[1.5px] border-current border-r-transparent animate-spin motion-reduce:animate-none" />;
}
