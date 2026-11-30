/**
 * Browser-free tests for the sign-in screen: Story drives `update`, Scene drives the view, and
 * the shell test checks it opens and closes with its page.
 */
import { Option } from "effect";
import { Scene, Story } from "foldkit";
import type { Url } from "foldkit/url";
import { describe, expect, test } from "vitest";
import { update as shellUpdate } from "../shell/update";
import type { Model as ShellModel } from "../shell/model";
import { Navigate, SendMagicLink, ShowToast, SignInLocally, StartGoogle } from "./commands";
import { Message, type Model } from "./model";
import { init, update } from "./update";
import { view } from "./view";

const served = (email = ""): Model => init({ email, builtInProxy: true }).model;
const demo = (email = ""): Model => init({ email, builtInProxy: false }).model;

describe("update", () => {
  test("sends one link at a time, and says so when it has gone", () => {
    Story.story(
      update,
      Story.given(served()),
      Story.message(Message.ChangedEmail({ email: "sam@example.com" })),
      Story.message(Message.SubmittedEmail()),
      Story.model((model: Model) => expect(model.phase._tag).toBe("Sending")),
      Story.Command.expectExact(SendMagicLink({ email: "sam@example.com" })),
      Story.Command.resolve(SendMagicLink, Message.SucceededSendLink()),
      Story.model((model: Model) => expect(model.phase._tag).toBe("Sent")),
    );
    // A second submit while the first is out sends nothing, and the address can't change under it.
    const sending = update(served("sam@example.com"), Message.SubmittedEmail()).model;
    expect(update(sending, Message.SubmittedEmail()).commands ?? []).toEqual([]);
    expect(update(sending, Message.ChangedEmail({ email: "x@example.com" })).model.email).toBe("sam@example.com");
  });

  test("a failed send says so and lets the address be sent again", () => {
    Story.story(
      update,
      Story.given(served("sam@example.com")),
      Story.message(Message.SubmittedEmail()),
      Story.Command.resolve(SendMagicLink, Message.FailedSendLink({ error: "HTTP 502" })),
      Story.Command.expectExact(ShowToast({ message: "Couldn't reach the sign-in service" })),
      Story.Command.resolve(ShowToast, Message.CompletedShowToast()),
      Story.model((model: Model) => expect(model.phase._tag).toBe("Editing")),
    );
  });

  test("without a sign-in service: nothing is sent, and Google says it needs the cloud API", () => {
    const sent = update(demo("sam@example.com"), Message.SubmittedEmail());
    expect(sent.model.phase._tag).toBe("Sent");
    expect(sent.commands ?? []).toEqual([]);
    expect(update(demo(), Message.ClickedGoogle()).commands?.map((c) => [c.name, c.args])).toEqual([["ShowToast", { message: "Google sign-in needs the cloud API" }]]);
    expect(update(served(), Message.ClickedGoogle()).commands?.map((c) => c.name)).toEqual(["StartGoogle"]);
  });
});

describe("view", () => {
  test("the form, Google, and leaving without an account", () => {
    Scene.scene({ update, view }, Scene.given(served("sam@example.com")),
      Scene.expect(Scene.role("heading", { name: "ReadAloud" })).toExist(),
      Scene.expect(Scene.label("Email")).toHaveValue("sam@example.com"),
      Scene.expect(Scene.role("button", { name: "Send magic link" })).toBeEnabled(),
      Scene.click(Scene.role("button", { name: "Continue with Google" })),
      Scene.Command.resolve(StartGoogle, Message.CompletedStartGoogle()),
      Scene.click(Scene.role("button", { name: "Continue without an account" })),
      Scene.Command.resolve(Navigate, Message.CompletedNavigate()),
    );
  });

  test("while sending the button is busy; once sent, the note names the address", () => {
    Scene.scene({ update, view }, Scene.given({ ...served("sam@example.com"), phase: { _tag: "Sending" } } satisfies Model),
      Scene.expect(Scene.role("button", { name: "Send magic link" })).toBeDisabled(),
      Scene.expect(Scene.role("button", { name: "Send magic link" })).toHaveAttr("aria-busy", "true"),
    );
    Scene.scene({ update, view }, Scene.given({ ...served("sam@example.com"), phase: { _tag: "Sent" } } satisfies Model),
      Scene.expect(Scene.role("status")).toHaveText(/sent a sign-in link to sam@example.com/),
      Scene.expect(Scene.role("button", { name: "Open the app (no API configured)" })).toBeAbsent(),
      Scene.expect(Scene.label("Email")).toBeAbsent(),
    );
  });

  test("the local demo signs in on this device", () => {
    Scene.scene({ update, view }, Scene.given({ ...demo("sam@example.com"), phase: { _tag: "Sent" } } satisfies Model),
      Scene.click(Scene.role("button", { name: "Open the app (no API configured)" })),
      Scene.Command.resolve(SignInLocally, Message.CompletedSignInLocally()),
    );
  });
});

describe("in the shell", () => {
  const url = (pathname: string): Url => ({ protocol: "http:", host: "app.test", port: Option.none(), pathname, search: Option.none(), hash: Option.none() });
  const world = {
    theme: "dark", themeName: "ReadAloud Dark", scheme: "dark", background: "#161412", railOpen: true, email: "sam@example.com", localVoice: false,
    builtInProxy: true, speechApi: true, audioLimit: 1, libraryCount: 0, docId: null, playing: false, speed: 1, voiceName: "Easton",
    focus: false, menuOpen: false, shortcutsOpen: false, offline: false, preparing: null, preparationError: null, speechError: null, reconnecting: false, toast: null,
  } as const;
  const shell: ShellModel = { pathname: "/library", breakpoint: "sm", world, practice: Option.none(), auth: Option.none(), studio: Option.none(), linux: Option.none(), settings: Option.none(), touch: false };

  test("opens with the address already given, and is let go on leaving", () => {
    const opened = shellUpdate(shell, { _tag: "ChangedUrl", url: url("/auth") }).model;
    expect(Option.map(opened.auth, (auth) => auth.email)).toEqual(Option.some("sam@example.com"));
    expect(Option.isNone(shellUpdate(opened, { _tag: "ChangedUrl", url: url("/") }).model.auth)).toBe(true);
  });
});
