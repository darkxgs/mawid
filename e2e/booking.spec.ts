import { expect, test, type Page } from "@playwright/test";

// A patient books on the public page, then the front desk finds the booking.
// Each run uses a unique name so tests never depend on earlier runs.

const uniqueName = (prefix: string) => `${prefix} ${Date.now().toString(36)}`;

async function pickFirstFreeTime(page: Page) {
  await expect(page.getByRole("heading", { name: "Pick a time" })).toBeVisible();
  const slots = page.getByRole("radio");
  const nextDay = page.getByRole("button", { name: /Next free day/ });
  await expect(slots.first().or(nextDay)).toBeVisible();
  if (!(await slots.first().isVisible())) await nextDay.click();
  await slots.first().click();
  await expect(slots.first()).toHaveAttribute("aria-checked", "true");
}

test("a patient books a visit and gets a confirmation", async ({ page }) => {
  const name = uniqueName("E2E Patient");

  await page.goto("/b/noor-dental?lang=en");
  await expect(page.getByRole("heading", { name: "What would you like to book?" })).toBeVisible();

  await page.locator("section[aria-labelledby=service-title] button").first().click();
  await pickFirstFreeTime(page);
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Your details" })).toBeVisible();
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Mobile number").fill("501234567");
  await page.getByRole("button", { name: "Confirm booking" }).click();

  await expect(page.getByRole("heading", { name: "You're booked" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Change or cancel" })).toBeVisible();
});

test("the details form refuses an empty name and phone", async ({ page }) => {
  await page.goto("/b/noor-dental?lang=en");
  await page.locator("section[aria-labelledby=service-title] button").first().click();
  await pickFirstFreeTime(page);
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page.getByText("Enter your name.")).toBeVisible();
  await expect(page.getByText("Enter a mobile number we can reach on WhatsApp.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "You're booked" })).toHaveCount(0);
});

test("the booking page opens in Arabic, right to left, by default", async ({ page }) => {
  await page.goto("/b/noor-dental");
  const root = page.locator("div[dir=rtl][lang=ar]").first();
  await expect(root).toBeVisible();
  await expect(page.getByRole("heading", { name: "إيش الخدمة اللي تحتاجها؟" })).toBeVisible();

  await page.getByRole("button", { name: "التبديل إلى الإنجليزية" }).click();
  await expect(page.getByRole("heading", { name: "What would you like to book?" })).toBeVisible();
  await expect(page.locator("div[dir=ltr][lang=en]").first()).toBeVisible();
});

test("a new online booking shows up for the front desk", async ({ page }) => {
  const name = uniqueName("E2E Desk");

  await page.goto("/b/noor-dental?lang=en");
  await page.locator("section[aria-labelledby=service-title] button").first().click();
  await pickFirstFreeTime(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Mobile number").fill("509876543");
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page.getByRole("heading", { name: "You're booked" })).toBeVisible();

  await page.goto("/");
  await page.getByRole("button", { name: "Open the demo clinic" }).first().click();
  await page.waitForURL(/\/dashboard/);

  await page.goto("/dashboard/bookings");
  await page.getByRole("textbox", { name: "Search" }).fill(name);
  // The page renders a table on desktop and cards on mobile; check whichever is shown.
  await expect(page.getByText(name).filter({ visible: true }).first()).toBeVisible();
});
