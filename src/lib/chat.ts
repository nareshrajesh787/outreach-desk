import { getThreads, threadText } from "@/lib/threads";
import { gemini } from "@/lib/gemini";
import { FACT_SHEET } from "@/lib/facts";
import { syncIndex, searchIndex, indexRows, recentLeads } from "@/lib/chatindex";

export type ChatMsg = { role: "user" | "assistant"; text: string };

// "this week", "yesterday", "recently": pull the newest conversations instead of matching words.
function windowDays(q: string): number | null {
  const s = q.toLowerCase();
  if (/\btoday\b/.test(s)) return 1;
  if (/\byesterday\b/.test(s)) return 2;
  if (/\b(this|past|last) week\b|\brecent(ly)?\b|\blately\b|\bnew replies\b/.test(s)) return 8;
  if (/\b(this|past|last) month\b/.test(s)) return 31;
  return null;
}

export async function answer(history: ChatMsg[], pinned?: number): Promise<{ answer: string; used: { id: number; name: string }[] }> {
  await syncIndex(); // only rebuilds conversations that changed since last time
  const last = history[history.length - 1]?.text ?? "";
  const recentUser = history.filter((m) => m.role === "user").slice(-3).map((m) => m.text).join(" ");
  const ids: number[] = [];
  const add = (xs: number[]) => xs.forEach((x) => { if (!ids.includes(x)) ids.push(x); });
  if (pinned) add([pinned]);
  add(await searchIndex(last, 4));
  const days = windowDays(last);
  if (days) add(await recentLeads(days, !/\bsent|follow/i.test(last), 5));
  if (!ids.length) add(await searchIndex(recentUser, 3)); // follow-up question like "and their second email?"
  const picked = ids.slice(0, 6);
  // Read the chosen conversations live, so the answer reflects the latest database state.
  const threads = picked.length ? await getThreads({ all: true, leadIds: picked }) : [];
  threads.sort((a, b) => picked.indexOf(a.lead_id) - picked.indexOf(b.lead_id));
  const idx = await indexRows(300);
  const now = new Date().toLocaleString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  const index = idx.map((r) => `#${r.lead_id} | ${r.name} | ${r.org ?? ""} | ${r.track} | ${r.state} | last ${new Date(r.last_at).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" })}${r.summary ? ` | ${r.summary.slice(0, 90)}` : ""}`).join("\n");
  const prompt = `You are the assistant inside Naresh Rajesh's Outreach Desk, the tool he uses to send one-to-one cold emails for a summer 2027 research position or internship. It is ${now} (US Eastern). Answer using ONLY the data below.

FACTS ABOUT ACCURACY
- Never invent what a person wrote or any fact about them. If the data does not say it, say so plainly.
- Say who wrote what and when. The "state" in the index is a best guess from keywords; confirm it from the thread when you can.
- You cannot send or change anything. Naresh sends a reply by approving it on the Inbox page.

HOW TO FORMAT (the chat renders markdown, so use it)
- Start with the answer in one sentence. No greeting, no recap.
- Name each person as a link: [Name](/replies?lead=ID) using the # id from the index. Put the school or company after the name.
- For several conversations use a short bullet list: **Name** (org): one line on what happened and what is next. Never a wall of text.
- When he asks for a draft reply, follow-up or any email, put ONLY the email text inside a fenced block that starts with \`\`\`email and ends with \`\`\` (the app shows a Copy button). Write it as him: 35 to 90 words, plain and friendly, visibly interested, at most one exclamation mark, no stock gratitude phrases ("I appreciate", "I would be grateful", "I look forward to"), never offer a meeting link, sign "Thank you," then "Naresh Rajesh". Use [confirm: ...] where a fact is missing. After the block add at most one line of notes.
- Dates like "Nov 24, 3:10 PM". Keep it under 150 words unless he asks for more.

WHO NARESH IS (draft only from this):
${FACT_SHEET}

INDEX OF ALL ${idx.length} CONVERSATIONS (#id | name | org | lane | state | last activity | summary):
${index || "(none yet)"}

${threads.length ? `FULL THREADS MOST RELEVANT TO THE QUESTION (read just now):\n\n${threads.map(threadText).join("\n\n=====\n\n")}` : "No single conversation matched; answer from the index, and if he means one person, ask for the name."}

CHAT SO FAR:
${history.slice(-8).map((m) => `${m.role === "user" ? "Naresh" : "Assistant"}: ${m.text}`).join("\n")}
Assistant:`;
  const { text } = await gemini(prompt);
  return { answer: text.trim(), used: threads.map((t) => ({ id: t.lead_id, name: t.name })) };
}
