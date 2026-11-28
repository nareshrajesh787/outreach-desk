import { sql, hasDb, migrate } from "@/lib/db";
import { getThreads, threadText, outcomeOf, OUTCOME_LABEL } from "@/lib/threads";

/**
 * Search index over conversations (Postgres full-text, one row per lead).
 * The index only decides WHICH conversations to read; the text the assistant sees is always read live,
 * so an answer is never older than the database. Rows are refreshed incrementally: any lead whose
 * emails, replies or drafts changed since it was indexed is rebuilt before a search.
 */
export async function syncIndex(onlyLeads?: number[]): Promise<number> {
  if (!hasDb()) return 0;
  await migrate();
  const q = sql();
  const stale = onlyLeads?.length ? onlyLeads : ((await q`
    WITH act AS (
      SELECT lead_id, max(greatest(coalesce(sent_at, created_at), created_at)) AS at FROM emails GROUP BY lead_id
      UNION ALL SELECT lead_id, max(created_at) FROM replies GROUP BY lead_id
    ), last AS (SELECT lead_id, max(at) AS at FROM act GROUP BY lead_id)
    SELECT l.lead_id AS id FROM last l LEFT JOIN thread_docs d ON d.lead_id = l.lead_id
    WHERE d.lead_id IS NULL OR l.at > d.indexed_at
    LIMIT 200`) as unknown as { id: number }[]).map((r) => r.id);
  if (!stale.length) return 0;
  const threads = await getThreads({ all: true, leadIds: stale });
  for (const t of threads) {
    await q`INSERT INTO thread_docs (lead_id, name, org, track, state, summary, doc, last_at, indexed_at)
      VALUES (${t.lead_id}, ${t.name}, ${t.org}, ${t.track}, ${OUTCOME_LABEL[outcomeOf(t)]}, ${t.reply_summary ?? ""}, ${threadText(t)}, ${t.last_at}, now())
      ON CONFLICT (lead_id) DO UPDATE SET name=EXCLUDED.name, org=EXCLUDED.org, track=EXCLUDED.track, state=EXCLUDED.state, summary=EXCLUDED.summary,
        doc=EXCLUDED.doc, last_at=EXCLUDED.last_at, indexed_at=now()`;
  }
  // Leads that no longer have a conversation (all drafts removed) should not linger.
  return threads.length;
}

export type IndexRow = { lead_id: number; name: string; org: string | null; track: string; state: string; summary: string | null; last_at: string };

/** Compact line per conversation, newest first (no bodies). */
export async function indexRows(limit = 300): Promise<IndexRow[]> {
  return (await sql()`SELECT lead_id, name, org, track, state, summary, last_at FROM thread_docs ORDER BY last_at DESC LIMIT ${limit}`) as unknown as IndexRow[];
}

/** Full-text matches ranked by relevance, plus name/org hits. */
export async function searchIndex(question: string, limit = 4): Promise<number[]> {
  const terms = [...new Set(question.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2))].slice(0, 12);
  if (!terms.length) return [];
  const tsq = terms.join(" | ");
  const like = terms.map((t) => `%${t}%`);
  const rows = (await sql()`
    SELECT lead_id,
      ts_rank(tsv, to_tsquery('english', ${tsq})) + (CASE WHEN lower(name) LIKE ANY(${like}) THEN 2 ELSE 0 END) + (CASE WHEN lower(coalesce(org,'')) LIKE ANY(${like}) THEN 1 ELSE 0 END) AS score
    FROM thread_docs
    WHERE tsv @@ to_tsquery('english', ${tsq}) OR lower(name) LIKE ANY(${like}) OR lower(coalesce(org,'')) LIKE ANY(${like})
    ORDER BY score DESC, last_at DESC LIMIT ${limit}`) as unknown as { lead_id: number }[];
  return rows.map((r) => r.lead_id);
}

export async function recentLeads(days: number, onlyReplied = true, limit = 6): Promise<number[]> {
  const r = (await sql()`SELECT lead_id FROM thread_docs WHERE last_at > now() - (${days} || ' days')::interval AND (${!onlyReplied} OR state <> 'No reply yet') ORDER BY last_at DESC LIMIT ${limit}`) as unknown as { lead_id: number }[];
  return r.map((x) => x.lead_id);
}
