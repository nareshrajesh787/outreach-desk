import { sql, hasDb, migrate } from "@/lib/db";
import { needsDraft } from "@/lib/replies";
import type { Email, Reply } from "@/lib/types";

export type Item =
  | { type: "out"; at: string; subject: string; body: string; kind: string }
  | { type: "in"; at: string; id: number; from: string | null; body: string; reply_class: string | null; summary: string | null; summaryOnly?: boolean }
  | { type: "draft"; at: string; email: Email };
export type Thread = {
  id: number; lead_id: number; name: string; org: string | null; track: string; email: string | null; subject: string; status: string; handled: boolean;
  reply_class: string | null; reply_summary: string | null; last_at: string; items: Item[]; latestReply: Reply | null; draft: Email | null; replied: boolean;
  fu: { sent: number; pending: Email | null; lastOutAt: string | null; due: boolean };
};

type BaseRow = { id: number; lead_id: number; kind: string; subject: string; body: string; sent_at: string | null; status: string; handled: boolean; reply_class: string | null; reply_summary: string | null; name: string; org: string | null; track: string; email: string | null };

/**
 * One thread per lead: every message we sent (first email and follow-ups), everything they wrote back,
 * and our reply drafts, in order. `all: true` also returns conversations nobody has answered yet.
 */
export async function getThreads(opts: { all?: boolean; leadIds?: number[] } = {}): Promise<Thread[]> {
  if (!hasDb()) return [];
  await migrate();
  const ids = opts.leadIds ?? null;
  const base = (await sql()`SELECT e.id, e.lead_id, e.kind, e.subject, e.body, e.sent_at, e.status, e.handled, e.reply_class, e.reply_summary, l.name, l.org, l.track, l.email
    FROM emails e JOIN leads l ON l.id=e.lead_id
    WHERE (${ids}::int[] IS NULL OR e.lead_id = ANY(${ids}::int[])) AND e.kind<>'reply' AND (e.status IN ('sent','replied','bounced') OR EXISTS (SELECT 1 FROM replies r WHERE r.email_id=e.id))
    ORDER BY e.sent_at NULLS LAST, e.id`) as unknown as BaseRow[];
  const msgs = (await sql()`SELECT * FROM replies WHERE (${ids}::int[] IS NULL OR lead_id = ANY(${ids}::int[])) ORDER BY received_at`) as unknown as Reply[];
  const drafts = (await sql()`SELECT * FROM emails WHERE (kind='reply' OR (kind IN ('fu1','fu2') AND status IN ('review','held','queued'))) AND (${ids}::int[] IS NULL OR lead_id = ANY(${ids}::int[])) ORDER BY created_at`) as unknown as Email[];

  const byLead = new Map<number, BaseRow[]>();
  for (const b of base) byLead.set(b.lead_id, [...(byLead.get(b.lead_id) ?? []), b]);

  const out: Thread[] = [];
  for (const [leadId, rows] of byLead) {
    const first = rows[0];
    const ids = new Set(rows.map((r) => r.id));
    const mine = msgs.filter((m) => m.lead_id === leadId || ids.has(m.email_id));
    const replied = mine.length > 0 || rows.some((r) => r.status === "replied");
    if (!replied && !opts.all) continue;
    const items: Item[] = rows.filter((r) => r.sent_at).map((r) => ({ type: "out", at: r.sent_at as string, subject: r.subject, body: r.body, kind: r.kind }));
    for (const m of mine) items.push({ type: "in", at: m.received_at, id: m.id, from: m.from_addr, body: m.body ?? "", reply_class: m.reply_class, summary: m.summary });
    const flagged = rows.find((r) => r.status === "replied");
    if (!mine.length && flagged) items.push({ type: "in", at: flagged.sent_at ?? new Date().toISOString(), id: 0, from: first.email, body: "", reply_class: flagged.reply_class, summary: flagged.reply_summary, summaryOnly: true });
    const myDrafts = drafts.filter((d) => d.lead_id === leadId || (d.parent_id != null && mine.some((m) => m.id === d.parent_id)));
    const fuSent = rows.filter((r) => ["fu1", "fu2"].includes(r.kind) && r.sent_at).length;
    const pendingFu = myDrafts.filter((d) => d.kind !== "reply").pop() ?? null;
    const lastOutAt = rows.filter((r) => r.sent_at).map((r) => r.sent_at as string).sort().pop() ?? null;
    const bounced = rows.some((r) => r.status === "bounced");
    const due = !replied && !bounced && !pendingFu && fuSent < 2 && !!lastOutAt && Date.now() - +new Date(lastOutAt) >= 7 * 864e5;
    for (const d of myDrafts) items.push({ type: "draft", at: d.sent_at ?? d.created_at ?? new Date().toISOString(), email: d });
    if (!items.length) continue;
    items.sort((x, y) => +new Date(x.at) - +new Date(y.at));
    const latestReply = mine.length ? mine[mine.length - 1] : null;
    const draft = myDrafts.length ? myDrafts[myDrafts.length - 1] : null;
    const anchor = flagged ?? first;
    out.push({
      id: anchor.id, lead_id: leadId, name: first.name, org: first.org, track: first.track, email: first.email, subject: first.subject,
      status: replied ? "replied" : rows[rows.length - 1].status, handled: rows.every((r) => r.handled || r.status !== "replied"),
      reply_class: latestReply?.reply_class ?? anchor.reply_class, reply_summary: latestReply?.summary ?? anchor.reply_summary,
      last_at: items[items.length - 1].at, items, latestReply, draft, replied,
      fu: { sent: fuSent, pending: pendingFu, lastOutAt, due },
    });
  }
  out.sort((a, b) => +new Date(b.last_at) - +new Date(a.last_at));
  return out;
}

/** Plain-text transcript of one thread, for the chat assistant. */
export function threadText(t: Thread): string {
  const when = (s: string) => new Date(s).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  const lines = [`CONVERSATION #${t.lead_id}: ${t.name}${t.org ? `, ${t.org}` : ""} (${t.track}) <${t.email ?? "no email"}> | status: ${t.replied ? `replied (${t.reply_class ?? "unclassified"})` : "no reply yet"}${t.handled ? ", marked done" : ""}`];
  for (const it of t.items) {
    if (it.type === "out") lines.push(`--- ${when(it.at)} | Naresh sent (${it.kind}) | Subject: ${it.subject}\n${it.body}`);
    else if (it.type === "in") lines.push(`--- ${when(it.at)} | ${t.name} wrote${it.reply_class ? ` [${it.reply_class}]` : ""}\n${it.summaryOnly ? `(full text not captured yet) ${it.summary ?? ""}` : it.body}`);
    else lines.push(`--- ${when(it.at)} | Naresh's reply ${it.email.status === "sent" ? "(sent)" : `(draft, ${it.email.status})`}\n${it.email.body}`);
  }
  return lines.join("\n");
}

/** True when this conversation actually needs Naresh: a reply draft to review, or a real reply nobody has answered yet. Declines and auto-replies do not count. */
export function needsAction(t: Thread): boolean {
  if (!t.replied || t.handled) return false;
  if (t.draft && ["review", "held", "queued"].includes(t.draft.status)) return t.draft.status !== "queued";
  const lastMine = [...t.items].reverse().find((i) => i.type === "out" || (i.type === "draft" && i.email.status === "sent"));
  const lastIn = t.latestReply;
  if (!lastIn) return false;
  if (lastMine && +new Date(lastMine.at) > +new Date(lastIn.received_at)) return false; // already answered
  return needsDraft(lastIn.reply_class);
}

export type Outcome = "meeting" | "opening" | "referral" | "interested" | "question" | "declined" | "auto" | "waiting";
const MEET = /\b(zoom|teams call|phone call|call|meet(ing)?|chat|talk|catch up|schedule|availab\w+|calendly|office hours|visit)\b/i;
const OPEN = /\b(position|opening|openings|intern(ship)?|volunteer|research assistant|assistant|spot|slot|room for|open to|happy to (have|host|take|work)|welcome|apply|application)\b/i;
/** Best-guess outcome from the latest reply: class first, then wording. Heuristic, so treat counts as a guide. */
export function outcomeOf(t: Thread): Outcome {
  if (!t.replied) return "waiting";
  const text = [...t.items].reverse().find((i) => i.type === "in");
  const body = text && text.type === "in" ? `${text.body} ${text.summary ?? ""}` : t.reply_summary ?? "";
  const cls = (t.reply_class ?? "").toLowerCase();
  if (/declin|reject|^no\b/.test(cls)) return "declined";
  if (/auto/.test(cls)) return "auto";
  if (/referral/.test(cls)) return "referral";
  if (MEET.test(body)) return "meeting";
  if (/interest/.test(cls) && OPEN.test(body)) return "opening";
  if (/interest/.test(cls)) return "interested";
  if (/question/.test(cls)) return "question";
  return OPEN.test(body) ? "opening" : "interested";
}
export const POSITIVE: Outcome[] = ["meeting", "opening", "referral", "interested"];
export const OUTCOME_LABEL: Record<Outcome, string> = { meeting: "Meeting or call", opening: "Opening or possibility", referral: "Referral", interested: "Interested", question: "Question for you", declined: "Declined", auto: "Auto-reply", waiting: "No reply yet" };
