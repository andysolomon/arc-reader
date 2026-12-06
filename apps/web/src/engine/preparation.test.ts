import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { announcePreparation, hasActivePreparation, isTransientPreparationError, prepareAudio, preparedAudio, preparedAudioBatch, ExpiredPreparation, refreshPreparationCatalog, serverPreparedKeys, type PreparationRequest } from "./preparation";

const requests: PreparationRequest[] = ["first", "second"].map((text) => ({ key: text, text, engine: "kittentts", voice: "v", protocol: "openai" }));
const response = (data: unknown) => new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
const status = (state: string, done: number) => ({ id: "job-id", state, done, total: 2 });
const fetchMock = vi.fn();

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value) });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("background preparation client", () => {
  it("forgets an expired job before resubmission but keeps the single-clip fallback on older servers", async () => {
    const finished = { ...status("done", 2), keys: ["old-a", "old-b"], available: [0, 1], engine: "kittentts", voice: "v", createdAt: 1 };
    localStorage.setItem("readaloud:preparations", JSON.stringify([{ id: finished.id, signature: "old", keys: finished.keys, active: true }]));
    fetchMock.mockResolvedValueOnce(response({ jobs: [finished] }));
    await refreshPreparationCatalog();
    const batch = () => preparedAudioBatch(finished.id, [1], new AbortController().signal);
    fetchMock.mockResolvedValueOnce(Response.json({ error: "Not found." }, { status: 404 }));
    expect(await batch()).toBeNull();
    expect(serverPreparedKeys()).toEqual(finished.keys);
    fetchMock.mockResolvedValueOnce(Response.json({ error: "Expired", code: "preparation_expired" }, { status: 404 }));
    await expect(batch()).rejects.toBeInstanceOf(ExpiredPreparation);
    expect(serverPreparedKeys()).toEqual([]);
    expect(JSON.parse(localStorage.getItem("readaloud:preparations")!)).toEqual([]);
  });

  it("holds playback for an announced reading and takes its audio from the server job", async () => {
    const announced: PreparationRequest[] = ["joined one", "joined two"].map((text) => ({ ...requests[0], key: text, text }));
    const submitted = announcePreparation(announced.map((item) => item.key));
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => init?.method === "POST" ? response(status("running", 0))
      : url.endsWith("/audio/1") ? new Response("clip", { headers: { "content-type": "audio/mpeg" } }) : response(status("done", 2)));
    const playback = preparedAudio("joined two");
    await new Promise((resolve) => setTimeout(resolve, 20));
    // Nothing is asked for until the server has the reading.
    expect(fetchMock).not.toHaveBeenCalled();
    await prepareAudio(announced, 0, undefined, undefined, submitted);
    expect(await (await playback)!.text()).toBe("clip");
    expect(fetchMock.mock.calls.map(([url]) => url)).toContain("/api/preparations/job-id/audio/1");
    // Once submitted, later passages do not wait.
    expect(await (await preparedAudio("joined one"))!.text()).toBeDefined();
  });

  it("gives up on a prepared clip whose connection stalls, so the reading is retried instead of held forever", async () => {
    const stalled: PreparationRequest[] = ["asleep one", "asleep two"].map((text) => ({ ...requests[0], key: text, text }));
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (!url.includes("/audio/")) return response(status(init?.method === "POST" ? "running" : "done", init?.method === "POST" ? 0 : 2));
      // A phone that slept mid-download: the request neither answers nor fails until aborted.
      return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason), { once: true }));
    });
    await prepareAudio(stalled, 0);
    vi.useFakeTimers();
    const clip = preparedAudio("asleep one").catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(30_000);
    const error = await clip;
    expect((error as Error).name).toBe("TimeoutError");
    expect(isTransientPreparationError(error)).toBe(true);
  });

  it("stops waiting for a submission that does not arrive, so ordinary generation can start", async () => {
    vi.useFakeTimers();
    const submitted = announcePreparation(["stalled"]);
    const playback = preparedAudio("stalled");
    await vi.advanceTimersByTimeAsync(3000);
    expect(await playback).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    submitted();
    expect(await preparedAudio("stalled")).toBeNull();
  });

  it("retries submission while the web server restarts", async () => {
    vi.useFakeTimers();
    fetchMock.mockRejectedValueOnce(new TypeError("Connection refused"))
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(response(status("running", 1)))
      .mockResolvedValueOnce(response(status("done", 2)));
    const run = prepareAudio(requests, 0);
    await vi.advanceTimersByTimeAsync(3000);
    await run;
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(3);
    expect(hasActivePreparation(requests)).toBe(false);
  });

  it("says the server is unreachable while it retries, then reports progress again", async () => {
    vi.useFakeTimers();
    fetchMock.mockRejectedValueOnce(new TypeError("Connection refused"))
      .mockResolvedValueOnce(response(status("running", 0)))
      .mockResolvedValueOnce(response(status("running", 1)))
      .mockRejectedValueOnce(new TypeError("Connection refused"))
      .mockResolvedValueOnce(response(status("done", 2)));
    const seen: string[] = [];
    const run = prepareAudio(requests, 0, (done, total, state) => seen.push(`${done}/${total}${state?.unreachable ? " unreachable" : state?.submitting ? " sending" : ""}`));
    await vi.advanceTimersByTimeAsync(6000);
    await run;
    // Not reachable to submit, then a poll that kept what was already known.
    expect(seen).toEqual(["0/2 sending", "0/2 unreachable", "1/2", "1/2 unreachable", "2/2"]);
  });

  it("gives up on a submission and a status check that never answer, and says so", async () => {
    vi.useFakeTimers();
    // A stalled connection: the request neither fails nor answers until it is abandoned.
    const hang = (_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason), { once: true });
    });
    fetchMock.mockImplementationOnce(hang)
      .mockResolvedValueOnce(response(status("running", 0)))
      .mockResolvedValueOnce(response(status("running", 1)))
      .mockImplementationOnce(hang)
      .mockResolvedValueOnce(response(status("done", 2)));
    const seen: string[] = [];
    const run = prepareAudio(requests, 0, (done, total, state) => seen.push(`${done}/${total}${state?.unreachable ? " unreachable" : state?.submitting ? " sending" : ""}`));
    await vi.advanceTimersByTimeAsync(19_000);
    expect(seen).toEqual(["0/2 sending"]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(seen).toEqual(["0/2 sending", "0/2 unreachable"]);
    // Sent again and accepted, then a status check that hangs for its own ten seconds.
    await vi.advanceTimersByTimeAsync(20_000);
    await run;
    expect(seen).toEqual(["0/2 sending", "0/2 unreachable", "1/2", "1/2 unreachable", "2/2"]);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(2);
  });

  it("tells a reader who joins a submission in flight that it has not been accepted yet", async () => {
    vi.useFakeTimers();
    fetchMock.mockRejectedValueOnce(new TypeError("Connection refused")).mockImplementation(async () => response(status("done", 2)));
    const first: string[] = [], second: string[] = [];
    const label = (seen: string[]) => (done: number, total: number, state?: { unreachable?: boolean; submitting?: boolean }) => seen.push(`${done}/${total}${state?.unreachable ? " unreachable" : state?.submitting ? " sending" : ""}`);
    const firstRun = prepareAudio(requests, 0, label(first));
    await vi.advanceTimersByTimeAsync(0);
    const secondRun = prepareAudio(requests, 0, label(second));
    await vi.advanceTimersByTimeAsync(3000);
    await Promise.all([firstRun, secondRun]);
    expect(first).toEqual(["0/2 sending", "0/2 unreachable", "2/2"]);
    expect(second).toEqual(["0/2 unreachable", "2/2"]);
  });

  it("can cancel while waiting for the web server to return", async () => {
    vi.useFakeTimers();
    fetchMock.mockRejectedValue(new TypeError("Connection refused"));
    const controller = new AbortController();
    const run = prepareAudio(requests, 0, undefined, controller.signal);
    const rejection = expect(run).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await rejection;
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps retrying a shared submission when one observer cancels during an outage", async () => {
    vi.useFakeTimers();
    fetchMock.mockRejectedValueOnce(new TypeError("Connection refused"))
      .mockResolvedValueOnce(response(status("running", 0)))
      .mockResolvedValue(response(status("done", 2)));
    const controller = new AbortController();
    const firstRun = prepareAudio(requests, 0, undefined, controller.signal);
    const secondRun = prepareAudio(requests, 0);
    const rejection = expect(firstRun).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await vi.advanceTimersByTimeAsync(1500);
    await rejection;
    await secondRun;
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(2);
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
  });

  it("submits all passages once, reconnects after reload, and retrieves stored audio", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(response(status("running", 0)))
      .mockResolvedValueOnce(response(status("running", 1)))
      .mockResolvedValueOnce(response(status("done", 2)));
    const progress = vi.fn();
    const run = prepareAudio(requests, 1, progress);
    await vi.advanceTimersByTimeAsync(1500);
    await run;
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ requests, start: 1 });
    expect(progress.mock.calls).toEqual([
      [0, 2, { id: "", state: "running", done: 0, total: 2, submitting: true }],
      [1, 2, status("running", 1)], [2, 2, status("done", 2)],
    ]);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    vi.resetModules();
    const reloaded = await import("./preparation");
    expect(reloaded.hasActivePreparation(requests)).toBe(false);
    fetchMock.mockResolvedValueOnce(new Response("audio", { headers: { "content-type": "audio/mpeg" } }));
    expect(await (await reloaded.preparedAudio("second"))?.text()).toBe("audio");
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe("/api/preparations/job-id/audio/1");
  });

  it("reattaches to a running job without submitting it again and retries a lost connection", async () => {
    vi.useFakeTimers();
    localStorage.setItem("readaloud:preparations", JSON.stringify([{ id: "saved-id", signature: "unused", keys: ["first", "second"], active: true }]));
    fetchMock.mockResolvedValueOnce(response(status("running", 0)))
      .mockRejectedValueOnce(new TypeError("Network disconnected"))
      .mockResolvedValueOnce(new Response("", { status: 502 }))
      .mockResolvedValueOnce(response(status("done", 2)));
    const run = prepareAudio(requests, 0);
    await vi.advanceTimersByTimeAsync(3000);
    await run;
    // Simulate a job left active when a page was closed.
    const entries = JSON.parse(localStorage.getItem("readaloud:preparations")!);
    entries.at(-1).active = true;
    localStorage.setItem("readaloud:preparations", JSON.stringify(entries));
    expect(hasActivePreparation(requests)).toBe(true);
    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(response(status("done", 2)));
    await prepareAudio(requests.map((r) => ({ ...r, cached: true })), 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/preparations/job-id");
  });

  it("cancels even when the user aborts before submission returns its job id", async () => {
    let submitted!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => { submitted = resolve; }))
      .mockResolvedValue(response(status("cancelled", 0)));
    const controller = new AbortController();
    const run = prepareAudio(requests, 0, undefined, controller.signal);
    const rejection = expect(run).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    submitted(response(status("running", 0)));
    await rejection;
    expect(fetchMock.mock.calls.at(-1)).toEqual(["/api/preparations/job-id", expect.objectContaining({ method: "DELETE", keepalive: true })]);
    expect(hasActivePreparation(requests)).toBe(false);
  });

  it("shares identical concurrent submissions and cancels only after the last observer aborts", async () => {
    vi.useFakeTimers();
    let submitted!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => { submitted = resolve; }))
      .mockImplementation(async () => response(status("running", 0)));
    const first = new AbortController(), second = new AbortController();
    const firstRun = prepareAudio(requests, 0, undefined, first.signal);
    const secondRun = prepareAudio(requests, 0, undefined, second.signal);
    const firstRejection = expect(firstRun).rejects.toMatchObject({ name: "AbortError" });
    first.abort();
    submitted(response(status("running", 0)));
    await firstRejection;
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(0);
    expect(hasActivePreparation(requests)).toBe(true);
    const secondRejection = expect(secondRun).rejects.toMatchObject({ name: "AbortError" });
    second.abort();
    await secondRejection;
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(1);
    expect(hasActivePreparation(requests)).toBe(false);
  });

  it("finishes a shared reading when another observer cancels during polling", async () => {
    vi.useFakeTimers();
    let done = false;
    fetchMock.mockImplementation(async () => response(status(done ? "done" : "running", done ? 2 : 0)));
    const controller = new AbortController();
    const firstRun = prepareAudio(requests, 0, undefined, controller.signal);
    const progress = vi.fn();
    const secondRun = prepareAudio(requests, 0, progress);
    await vi.advanceTimersByTimeAsync(0);
    const rejection = expect(firstRun).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await rejection;
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
    done = true;
    await vi.advanceTimersByTimeAsync(1500);
    await secondRun;
    expect(progress).toHaveBeenLastCalledWith(2, 2, status("done", 2));
    expect(hasActivePreparation(requests)).toBe(false);
  });

  it("surfaces job errors and permits regeneration after stored audio expires", async () => {
    fetchMock.mockResolvedValueOnce(response(status("running", 0)))
      .mockResolvedValueOnce(response({ ...status("error", 0), error: "Model terms need acceptance" }));
    await expect(prepareAudio(requests, 0)).rejects.toThrow("Model terms");
    expect(hasActivePreparation(requests)).toBe(false);
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }));
    expect(await preparedAudio("first")).toBeNull();
  });

  it("discovers another device's server audio and reuses it without submitting generation", async () => {
    fetchMock.mockResolvedValueOnce(response({ jobs: [{ ...status("done", 2), keys: ["first", "second"], available: [0, 1], engine: "kittentts", voice: "v", createdAt: 1 }] }));
    await refreshPreparationCatalog();
    expect(serverPreparedKeys()).toEqual(["first", "second"]);
    fetchMock.mockResolvedValueOnce(new Response("shared-audio", { headers: { "content-type": "audio/mpeg" } }));
    expect(await (await preparedAudio("second"))?.text()).toBe("shared-audio");
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe("/api/preparations/job-id/audio/1");
    fetchMock.mockResolvedValueOnce(response(status("done", 2)));
    await prepareAudio(requests, 0);
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("asks for the job list only if it changed, and reuses the copy it has when it did not", async () => {
    const jobs = [{ ...status("done", 2), keys: ["first", "second"], available: [0, 1], engine: "kittentts", voice: "v", createdAt: 1 }];
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ jobs }), { headers: { "content-type": "application/json", etag: '"v1"' } }))
      .mockResolvedValueOnce(new Response(null, { status: 304, headers: { etag: '"v1"' } }));
    expect(await refreshPreparationCatalog()).toEqual(jobs);
    expect(await refreshPreparationCatalog()).toEqual(jobs);
    expect(fetchMock.mock.calls[1][1].headers).toEqual({ "if-none-match": '"v1"' });
  });

  it("streams missing Phonon passages immediately and reuses ready ones even after cancellation", async () => {
    const keys = ["repeat", "repeat", "missing"];
    const job = { keys, available: [1], engine: "phonon", voice: "phonon:Easton", createdAt: 1, done: 0, total: keys.length };
    fetchMock.mockResolvedValueOnce(response({ jobs: [
      { ...job, id: "cancelled", state: "cancelled" },
      { ...job, available: [], id: "queued", state: "running", queued: true },
    ] }));
    localStorage.setItem("readaloud:preparations", JSON.stringify([{ id: "cancelled", keys, active: false }]));
    await refreshPreparationCatalog();
    fetchMock.mockClear();
    expect(await preparedAudio("missing")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(new Response("ready"));
    expect(await (await preparedAudio("repeat"))?.text()).toBe("ready");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/preparations/cancelled/audio/1");
  });
});
