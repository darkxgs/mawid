import { describe, expect, it } from "vitest";
import { can, PAGE_PERMISSION, statusPermission } from "./permissions";

describe("permissions", () => {
  it("gives the owner everything", () => {
    for (const perm of Object.values(PAGE_PERMISSION)) expect(can("owner", perm)).toBe(true);
  });

  it("lets reception run the desk but not the business", () => {
    expect(can("reception", "bookings.write")).toBe(true);
    expect(can("reception", "messages.view")).toBe(true);
    for (const p of ["insights.view", "catalog.manage", "settings.manage", "access.manage", "audit.view"] as const) expect(can("reception", p)).toBe(false);
  });

  it("lets doctors see the schedule and mark visits, nothing more", () => {
    expect(can("doctor", "bookings.view")).toBe(true);
    expect(can("doctor", "bookings.attend")).toBe(true);
    expect(can("doctor", "bookings.write")).toBe(false);
    expect(can("doctor", "messages.view")).toBe(false);
  });

  it("asks for attend to complete or no-show, and write for the rest", () => {
    expect(statusPermission("completed")).toBe("bookings.attend");
    expect(statusPermission("no_show")).toBe("bookings.attend");
    expect(statusPermission("cancelled")).toBe("bookings.write");
  });
});
