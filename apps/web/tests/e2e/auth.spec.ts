import { test, expect } from "./fixtures";

// The sign-in page asks the app's server for a magic link and says what happened.

test("a magic link: one request with the address, then a note that it was sent", async ({ page }) => {
  const asked: unknown[] = [];
  await page.route("**/api/vs/auth/magic-link", async (route) => {
    asked.push(route.request().postDataJSON());
    await new Promise((done) => setTimeout(done, 400));
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto("/auth");
  await expect(page.getByRole("heading", { name: "ReadAloud" })).toBeVisible();
  await page.getByLabel("Email").fill("sam@example.com");
  await page.getByRole("button", { name: "Send magic link" }).click();
  // Busy while the request is out, so a second press sends nothing.
  await expect(page.getByRole("button", { name: "Send magic link" })).toBeDisabled();
  await expect(page.getByRole("status").filter({ hasText: "Check your inbox" })).toContainText("We sent a sign-in link to sam@example.com.");
  expect(asked).toEqual([{ email: "sam@example.com" }]);
});

test("a sign-in service that fails says so, and the address can be sent again", async ({ page }) => {
  await page.route("**/api/vs/auth/magic-link", (route) => route.fulfill({ status: 502, body: "" }));
  await page.goto("/auth");
  await page.getByLabel("Email").fill("sam@example.com");
  await page.getByRole("button", { name: "Send magic link" }).click();
  await expect(page.getByText("Couldn't reach the sign-in service")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send magic link" })).toBeEnabled();
  await expect(page.getByLabel("Email")).toHaveValue("sam@example.com");
});

test("continuing without an account opens the app, with its sidebar back", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/auth");
  await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
  await page.getByRole("button", { name: "Continue without an account" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
});
