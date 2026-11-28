"use client";
import React, { useState } from "react";

const URL_RE = /(\[[^\]]+\]\((?:\/[^)\s]*|https?:\/\/[^)\s]+)\)|\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s<>)]+|[\w.+-]+@[\w-]+\.[\w.-]+\w)/g;

/** Inline formatting: [text](link), **bold**, `code`, bare links and email addresses. Builds React nodes, never raw HTML. */
function inline(text: string, key = ""): React.ReactNode[] {
  return text.split(URL_RE).map((part, i) => {
    const k = key + i;
    let m: RegExpMatchArray | null;
    if ((m = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/))) return m[2].startsWith("/") ? <a key={k} href={m[2]}>{m[1]}</a> : <a key={k} href={m[2]} target="_blank" rel="noreferrer noopener">{m[1]}</a>;
    if ((m = part.match(/^\*\*([^*]+)\*\*$/))) return <strong key={k}>{m[1]}</strong>;
    if ((m = part.match(/^`([^`]+)`$/))) return <code key={k}>{m[1]}</code>;
    if (/^https?:\/\//.test(part)) return <a key={k} href={part} target="_blank" rel="noreferrer noopener">{part.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</a>;
    if (/^[\w.+-]+@[\w-]+\.[\w.-]+\w$/.test(part)) return <a key={k} href={`mailto:${part}`}>{part}</a>;
    return <React.Fragment key={k}>{part}</React.Fragment>;
  });
}

function EmailBlock({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="card" style={{ margin: "8px 0", background: "var(--bg)" }}>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
        <small className="mute">Draft</small>
        <button type="button" onClick={() => { try { navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* clipboard unavailable */ } }}>{done ? "Copied" : "Copy"}</button>
      </div>
      <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{text}</div>
    </div>
  );
}

/** Small markdown renderer for assistant answers: paragraphs, bullets, numbered lists, headings, bold, links, and ```email blocks with a Copy button. */
export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: React.ReactNode[] = [];
  let i = 0, k = 0;
  while (i < lines.length) {
    const ln = lines[i];
    if (/^```/.test(ln)) {
      const lang = ln.replace(/^```/, "").trim();
      const buf: string[] = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      const body = buf.join("\n").trim();
      out.push(lang === "email" || /^(hi|hello|dear)\b/i.test(body) ? <EmailBlock key={k++} text={body} /> : <pre key={k++} style={{ whiteSpace: "pre-wrap", margin: "8px 0" }}>{body}</pre>);
      continue;
    }
    if (/^\s*([-*•])\s+/.test(ln)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*•])\s+/, ""));
      out.push(<ul key={k++} style={{ margin: "6px 0", paddingLeft: 20, display: "grid", gap: 4 }}>{items.map((t, j) => <li key={j}>{inline(t, `${k}-${j}-`)}</li>)}</ul>);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(ln)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ""));
      out.push(<ol key={k++} style={{ margin: "6px 0", paddingLeft: 22, display: "grid", gap: 4 }}>{items.map((t, j) => <li key={j}>{inline(t, `${k}-${j}-`)}</li>)}</ol>);
      continue;
    }
    if (/^#{1,4}\s+/.test(ln)) { out.push(<p key={k++} style={{ margin: "10px 0 2px", fontWeight: 650 }}>{inline(ln.replace(/^#{1,4}\s+/, ""), `${k}-`)}</p>); i++; continue; }
    if (!ln.trim()) { i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^```|^\s*([-*•]|\d+[.)])\s+|^#{1,4}\s+/.test(lines[i])) para.push(lines[i++]);
    out.push(<p key={k++} style={{ margin: "6px 0", lineHeight: 1.6 }}>{para.map((t, j) => <React.Fragment key={j}>{j ? <br /> : null}{inline(t, `${k}-${j}-`)}</React.Fragment>)}</p>);
  }
  return <div>{out}</div>;
}

const QUOTE_START = /^(On .{8,200}wrote:|-{2,}\s*Original Message\s*-{2,}|_{5,}|From:\s.+|Sent from my .+|>.*)$/;
/** An email as people read it: tidy spacing, links, and the quoted earlier messages folded away. */
export function MessageBody({ text }: { text: string }) {
  const clean = (text || "").replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const lines = clean.split("\n");
  let cut = lines.findIndex((l, i) => i > 0 && QUOTE_START.test(l.trim()) && !/^Sent from my/i.test(l.trim()));
  if (cut < 0) cut = lines.length;
  const main = lines.slice(0, cut).join("\n").trim();
  const quoted = lines.slice(cut).join("\n").trim();
  const para = (s: string) => s.split(/\n{2,}/).map((p, i) => <p key={i} style={{ margin: "0 0 10px", lineHeight: 1.65, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{inline(p)}</p>);
  return (
    <div style={{ marginTop: 8, maxWidth: "70ch" }}>
      {main ? para(main) : <p className="mute">(no text)</p>}
      {quoted && <details><summary className="mute" style={{ cursor: "pointer", fontSize: 13 }}>Show quoted text</summary><div className="mute" style={{ marginTop: 6, fontSize: 14 }}>{para(quoted)}</div></details>}
    </div>
  );
}
