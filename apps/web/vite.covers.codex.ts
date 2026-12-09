import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Effect, Layer } from "effect";
import { CoverSettings, ImageError, ImageModel } from "./vite.covers.service";
import { cleanSvg, svgMessages } from "./vite.covers.svg";

const run = promisify(execFile);
const loginNeeded = () => new ImageError({ message: "Sign in to Codex with ChatGPT on the cover server.", retryable: false, hold: "key" });
const drawingFailed = () => new ImageError({ message: "Codex could not finish this cover. Retry the cover.", retryable: false });

/** Each drawing uses the CLI's ChatGPT login. The model only needs the brief and its final answer. */
export async function drawWithCodex(model: string, prompt: string, signal: AbortSignal): Promise<string> {
  const cwd = await mkdtemp(join(tmpdir(), "readaloud-cover-"));
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME };
  const options = { cwd, env, signal, maxBuffer: 2_000_000 };
  try {
    const login = await run("codex", ["login", "status"], options).catch(() => { throw loginNeeded(); });
    if (!/Logged in using ChatGPT/i.test(login.stdout + login.stderr)) throw loginNeeded();

    const request = run("codex", [
      "exec", "--ignore-user-config", "--ignore-rules", "--ephemeral", "--skip-git-repo-check",
      "-c", 'approval_policy="never"', "-c", 'forced_login_method="chatgpt"',
      "-c", 'default_permissions="illustration"', "-c", 'permissions.illustration.filesystem={":root"="deny"}',
      "-c", 'permissions.illustration.network.enabled=false', "-c", 'web_search="disabled"',
      "-c", "project_doc_max_bytes=0", "-c", "skills.include_instructions=false",
      "--disable", "shell_tool", "--disable", "unified_exec", "--disable", "code_mode_host",
      "--disable", "plugins", "--disable", "apps", "--disable", "image_generation", "--disable", "view_image",
      "--disable", "multi_agent", "-c", 'model_reasoning_effort="low"', "--model", model, "-",
    ], options);
    // If the CLI stops before reading the brief, its exit status carries the error.
    request.child.stdin?.on("error", () => {});
    request.child.stdin?.end(svgMessages(prompt).map(({ content }) => content).join("\n\n"));
    try {
      return (await request).stdout;
    } catch (error) {
      const stderr = String((error as { stderr?: string }).stderr ?? "");
      // Inspect only CLI error lines. The command also echoes the article and drawing to stderr.
      const errors = stderr.split("\n").filter((line) => /^ERROR:/i.test(line)).join(" ");
      if (/usage.limit|rate.limit|quota|too many requests/i.test(errors)) {
        throw new ImageError({ message: "The ChatGPT usage limit was reached. Covers will resume when it resets.", retryable: false, hold: "busy" });
      }
      if (/unauthorized|sign in|not logged in|401/i.test(errors)) throw loginNeeded();
      throw drawingFailed();
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

export const codexArtist = (draw = drawWithCodex) => Layer.effect(ImageModel, Effect.gen(function*() {
  const settings = yield* CoverSettings;
  const generate = Effect.fn("ImageModel.codex")(function*(prompt: string) {
    const answer = yield* Effect.tryPromise({
      try: (signal) => draw(settings.model, prompt, signal),
      catch: (error) => error instanceof ImageError ? error : drawingFailed(),
    });
    const svg = cleanSvg(answer);
    if (!svg) return yield* drawingFailed();
    return new Uint8Array(Buffer.from(svg));
  }, Effect.timeoutOrElse({ duration: "240 seconds", orElse: () => Effect.fail(drawingFailed()) }));
  return ImageModel.of({ generate });
}));
