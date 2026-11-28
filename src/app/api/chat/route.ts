import { NextRequest, NextResponse } from "next/server";
import { hasDb } from "@/lib/db";
import { answer, type ChatMsg } from "@/lib/chat";
export const maxDuration = 60;
// Protected by the login cookie (middleware); not in the token-only route list.
export async function POST(req: NextRequest) {
  if (!hasDb()) return NextResponse.json({ error: "no db" }, { status: 400 });
  const b = (await req.json().catch(() => ({}))) as { messages?: ChatMsg[]; lead?: number };
  const messages = (b.messages ?? []).filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string").slice(-10).map((m) => ({ role: m.role, text: m.text.slice(0, 4000) }));
  if (!messages.length || messages[messages.length - 1].role !== "user") return NextResponse.json({ error: "no question" }, { status: 400 });
  try { return NextResponse.json(await answer(messages, b.lead)); }
  catch (e) { return NextResponse.json({ error: (e as Error).message.slice(0, 200) }, { status: 502 }); }
}
