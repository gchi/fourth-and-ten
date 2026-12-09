"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, Check, CircleHelp, ChevronDown, Copy, Download, ExternalLink, Loader2, LockKeyhole, RefreshCw, Ticket, Wallet } from "lucide-react";
import { handoffBlocker, ticketText, type ComboConnection, type ParlayTicket, type PreparedCombo } from "@/lib/parlay-handoff";
import { money } from "@/lib/domain";
import { ComboHandoff } from "./combo-handoff";
import { VoteAttribution } from "./vote-attribution";

async function readJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { cache: "no-store", signal });
  const data = await response.json();
  if (!response.ok) {
    const message = data && typeof data === "object" && "error" in data && typeof data.error === "string" ? data.error : "The ticket could not be loaded. Please try again.";
    throw new Error(message);
  }
  return data as T;
}

export function KalshiAccountInfo({ onReview }: { onReview: () => void }) {
  const endpoint = "/api/parlay/connection";
  const [connection, setConnection] = useState<ComboConnection | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError("");
    try {
      const response = await fetch(endpoint, { cache: "no-store", signal });
      const data = await response.json() as ComboConnection & { error?: string };
      setSignedOut(response.status === 401);
      if (response.status === 401) { setConnection(null); return; }
      if (!response.ok) throw new Error(data.error || "Could not check your Kalshi connection.");
      setConnection(data);
    } catch (cause) { if (!signal?.aborted) setError((cause as Error).message); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function change(method: "PUT" | "DELETE", form?: HTMLFormElement) {
    if (!connection || saving) return;
    setSaving(true); setError(""); setMessage("");
    const inputs = form ? new FormData(form) : null;
    try {
      const response = await fetch(endpoint, { method, cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(inputs ? { revision: connection.revision, keyId: inputs.get("keyId"), privateKey: inputs.get("privateKey") } : { revision: connection.revision }) });
      const data = await response.json() as ComboConnection & { error?: string };
      if (response.status === 401) { setSignedOut(true); setConnection(null); }
      if (response.status === 409) await load();
      if (!response.ok) throw new Error(data.error || "Your Kalshi connection could not be updated.");
      form?.reset();
      setConnection(data); setEditing(false); setConfirmRemoval(false);
      setMessage(method === "PUT" ? "Your Kalshi connection is saved." : "Your personal Kalshi key was removed.");
    } catch (cause) { setError((cause as Error).message); }
    finally { setSaving(false); }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void change("PUT", event.currentTarget);
  }

  return <div className="kalshi-account-info">
    <div className="account-handoff-card"><Wallet size={24}/><div><h3>Your Kalshi connection</h3><p>Save a key once to prepare the group parlay with your Kalshi account. You’ll review the price and place any bet on Kalshi.</p></div></div>
    {loading && <p className="modal-intro" role="status">Checking your connection…</p>}
    {signedOut && <a href="/signin-with-chatgpt?return_to=%2F" target="_top" className="button primary">Sign in with ChatGPT</a>}
    {error && <p className="handoff-error" role="alert">{error}</p>}
    {message && <p className="modal-intro" role="status">{message}</p>}
    {!loading && !signedOut && !connection && <button className="button white" onClick={() => load()}>Retry connection check</button>}
    {!loading && connection && <>
      {!message && (connection.personalSaved || connection.source === "group") && <p className="modal-intro">{connection.message}</p>}
      {!connection.canSave && <p className="modal-intro">Saving personal keys is temporarily unavailable.</p>}
      {connection.canSave && (editing || !connection.personalSaved) && <form className="kalshi-key-form" autoComplete="off" onSubmit={save}>
        <p>Create a production key in <a href="https://kalshi.com/account/profile" target="_blank" rel="noreferrer">Kalshi Profile → API Keys</a>. Enable <code>write::trade</code> for combo preparation and <code>read::portfolio_balance</code> for the one-time key check.</p>
        <p>Your key is encrypted and saved to your ChatGPT account on this site.</p>
        <label>API key ID<input name="keyId" required maxLength={200} autoComplete="off" spellCheck={false} autoCapitalize="none" disabled={saving}/></label>
        <label>Private key (PEM)<textarea name="privateKey" required rows={5} maxLength={12000} autoComplete="off" spellCheck={false} autoCapitalize="none" disabled={saving}/></label>
        <div className="modal-actions"><button className="button primary" type="submit" disabled={saving}>{saving ? "Verifying key…" : connection.personalSaved ? "Save replacement key" : "Connect Kalshi"}</button>
          {editing && <button type="button" className="button white" disabled={saving} onClick={() => { setEditing(false); setError(""); }}>Cancel</button>}</div>
      </form>}
      {connection.personalSaved && !editing && <div className="modal-actions">
        {connection.canSave && <button className="button white" disabled={saving || confirmRemoval} onClick={() => { setEditing(true); setError(""); setMessage(""); }}>Change key</button>}
        <button className="button white" disabled={saving || confirmRemoval} onClick={() => setConfirmRemoval(true)}>Remove key</button>
      </div>}
      {confirmRemoval && <div className="notice" role="group" aria-label="Remove your Kalshi key">
        <p>Remove your saved key from Fourth &amp; Ten? You can revoke the key itself from your Kalshi profile.</p>
        <button disabled={saving} onClick={() => change("DELETE")}>{saving ? "Removing…" : "Confirm removal"}</button>
        <button disabled={saving} onClick={() => setConfirmRemoval(false)}>Cancel</button>
      </div>}
    </>}
    {connection && <button className="text-button" disabled={saving} onClick={onReview}><Ticket size={17}/>Review group ticket</button>}
  </div>;
}

export function KalshiHandoff({ isOwner, busy, onLock, onSettings, onReopen, onConnection }: {
  isOwner: boolean; busy: boolean; onLock: () => void; onSettings: () => void; onReopen: (round: string) => void; onConnection: () => void;
}) {
  const [ticket, setTicket] = useState<ParlayTicket | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [combo, setCombo] = useState<PreparedCombo | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [linkError, setLinkError] = useState("");
  const version = useRef("");
  const sequence = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    controller.current?.abort();
    const abort = new AbortController(); controller.current = abort;
    const attempt = ++sequence.current;
    try {
      const current = await readJson<ParlayTicket>("/api/parlay", abort.signal);
      if (attempt !== sequence.current) return;
      if (version.current !== current.version) {
        if (version.current) setMessage("The group ticket changed. The selections below are now up to date.");
        version.current = current.version; setLinks({}); setLinkError(""); setCombo(null);
      }
      setTicket(current); setError("");
    } catch (cause) {
      if (!abort.signal.aborted && attempt === sequence.current) setError((cause as Error).message);
    } finally { if (attempt === sequence.current && !abort.signal.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    load(); const timer = window.setInterval(load, 15000);
    window.addEventListener("focus", load);
    return () => { controller.current?.abort(); ++sequence.current; window.clearInterval(timer); window.removeEventListener("focus", load); };
  }, [load]);

  async function prepareLink(key: string) {
    if (!ticket || pending) return;
    setPending(key); setLinkError("");
    const requestedVersion = ticket.version;
    try {
      const result = await readJson<{ url: string; version: string }>(`/api/parlay/link?version=${encodeURIComponent(requestedVersion)}&key=${encodeURIComponent(key)}`);
      if (version.current !== requestedVersion || result.version !== requestedVersion) return;
      setLinks(previous => ({ ...previous, [key]: result.url }));
    } catch (cause) { setLinkError((cause as Error).message); }
    finally { setPending(null); }
  }
  async function copyTicket() {
    if (!ticket) return;
    try { await navigator.clipboard.writeText(ticketText(ticket, combo)); setMessage("Selections copied. No order has been placed."); }
    catch { setMessage("Clipboard unavailable. Use Download or select the text under “View ticket text” below."); }
  }
  function download() {
    if (!ticket) return;
    const url = URL.createObjectURL(new Blob([ticketText(ticket, combo)], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = `fourth-and-ten-${ticket.version.slice(0, 12)}.txt`;
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("Selection list downloaded. It is not a bet receipt.");
  }
  if (loading) return <div className="handoff-loading" role="status"><Loader2 size={22} className="spinning"/>Loading the group’s current ticket…</div>;
  if (!ticket) return <div className="notice amber" role="alert"><CircleHelp size={18}/><span>{error || "The group ticket is unavailable."}</span><button onClick={load}>Retry</button></div>;
  const blocker = handoffBlocker(ticket), ready = !blocker && !error;
  return <div className="kalshi-handoff">
    <p className="modal-intro">One group ticket. Final review and purchase on Kalshi.</p>
    {error && <div className="notice amber" role="alert"><CircleHelp size={18}/><span>{error} Refresh before taking this ticket to Kalshi.</span><button onClick={load}>Retry</button></div>}
    <div className="handoff-ticket-summary"><div><span>{ticket.locked ? "FINAL GROUP SELECTIONS" : "DRAFT · VOTING OPEN"}</span><strong>{money(ticket.budget)}</strong><p>One combined stake · {ticket.legs.length} of {ticket.targetLegs} target legs</p></div><Ticket size={30}/></div>
    <div className="handoff-reference"><span>{ticket.legs.length} selected picks</span><button onClick={load} className="text-button"><RefreshCw size={13}/>Refresh</button></div>
    {!!ticket.conflicts?.length && <section className="ticket-conflicts" aria-label="Picks to review">
      <strong>Choose one from each overlapping pair</strong>
      {ticket.conflicts.map(conflict => <div key={conflict.keys.join("|")}><ul>{conflict.labels.map((label, index) => <li key={conflict.keys[index]}>{label}</li>)}</ul><p>{conflict.explanation}</p></div>)}
      <small>All votes and selected picks are kept until the group changes them.</small>
    </section>}
    {blocker && !ticket.conflicts?.length && <div className="notice"><LockKeyhole size={17}/><span>{blocker}</span></div>}
    {ticket.legs.length < ticket.targetLegs && ticket.legs.length >= 2 && <p className="modal-small">{ticket.legs.length} picks qualified for the {ticket.targetLegs}-leg target.</p>}
    {isOwner && !ticket.locked && <button className="button primary full" disabled={busy || ticket.legs.length < 2 || !!error || !!ticket.conflicts?.length} onClick={onLock}><LockKeyhole size={16}/>{busy ? "Locking…" : "Lock voting & finalize picks"}</button>}
    {ticket.locked && !ticket.conflicts?.length && <ComboHandoff key={ticket.version} ticket={ticket} ready={ready} onConnection={onConnection} onPrepared={setCombo}/>}
    {ticket.locked && isOwner && <div className="ticket-reopen"><button className="button white full" disabled={busy || !!error} onClick={() => onReopen(ticket.round)}><RefreshCw size={16}/>{busy ? "Reopening…" : "Reopen voting to edit picks"}</button><small>Keeps everyone’s votes. Review My votes, then lock the ticket again.</small></div>}
    <div className="handoff-leg-list">{ticket.legs.map((leg, index) => <section className="handoff-leg" key={leg.key}><span className="pick-index">{index + 1}</span><div><div className="handoff-leg-title"><strong>{leg.title}</strong><b>{leg.side.toUpperCase()}</b></div><p>{leg.condition}</p><VoteAttribution voters={leg.voters}/><details className="leg-market-details"><summary>Market details <ChevronDown size={12}/></summary><code>{leg.ticker}</code>{links[leg.key] && ready ? <a className="text-button" href={links[leg.key]} target="_blank" rel="noreferrer">Open {leg.side.toUpperCase()} on Kalshi <ExternalLink size={14}/></a> : <button className="text-button" disabled={!ready || !!pending} onClick={() => prepareLink(leg.key)}>{pending === leg.key ? <Loader2 size={14} className="spinning"/> : <ExternalLink size={14}/>}Get individual market link</button>}</details></div></section>)}</div>
    {linkError && <p className="handoff-error" role="alert">{linkError}</p>}
    <details className="handoff-export-details"><summary>Copy or download ticket <ChevronDown size={14}/></summary>
    <div className="modal-actions handoff-export"><button className="button white" disabled={!!error || !ticket.legs.length} onClick={copyTicket}><Copy size={16}/>{ticket.locked ? "Copy final picks" : "Copy draft picks"}</button><button className="button white" disabled={!!error || !ticket.legs.length} onClick={download}><Download size={16}/>Download ticket</button></div>
    <details className="ticket-copy-text"><summary>View ticket text</summary><textarea aria-label="Copyable parlay selection list" readOnly rows={8} value={ticketText(ticket, combo)}/></details>

    <p className="handoff-caption">Ticket {ticket.version.slice(0, 12)} · selection reference, not an order receipt.</p></details>

    <button className="text-button centered" onClick={onSettings}>Edit ticket settings</button>
    {message && <div className="handoff-message" role="status"><Check size={16}/>{message}</div>}
  </div>;
}
