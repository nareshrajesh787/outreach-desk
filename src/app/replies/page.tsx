import Link from "next/link";
import { getEmails } from "@/lib/db";
import { getThreads, needsAction, outcomeOf, POSITIVE, OUTCOME_LABEL, type Outcome, type Thread } from "@/lib/threads";
import { needsDraft } from "@/lib/replies";
import { approveEmail, holdEmail, skipEmail, saveEmail, markHandled, draftReplyNow, draftFollowUpNow } from "@/lib/actions";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const tone = (s: string) => (s === "review" || s === "held" ? "warn" : s === "bounced" ? "bad" : s === "queued" || s === "sent" ? "ok" : "");
const label = (s: string) => (s === "queued" ? "approved" : s);
const when = (t: string) => new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const clsTone = (c: string | null) => (/declin|reject|^no\b/i.test(c ?? "") ? "bad" : /interest|referral|question/i.test(c ?? "") ? "ok" : "");

export default async function Replies({ searchParams }: { searchParams: Promise<{ id?: string; lead?: string; saved?: string; f?: string; q?: string }> }) {
  const sp = await searchParams;
  const all = await getThreads({ all: true });
  const FOLDERS: [string, string, (t: Thread) => boolean][] = [
    ["needs", "Needs you", needsAction], ["positive", "Positive", (t) => POSITIVE.includes(outcomeOf(t))], ["replied", "Replied", (t) => t.replied], ["due", "Follow up due", (t) => t.fu.due], ["followed", "Followed up", (t) => t.fu.sent > 0], ["waiting", "Waiting on them", (t) => !t.replied], ["all", "All mail", () => true],
  ];
  const pinned = sp.lead ? all.find((t) => t.lead_id === Number(sp.lead)) : undefined;
  const folder = sp.f ?? (pinned ? (pinned.replied ? "replied" : "waiting") : all.some(needsAction) ? "needs" : "replied");
  const q = (sp.q ?? "").trim().toLowerCase();
  const inFolder = all.filter(FOLDERS.find((f) => f[0] === folder)?.[2] ?? (() => true));
  const threads = q ? inFolder.filter((t) => `${t.name} ${t.org ?? ""} ${t.email ?? ""} ${t.subject} ${t.items.map((i) => (i.type === "in" ? i.body : i.type === "out" ? i.body : "")).join(" ")}`.toLowerCase().includes(q)) : inFolder;
  const bounces = (await getEmails()).filter((e) => e.status === "bounced" && e.kind !== "reply");
  const sel = (pinned && threads.find((t) => t.id === pinned.id)) ?? threads.find((t) => t.id === Number(sp.id)) ?? threads[0];
  const waiting = (t: (typeof threads)[number]) => !t.handled && (t.draft ? ["review", "held"].includes(t.draft.status) : !!t.latestReply && needsDraft(t.latestReply.reply_class));
  return (<>
    <h1>Inbox</h1>
    <p className="sub">Every conversation as one thread: what you sent, follow-ups, what they wrote, and your drafted answers. Drafts send the next weekday morning once you approve them.</p>
    <div className="bar" style={{ marginBottom: 12 }}>
      {FOLDERS.map(([k, name, f]) => <Link key={k} href={`/replies?f=${k}`} className={"pill " + (k === folder ? "ok" : "")} style={{ fontSize: 14, padding: "5px 14px" }}>{name} {all.filter(f).length}</Link>)}
      <form action="/replies" style={{ marginLeft: "auto", display: "flex", gap: 8 }}><input type="hidden" name="f" value={folder} /><input name="q" defaultValue={sp.q ?? ""} placeholder="Search name, school, text" aria-label="Search" style={{ width: 240 }} /></form>
    </div>
    <div className="bar" style={{ marginBottom: 12 }} aria-label="Outcomes">
      {(["meeting", "opening", "referral", "interested", "question", "declined", "auto"] as Outcome[]).map((o) => <span key={o} className={"pill " + (o === "declined" ? "bad" : o === "question" || o === "auto" ? "" : "ok")}>{OUTCOME_LABEL[o]} {all.filter((t) => outcomeOf(t) === o).length}</span>)}
      <span className="mute" style={{ fontSize: 13 }}>{all.filter((t) => t.replied).length} replies out of {all.length} conversations</span>
    </div>
    {threads.length === 0 ? <div className="card"><p className="mute" style={{ margin: 0 }}>{q ? "Nothing matches that search." : folder === "needs" ? "Nothing needs you. Declines and automatic replies are in Replied." : "No conversations here yet."}</p></div> :
    <div className="split">
      <nav className="list" aria-label="Conversations">
        {threads.map((t) => (
          <Link key={t.id} href={`/replies?f=${folder}&id=${t.id}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ""}`} className={"item" + (sel && t.id === sel.id ? " on" : "")}>
            <b>{t.name}</b><small>{t.org}</small><small>{t.reply_summary ? t.reply_summary.slice(0, 90) : t.subject}</small>
            <span className="meta">
              <span className={"pill " + clsTone(t.reply_class)}>{t.replied ? OUTCOME_LABEL[outcomeOf(t)] : t.fu.sent ? `followed up x${t.fu.sent}` : "sent"}</span>
              {t.handled ? <span className="pill">done</span> : t.draft ? <span className={"pill " + tone(t.draft.status)}>reply {label(t.draft.status)}</span> : waiting(t) ? <span className="pill warn">needs reply</span> : null}
            </span>
          </Link>))}
      </nav>
      {sel && <div className="editor">
        <div className="to"><div><h3>{sel.name}</h3><span className="mute">{sel.org}{sel.email ? ` · ${sel.email}` : ""}</span></div><span className="row" style={{ gap: 8 }}><Link className="pill" href={`/chat?lead=${sel.lead_id}`}>Ask about this</Link><span className={"pill " + clsTone(sel.reply_class)}>{sel.replied ? (sel.reply_class ?? "reply") : "waiting"}</span></span></div>
        <div style={{ display: "grid", gap: 10 }}>
          {sel.items.map((it, i) => it.type === "draft" ? null : (
            <div key={i} className="card" style={{ margin: 0, borderLeft: it.type === "in" ? "3px solid var(--accent, #3b7)" : undefined }}>
              <div className="row" style={{ justifyContent: "space-between" }}><b>{it.type === "out" ? "You" : sel.name}</b><small className="mute">{when(it.at)}</small></div>
              {it.type === "out" && <><div className="mute">{it.kind === "initial" ? "First email" : "Follow-up"} · {it.subject}</div><pre style={{ whiteSpace: "pre-wrap", margin: "8px 0 0", font: "inherit" }}>{it.body}</pre></>}
              {it.type === "in" && (it.summaryOnly
                ? <p className="mute" style={{ margin: "8px 0 0" }}>Summary only: {it.summary || "no summary saved"}. The full message appears after the next inbox check.</p>
                : <><pre style={{ whiteSpace: "pre-wrap", margin: "8px 0 0", font: "inherit" }}>{it.body}</pre>{it.summary && <p className="mute" style={{ margin: "8px 0 0" }}>{it.summary}</p>}</>)}
            </div>))}
          {sel.items.filter((it) => it.type === "draft" && it.email.status === "sent").map((it, i) => it.type === "draft" && (
            <div key={"s" + i} className="card" style={{ margin: 0 }}>
              <div className="row" style={{ justifyContent: "space-between" }}><b>You (reply sent)</b><small className="mute">{when(it.at)}</small></div>
              <pre style={{ whiteSpace: "pre-wrap", margin: "8px 0 0", font: "inherit" }}>{it.email.body}</pre>
            </div>))}
        </div>
        {sel.draft && sel.draft.status !== "sent" ? (
          <form key={sel.draft.id} action={saveEmail} style={{ display: "grid", gap: 10, marginTop: 14 }}>
            <input type="hidden" name="id" value={sel.draft.id} /><input type="hidden" name="tab" value="replies" /><input type="hidden" name="thread" value={sel.id} />
            <div className="to"><h3 style={{ margin: 0 }}>Your reply</h3><span className={"pill " + tone(sel.draft.status)}>{label(sel.draft.status)}</span></div>
            {sel.draft.critic_notes && <div className={"note" + (/Checker|Blocked|confirm:/.test(sel.draft.critic_notes) ? " flag" : "")}>{sel.draft.critic_notes}</div>}
            <input className="subject" name="subject" defaultValue={sel.draft.subject} aria-label="Subject" />
            <textarea name="body" defaultValue={sel.draft.body} aria-label="Reply body" />
            <div className="bar">
              <button type="submit" className="primary" formAction={approveEmail}>Approve for morning</button>
              <button type="submit" formAction={holdEmail}>Hold</button>
              <button type="submit" className="danger" formAction={skipEmail}>Skip</button>
              <button type="submit" formAction={saveEmail}>Save edits</button>
              {sp.saved && <span className="saved">Saved</span>}
              <span className="count">sends to {sel.draft.to_addr ?? sel.email}</span>
            </div>
          </form>
        ) : (
          <div className="bar" style={{ marginTop: 14 }}>
            {sel.latestReply && (!sel.draft || sel.draft.status === "sent") && !sel.handled && (
              <form action={draftReplyNow}><input type="hidden" name="reply_id" value={sel.latestReply.id} /><input type="hidden" name="thread" value={sel.id} />
                <button className="primary">{needsDraft(sel.latestReply.reply_class) ? "Draft a reply" : "Draft a reply anyway"}</button></form>)}
            {!sel.replied && sel.fu.sent < 2 && !sel.fu.pending && <form action={draftFollowUpNow}><input type="hidden" name="lead_id" value={sel.lead_id} /><input type="hidden" name="thread" value={sel.id} /><button className="primary">{sel.fu.sent ? "Draft final follow-up" : "Draft follow-up"}</button></form>}
            {!sel.replied && <span className="count" style={{ marginLeft: 0 }}>{sel.fu.sent ? `Followed up ${sel.fu.sent} time${sel.fu.sent > 1 ? "s" : ""}. ` : "Not followed up yet. "}{sel.fu.lastOutAt ? `Last sent ${when(sel.fu.lastOutAt)}.` : ""}</span>}
            {sel.replied && !sel.handled && <form action={markHandled}><input type="hidden" name="id" value={sel.id} /><button>Mark done, no reply needed</button></form>}
            {sel.latestReply && !needsDraft(sel.latestReply.reply_class) && <span className="count" style={{ marginLeft: 0 }}>This looks like a decline or automatic reply, so nothing was drafted.</span>}
          </div>
        )}
      </div>}
    </div>}
    {bounces.length > 0 && <>
      <h2>Bounces</h2>
      <div className="card"><p className="mute" style={{ margin: 0 }}>{bounces.map((b) => `${b.lead_name} (${b.lead_org ?? ""})`).join(" · ")}</p></div>
    </>}
  </>);
}
