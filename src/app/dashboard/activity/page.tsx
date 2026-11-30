import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageHeader } from "@/components/dashboard/common";
import { requireBusiness } from "@/server/auth";
import { listAudit } from "@/server/team";

export const metadata: Metadata = { title: "Activity" };

export default function ActivityPage() {
  return (
    <Suspense fallback={<div className="m-8 h-[60vh] animate-pulse rounded-panel bg-mist-2" />}>
      <Activity />
    </Suspense>
  );
}

async function Activity() {
  await connection();
  const { db, business } = await requireBusiness("audit.view");
  const rows = await listAudit(db, business.id);
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: business.timezone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="px-4 py-6 sm:px-8 sm:py-8">
      <PageHeader
        title="Activity"
        description="Every change made from the dashboard: bookings, services, team, settings and access, with who made it. The latest 200 entries."
      />
      {rows.length ? (
        <ol className="mt-6 max-w-3xl divide-y divide-mist overflow-hidden rounded-panel border border-mist bg-card">
          {rows.map((r) => (
            <li key={r.id} className="grid gap-1 px-5 py-3 sm:grid-cols-[132px_minmax(0,1fr)] sm:gap-4">
              <time dateTime={r.createdAt.toISOString()} className="tnum text-[13px] text-muted">
                {fmt.format(r.createdAt)}
              </time>
              <p className="text-[14px]">
                <span className="font-medium">{r.actorName}</span> <span className="text-ink-2">{lowerFirst(r.summary)}</span>
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-6 text-[14px] text-muted">Nothing yet. Changes made from the dashboard will show up here.</p>
      )}
    </div>
  );
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
