import { useEffect, useRef, useState, type ReactNode } from "react";

export const fieldClass = "w-full rounded-control border border-line bg-bg px-3 py-2.5 text-fg";
export const panelClass = "rounded-panel border border-line bg-bg2 p-5 sm:p-6";
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="flex min-w-0 flex-col gap-2 text-sm"><span className="text-fg2">{label}</span>{children}</label>;
}
export function ErrorNotice({ error }: { error: string }) {
  return error ? <p role="alert" className="rounded-control border border-line bg-bg3 p-3 text-sm text-danger">{error}</p> : null;
}
export function useOperation() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const controller = useRef<AbortController>();
  useEffect(() => () => controller.current?.abort(), []);
  const run = async (work: (signal: AbortSignal) => Promise<void>) => {
    if (controller.current) return;
    const ac = new AbortController(); controller.current = ac;
    setBusy(true); setError(""); setStatus("");
    try { await work(ac.signal); }
    catch (e) { if (!ac.signal.aborted) { setStatus(""); setError(e instanceof Error ? e.message : "Something went wrong."); } }
    finally { if (controller.current === ac) { controller.current = undefined; setBusy(false); } }
  };
  return { busy, error, setError, status, setStatus, run, cancel: () => { controller.current?.abort(); setStatus("Stopped waiting. Server tasks can be resumed."); } };
}
