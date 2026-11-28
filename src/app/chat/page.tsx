import Chat from "./chat";
export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ lead?: string }> }) {
  const sp = await searchParams;
  return (<>
    <h1>Ask</h1>
    <p className="sub">Ask about any conversation by name, school or company. It reads the whole thread, so you can ask what they said, what is next, or for a draft reply. It can&apos;t send anything.</p>
    <Chat lead={sp.lead ? Number(sp.lead) : undefined} />
  </>);
}
