import type { NextRequest } from "next/server";
import { sessionAccess } from "@/server/auth";
import { getCatalog } from "@/server/catalog";
import { getAvailability, rulesOf } from "@/server/bookings";
import { errorResponse, serializeDays } from "@/server/public";
import { isDateStr } from "@/lib/time";

/** Staff view of free times: no minimum notice, any date ahead. */
export async function GET(req: NextRequest) {
  const access = await sessionAccess("bookings.write");
  if (!access) return Response.json({ error: "unauthorized" }, { status: 401 });
  const q = req.nextUrl.searchParams;
  const serviceId = q.get("service");
  const date = q.get("date");
  if (!serviceId || !isDateStr(date)) return Response.json({ error: "invalid" }, { status: 400 });
  try {
    const { db, business } = access;
    const catalog = await getCatalog(db, business);
    const days = await getAvailability(db, business, catalog, {
      serviceId,
      staffId: q.get("staff") || null,
      from: date,
      days: 1,
      now: new Date(),
      rules: { ...rulesOf(business), minNoticeMin: 0, maxAdvanceDays: 365 },
    });
    return Response.json({ days: serializeDays(days) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
