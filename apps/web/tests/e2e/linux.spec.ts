import { test, expect } from "./fixtures";
import { composeAndListen } from "./helpers";

// The Linux page mocks the Omarchy surfaces, bound to whatever the player has open.

test("with nothing open, every surface says so", async ({ page }) => {
  await page.goto("/linux");
  await expect(page.getByRole("heading", { name: "Linux client · Omarchy surfaces" })).toBeVisible();
  await expect(page.getByRole("button", { name: "ReadAloud: idle" })).toBeVisible();
  await expect(page.getByRole("group", { name: "mako notification" })).toContainText("Nothing playing. Open a document in the Reader first.");
  await expect(page.getByRole("group", { name: "mako notification" })).toContainText("idle");
});

test("the surfaces follow the reading and control it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await composeAndListen(page);
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Set up the Linux client" }).click();
  await expect(page).toHaveURL(/\/linux$/);
  const notification = page.getByRole("group", { name: "mako notification" });
  await expect(page.getByRole("button", { name: /^ReadAloud: speaking/ })).toBeVisible();
  await expect(notification).toContainText("The quick brown fox jumps over the lazy dog.");
  await expect(notification).toContainText("now · speaking");
  // The notification's Pause pauses, and every surface says so.
  await notification.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByRole("button", { name: "ReadAloud: paused" })).toBeVisible();
  await expect(notification.getByRole("button", { name: "Resume" })).toBeVisible();
  // The mini-window's Next moves to the next sentence.
  await page.locator("[data-screen=linux]").getByRole("button", { name: "Next sentence" }).click();
  await expect(notification).toContainText("Pack my box with five dozen liquor jugs!");
});
