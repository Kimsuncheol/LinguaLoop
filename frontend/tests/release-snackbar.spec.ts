import { test, expect } from "@playwright/test";

test("release snackbar stays at the bottom, dismisses, and announces each newer release", async ({ page }) => {
  const olderRelease = { id: "2000-01-01T00:00:00.000Z", message: "Older build" };
  let release = olderRelease;
  await page.route("**/api/auth/me", route => route.fulfill({ status: 401, json: { error: "unauthorized" } }));
  await page.route("**/app-release.json", route => route.fulfill({ json: release }));
  await Promise.all([page.waitForResponse("**/app-release.json"), page.goto("/")]);
  const snackbar = page.getByRole("complementary", { name: "LinguaLoop update" });
  await expect(snackbar).toHaveCount(0);
  release = { id: "2098-01-01T00:00:00.000Z", message: "First improvements" };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(snackbar).toContainText("Update available");
  await expect(snackbar).not.toContainText("First improvements");
  await expect(snackbar).toHaveCSS("position", "fixed");
  const box = (await snackbar.boundingBox())!;
  const nav = (await page.getByRole('navigation', { name: 'Main navigation' }).boundingBox())!;
  const navGap = nav.y - (box.y + box.height);
  expect(navGap).toBeGreaterThanOrEqual(0);
  expect(navGap).toBeLessThanOrEqual(20);
  expect(nav.y + nav.height).toBe(844);
  expect(box.x).toBeGreaterThanOrEqual(16);
  expect(box.x + box.width).toBeLessThanOrEqual(374);
  await expect(snackbar.getByRole("status")).toHaveAttribute("aria-live", "polite");
  const update = snackbar.getByRole("button", { name: "Update now" });
  const status = snackbar.getByRole("status");
  await expect(update).toBeVisible();
  const updateBox = (await update.boundingBox())!;
  const statusBox = (await status.boundingBox())!;
  expect(updateBox.x).toBeGreaterThanOrEqual(statusBox.x + statusBox.width);
  expect(updateBox.height).toBeGreaterThanOrEqual(44);
  await snackbar.getByRole("button", { name: "Dismiss update notification" }).click();
  await expect(snackbar).toHaveCount(0);
  release = { id: "2099-01-01T00:00:00.000Z", message: "Next improvements include redesigned lesson cards, compact updates, and more room to browse expressions." };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(snackbar).toContainText("Update available");
  await expect(snackbar).not.toContainText("Next improvements");
  await page.setViewportSize({ width: 320, height: 700 });
  await expect(update).toBeVisible();
  const narrowBar = (await snackbar.boundingBox())!;
  const narrowUpdate = (await update.boundingBox())!;
  expect(narrowUpdate.x + narrowUpdate.width).toBeLessThanOrEqual(narrowBar.x + narrowBar.width);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(snackbar).toBeVisible();
  release = olderRelease;
  await Promise.all([
    page.waitForResponse("**/app-release.json"),
    page.waitForEvent("load"),
    snackbar.getByRole("button", { name: "Update now" }).click(),
  ]);
  await expect(snackbar).toHaveCount(0);
});
