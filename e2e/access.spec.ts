import { expect, test } from "@playwright/test";

// The owner turns on Microsoft sign-in, invites a receptionist, withdraws the
// invite, and finds each step in the activity log.

test("the owner manages who has access, and every change is logged", async ({ page }) => {
  const email = `desk-${Date.now().toString(36)}@clinic.test`;

  await page.goto("/");
  await page.getByRole("button", { name: "Open the demo clinic" }).first().click();
  await page.waitForURL(/\/dashboard/);

  await page.goto("/dashboard/access");
  await expect(page.getByRole("heading", { name: "Access", level: 1 })).toBeVisible();

  await page.getByLabel("Directory (tenant) ID").fill("not-a-tenant");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Paste the Directory \(tenant\) ID/)).toBeVisible();

  await page.getByLabel("Directory (tenant) ID").fill("72f988bf-86f1-41af-91ab-2d7cd011db47");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Microsoft sign-in is on.")).toBeVisible();

  await page.getByLabel("Work email").fill(email);
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  await expect(page.getByText(`Invited ${email}.`)).toBeVisible();

  const row = page.getByRole("listitem").filter({ hasText: email });
  await expect(row.getByText("Invited", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Withdraw" }).click();
  await expect(row).toHaveCount(0);

  await page.goto("/dashboard/activity");
  await expect(page.getByText(`withdrew the invite for ${email}`)).toBeVisible();
  await expect(page.getByText(`invited ${email} as reception`)).toBeVisible();
});
