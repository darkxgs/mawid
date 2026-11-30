// Who may do what in the dashboard. Pure, so the nav (client) and the server
// share one table, and it's easy to test.

export type Role = "owner" | "reception" | "doctor";

export type Permission =
  | "bookings.view" // Today, Bookings list, CSV export
  | "bookings.write" // create, move, cancel, confirm
  | "bookings.attend" // mark completed or no-show
  | "messages.view"
  | "assistant.use"
  | "insights.view"
  | "catalog.manage" // services, team members, hours, time off
  | "settings.manage"
  | "access.manage" // invites, roles, Microsoft sign-in
  | "audit.view";

const GRANTS: Record<Role, readonly Permission[]> = {
  owner: [
    "bookings.view",
    "bookings.write",
    "bookings.attend",
    "messages.view",
    "assistant.use",
    "insights.view",
    "catalog.manage",
    "settings.manage",
    "access.manage",
    "audit.view",
  ],
  reception: ["bookings.view", "bookings.write", "bookings.attend", "messages.view", "assistant.use"],
  doctor: ["bookings.view", "bookings.attend"],
};

export function can(role: Role, permission: Permission) {
  return GRANTS[role].includes(permission);
}

export const ROLE_LABEL: Record<Role, string> = { owner: "Owner", reception: "Receptionist", doctor: "Doctor" };

export const ROLE_HINT: Record<Exclude<Role, "owner">, string> = {
  reception: "Books, moves and cancels visits, reads messages, uses the assistant.",
  doctor: "Sees the schedule and marks visits completed or no-show.",
};

/** The permission each dashboard page needs. */
export const PAGE_PERMISSION: Record<string, Permission> = {
  "/dashboard": "bookings.view",
  "/dashboard/bookings": "bookings.view",
  "/dashboard/assistant": "assistant.use",
  "/dashboard/messages": "messages.view",
  "/dashboard/insights": "insights.view",
  "/dashboard/services": "catalog.manage",
  "/dashboard/team": "catalog.manage",
  "/dashboard/settings": "settings.manage",
  "/dashboard/access": "access.manage",
  "/dashboard/activity": "audit.view",
};

/** Booking status changes: attending a visit is allowed to doctors, the rest needs write access. */
export function statusPermission(status: "confirmed" | "completed" | "cancelled" | "no_show"): Permission {
  return status === "completed" || status === "no_show" ? "bookings.attend" : "bookings.write";
}
