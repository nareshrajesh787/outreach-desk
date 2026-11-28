import { NextRequest, NextResponse } from "next/server";
import { hasDb } from "@/lib/db";
import { draftFollowUps } from "@/lib/followups";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return new NextResponse("no", { status: 401 });
  if (!hasDb()) return NextResponse.json({ error: "no db" }, { status: 400 });
  return NextResponse.json(await draftFollowUps({ limit: Number(req.nextUrl.searchParams.get("limit")) || 10 }));
}
