"use client";
import Link from "next/link";
import { useRef, useState } from "react";
type Msg = { role: "user" | "assistant"; text: string; used?: { id: number; name: string }[] };
const TRY = ["Who replied this week and what do they want?", "What did the latest reply from Han say, and what should I answer?", "Which conversations are still waiting on me?", "Summarize everything from Georgia Tech"];
export default function Chat({ lead }: { lead?: number }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  async function send(q: string) {
    if (!q.trim() || busy) return;
    const next: Msg[] = [...msgs, { role: "user", text: q.trim() }];
    setMsgs(next); setText(""); setBusy(true);
    try {
      const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: next.map(({ role, text }) => ({ role, text })), lead }) });
      const j = await r.json();
      setMsgs([...next, { role: "assistant", text: r.ok ? j.answer : `That didn't work: ${j.error ?? r.status}. Try again.`, used: j.used }]);
    } catch { setMsgs([...next, { role: "assistant", text: "Couldn't reach the server. Try again." }]); }
    setBusy(false); setTimeout(() => end.current?.scrollIntoView({ behavior: "smooth" }), 50);
  }
  return (
    <div className="editor" style={{ minHeight: 420 }}>
      <div style={{ display: "grid", gap: 12 }}>
        {!msgs.length && <div className="bar">{TRY.map((t) => <button key={t} type="button" onClick={() => send(t)}>{t}</button>)}</div>}
        {msgs.map((m, i) => (
          <div key={i} className="card" style={{ margin: 0, marginLeft: m.role === "user" ? 48 : 0, marginRight: m.role === "user" ? 0 : 48, background: m.role === "user" ? "var(--panel2)" : undefined }}>
            <b>{m.role === "user" ? "You" : "Desk"}</b>
            <pre style={{ whiteSpace: "pre-wrap", margin: "6px 0 0", font: "inherit" }}>{m.text}</pre>
            {m.used && m.used.length > 0 && <p className="mute" style={{ margin: "8px 0 0", fontSize: 13 }}>Read: {m.used.map((u, k) => <span key={u.id}>{k ? ", " : ""}<Link href={`/replies?lead=${u.id}`}>{u.name}</Link></span>)}</p>}
          </div>))}
        {busy && <p className="mute">Reading the thread…</p>}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="bar">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about a person, school or company" aria-label="Question" style={{ flex: 1 }} />
        <button className="primary" disabled={busy}>Ask</button>
      </form>
    </div>
  );
}
