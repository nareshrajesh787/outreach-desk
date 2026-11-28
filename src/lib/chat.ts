import { getThreads, threadText, type Thread } from "@/lib/threads";
import { gemini } from "@/lib/gemini";
import { FACT_SHEET } from "@/lib/facts";

const STOP = new Set(["the", "and", "for", "with", "what", "did", "does", "about", "from", "that", "this", "they", "them", "have", "has", "was", "were", "who", "when", "where", "how", "can", "you", "tell", "show", "any", "all", "his", "her", "email", "emails", "reply", "replied", "wrote", "said", "say", "last", "latest", "thread", "conversation", "professor", "prof", "dr", "me", "my", "give", "summarize", "summary", "draft", "write", "ask", "asked", "is", "are", "to", "of", "in", "on", "it", "a", "an", "i", "or", "me"]);
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9@.\s-]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));

/** Score each thread by how well its name, org, email and subject match the words in the question. */
export function pickThreads(question: string, threads: Thread[], pinned?: number): Thread[] {
  const q = words(question);
  const scored = threads.map((t) => {
    const name = words(t.name), org = words(t.org ?? ""), mail = (t.email ?? "").toLowerCase(), subj = words(t.subject);
    let score = 0;
    for (const w of q) {
      if (name.includes(w)) score += 5;
      if (org.includes(w)) score += 3;
      if (mail && mail.includes(w)) score += 3;
      if (subj.includes(w)) score += 1;
    }
    if (pinned && t.lead_id === pinned) score += 100;
    return { t, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  return scored.slice(0, 4).map((x) => x.t);
}

const index = (threads: Thread[]) => threads.slice(0, 250).map((t) => {
  const d = new Date(t.last_at).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
  return `#${t.lead_id} | ${t.name} | ${t.org ?? ""} | ${t.track} | ${t.replied ? `replied: ${t.reply_class ?? "?"}` : "awaiting reply"} | last ${d}${t.reply_summary ? ` | ${t.reply_summary.slice(0, 100)}` : ""}`;
}).join("\n");

export type ChatMsg = { role: "user" | "assistant"; text: string };

export async function answer(history: ChatMsg[], pinned?: number): Promise<{ answer: string; used: { id: number; name: string }[] }> {
  const threads = await getThreads({ all: true });
  const last = history[history.length - 1]?.text ?? "";
  // Look at the last few user turns so "what about their second email?" keeps the same conversation.
  const recentUser = history.filter((m) => m.role === "user").slice(-3).map((m) => m.text).join(" ");
  let picked = pickThreads(last, threads, pinned);
  if (!picked.length) picked = pickThreads(recentUser, threads, pinned);
  const prompt = `You are the assistant inside Naresh Rajesh's Outreach Desk, the tool he uses to send one-to-one cold emails for a summer 2027 research position or internship. Answer his questions about his conversations using ONLY the data below. Rules:
- Never invent anything a person wrote or any fact about them. If the data does not say it, say so.
- Quote or point to dates and who said what. Times are US Eastern.
- When he asks for a draft reply or a follow-up, write the email text only, in his natural voice: short (35 to 90 words), plain and friendly, visibly interested, at most one exclamation mark, no stock gratitude phrases, and sign "Thank you,\\nNaresh Rajesh". Use [confirm: ...] where a fact is missing. Never offer a meeting link.
- Be brief. Use a short list only when comparing several conversations.
- You cannot send anything or change anything. To send a reply he approves it on the Inbox page.

WHO NAREDH IS (only claim things from this sheet when drafting):
${FACT_SHEET}

INDEX OF ALL CONVERSATIONS (#lead | name | org | lane | state | last activity):
${index(threads) || "(none yet)"}

${picked.length ? `FULL THREADS MOST RELEVANT TO THE QUESTION:\n\n${picked.map(threadText).join("\n\n=====\n\n")}` : "No single conversation matched the question; answer from the index, and if he means one person, ask for the name."}

CHAT SO FAR:
${history.slice(-8).map((m) => `${m.role === "user" ? "Naresh" : "Assistant"}: ${m.text}`).join("\n")}
Assistant:`.replace("NAREDH", "NARESH");
  const { text } = await gemini(prompt);
  return { answer: text.trim(), used: picked.map((t) => ({ id: t.lead_id, name: t.name })) };
}
