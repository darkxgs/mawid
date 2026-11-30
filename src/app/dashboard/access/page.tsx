import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { AccessView } from "@/components/dashboard/access-view";
import { requireBusiness } from "@/server/auth";
import { entraConfig } from "@/server/entra";
import { listTeamAccess } from "@/server/team";
import { appUrl } from "@/lib/messages";

export const metadata: Metadata = { title: "Access" };

export default function AccessPage() {
  return (
    <Suspense fallback={<div className="m-8 h-[60vh] animate-pulse rounded-panel bg-mist-2" />}>
      <Access />
    </Suspense>
  );
}

async function Access() {
  await connection();
  const { db, business } = await requireBusiness("access.manage");
  const team = await listTeamAccess(db, business.id);
  return (
    <AccessView
      tenantId={business.entraTenantId}
      microsoftReady={!!entraConfig()}
      signInUrl={`${appUrl()}/login`}
      owner={team.owner ? { name: team.owner.name, email: team.owner.email } : null}
      people={team.people.map((p) => ({ id: p.id, name: p.name, email: p.email, role: p.role }))}
      pending={team.pending.map((i) => ({ id: i.id, email: i.email, role: i.role, createdAt: i.createdAt.toISOString() }))}
    />
  );
}
