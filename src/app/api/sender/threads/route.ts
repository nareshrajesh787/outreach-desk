import { NextRequest, NextResponse } from "next/server";
import { hasDb } from "@/lib/db";
import { getThreads, outcomeOf, needsAction } from "@/lib/threads";
export const maxDuration = 30;
// Read-only list of conversations with an outcome, for the daily update and quick checks. Token only, no cookie.
export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.SENDER_TOKEN}`) return new NextResponse("no", { status: 401 });
  if (!hasDb()) return NextResponse.json({ error: "no db" }, { status: 400 });
  const threads = await getThreads();
  return NextResponse.json({ threads: threads.map((t) => {
    const lastIn = [...t.items].reverse().find((i) => i.type === "in");
    return {
      lead_id: t.lead_id, name: t.name, org: t.org, track: t.track, email: t.email, subject: t.subject, outcome: outcomeOf(t), class: t.reply_class,
      needs_you: needsAction(t), last_at: t.last_at, summary: t.reply_summary,
      last_reply: lastIn && lastIn.type === "in" ? lastIn.body.slice(0, 1200) : null,
      draft: t.draft ? { status: t.draft.status, kind: t.draft.kind } : null,
    };
  }) });
}
