import { test, expect } from "./fixtures";
import { hash } from "../../src/lib/hash";
import { TEXT, composeText, prepareFromPlayer, seedLibrary } from "./helpers";

test.describe("Phonon voices (stub server)", () => {
  test("lists the server's Phonon voices under their own service", async ({ page }) => {
    await page.goto("/voices");
    // The stub offers six catalogue voices, one the app has never heard of, and "default".
    await expect(page.locator('[data-voice^="phonon:"]')).toHaveCount(7);
    await expect(page.locator('[data-voice="phonon:Captain Silas Blackwater"]')).toBeVisible();
    await expect(page.locator('[data-voice="phonon:Newcomer"]')).toBeVisible();
    await expect(page.locator('[data-voice="phonon:default"]')).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Phonon" })).toBeVisible();
  });

  test("previewing a Phonon voice goes straight to its own proxy", async ({ page }) => {
    await page.goto("/voices");
    const speech = page.waitForResponse((r) => r.url().includes("/api/phonon/v1/audio/speech") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Preview Hugh" }).click();
    const r = await speech;
    expect(r.status()).toBe(200);
    expect(JSON.parse(r.request().postData() ?? "{}")).toMatchObject({ model: "gradium/phonon-31m-en", voice: "Hugh", speed: 1, response_format: "opus" });
    await expect.poll(() => page.evaluate(() => {
      const rows = JSON.parse(localStorage.getItem("readaloud:usage") ?? "{}").rows ?? [];
      return rows.filter((row: { provider: string }) => row.provider === "phonon").length;
    }), { timeout: 10_000 }).toBeGreaterThan(0);
  });

  test("an expired device save rebuilds only missing passages on Phonon and resumes batch downloading", async ({ page }) => {
    await seedLibrary(page, ["phonon:Hugh"]);
    const firstKey = `phonon:gradium/phonon-31m-en|phonon:Hugh|${hash("First paragraph.")}`;
    const expiredId = "00000000-0000-4000-8000-000000000001";
    await page.evaluate(async (firstKey) => {
      await new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("readaloud");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction("audio", "readwrite");
          tx.objectStore("audio").put({ key: firstKey, blob: new Blob(["already saved"]), mime: "audio/mpeg", duration: 1, createdAt: Date.now() });
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      });
    }, firstKey);
    await page.addInitScript((expiredId) => {
      localStorage.setItem("readaloud:preparation-queue", JSON.stringify({ state: { jobs: [{
        id: "restored", serverId: expiredId, docId: "First", title: "First document", done: 2, total: 2,
        status: "saving", openaiModel: "tts-1", wordTimings: false,
        voice: { id: "phonon:Hugh", name: "Hugh", engine: "phonon", kind: "preset", tags: [], hue: 1, lang: "EN" },
      }] }, version: 0 }));
    }, expiredId);
    let directSpeech = 0;
    page.on("request", req => { if (req.url().endsWith("/api/phonon/v1/audio/speech")) directSpeech++; });
    const replacement = page.waitForResponse(r => r.url().endsWith("/api/preparations") && r.request().method() === "POST");
    const download = page.waitForResponse(r => /\/api\/preparations\/[^/]+\/audio$/.test(r.url()) && r.status() === 200);
    await page.reload();
    const submission = await replacement;
    expect(submission.status()).toBe(202);
    expect(submission.request().postDataJSON().requests.map((r: { cached: boolean }) => r.cached)).toEqual([true, false]);
    const { id } = await submission.json();
    expect((await download).url()).toContain(`/${id}/audio`);
    expect((await download).request().postDataJSON()).toEqual([1]);
    await expect(page.getByRole("img", { name: "Hugh: 100% prepared", exact: true })).toBeVisible();
    expect(directSpeech).toBe(0);
  });

  test("preparing a Phonon reading prepares all of it on the server's Phonon machine", async ({ page, context }) => {
    await page.goto("/voices");
    await page.locator('[data-voice="phonon:Hugh"]').getByRole("button", { name: "Use" }).click();
    await page.goto("/");
    const unique = Date.now().toString(36);
    await composeText(page, `${TEXT}\n\nA third paragraph makes a third passage of reading ${unique}.`);
    let voicestudio = 0;
    page.on("request", (q) => { if (q.url().includes("/api/vs/v1/audio/speech")) voicestudio++; });
    // Live passages wait until preparing is asked for, so playback can't cache the whole reading first.
    let asked!: () => void;
    const preparing = new Promise<void>((resolve) => { asked = resolve; });
    page.on("request", (q) => { if (q.url().endsWith("/api/preparations") && q.method() === "POST") asked(); });
    await page.route("**/api/phonon/v1/audio/speech", async (route) => { await preparing; await route.fallback(); });
    await page.getByTestId("listen").click();
    await page.waitForURL(/\/read\/[a-z0-9-]+$/);
    const submitted = page.waitForResponse((r) => r.url().endsWith("/api/preparations") && r.request().method() === "POST");
    await prepareFromPlayer(page);
    const response = await submitted;
    expect(response.status()).toBe(202);
    const requests = JSON.parse(response.request().postData() ?? "{}").requests as { engine: string; voice: string; protocol: string }[];
    expect(requests).toHaveLength(3);
    expect(requests.every((item) => item.engine === "phonon" && item.voice === "phonon:Hugh" && item.protocol === "openai")).toBe(true);
    const job = await response.json() as { id: string };
    await expect(page.getByRole("button", { name: /^(Play|Pause)/ })).toHaveAttribute("data-playing", "true");
    await expect(page.getByText("Audio prepared — playback no longer waits on the server", { exact: true })).toBeVisible();
    expect(await (await context.request.get(`/api/preparations/${job.id}`)).json()).toMatchObject({ state: "done", done: 3, total: 3, worker: "Phonon" });
    // The reading is shared: any device can fetch it from the web server.
    const clip = await context.request.get(`/api/preparations/${job.id}/audio/2`);
    expect(clip.status()).toBe(200);
    expect(clip.headers()["content-type"]).toContain("audio/");
    expect(voicestudio).toBe(0);
    await expect(page.getByTestId("speech-error")).toHaveCount(0);
  });
});
