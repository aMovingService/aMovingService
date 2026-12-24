import { useEffect, useState } from "react";
import { httpsCallable } from "@firebase/functions";
import { functions } from "./firebase";
import { formatEstimate, type EstimateDraft, type EstimateQuote } from "./estimate-document";

const checklist = {
  called: "Confirmed name, contact details, and preferred move date",
  accessReviewed: "Reviewed stairs, elevators, carry distance, and parking at both locations",
  inventoryReviewed: "Reviewed inventory, bulky items, and packing needs",
  scopeReviewed: "Confirmed the scope, exclusions, and follow-up with the customer",
};
const emptyDraft: EstimateDraft = {
  called: false, accessReviewed: false, inventoryReviewed: false, scopeReviewed: false,
  hours: null, scope: "", notes: "",
};

type Worksheet = { quote: EstimateQuote; draft: EstimateDraft | null; version: number };
type SavedEstimate = { path: string; name: string };

function estimateCall<Input, Output>(input: Input) {
  if (!functions) return Promise.reject(new Error("Worksheet service unavailable"));
  return httpsCallable<Input, Output>(functions, "staffEstimate")(input).then((response) => response.data);
}

export default function StaffEstimates({ path, open }: { path: string | null; open: (path: string | null) => void }) {
  const [drafts, setDrafts] = useState<SavedEstimate[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (path) return;
    let active = true;
    void estimateCall<{ list: boolean }, { drafts: SavedEstimate[] }>({ list: true })
      .then((value) => { if (active) setDrafts(value.drafts); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [path]);

  if (path) return <WorksheetEditor key={path} path={path} close={() => open(null)} />;
  return <section className="admin-bookings estimate-workspace">
    <h2>Quote worksheets</h2>
    <p>Open a quote in Recent activity to start a worksheet, or resume one below.</p>
    {error ? <p role="alert">Could not load saved worksheets. Reload this page to try again.</p> :
      !drafts ? <p role="status">Loading worksheets…</p> :
      !drafts.length ? <p>No saved worksheets yet.</p> :
      <ul className="record-list">{drafts.map((draft) => <li key={draft.path}>
        <strong>{draft.name}</strong>
        <button type="button" className="button button-outline button-small" onClick={() => open(draft.path)}>Resume worksheet</button>
      </li>)}</ul>}
  </section>;
}

function WorksheetEditor({ path, close }: { path: string; close: () => void }) {
  const [quote, setQuote] = useState<EstimateQuote | null>(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [version, setVersion] = useState(0);
  const [status, setStatus] = useState("Loading worksheet…");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    let active = true;
    void estimateCall<{ path: string }, Worksheet>({ path }).then((value) => {
      if (!active) return;
      setQuote(value.quote);
      setDraft(value.draft ?? emptyDraft);
      setVersion(value.version);
      setStatus("");
    }).catch(() => { if (active) setStatus("Could not open the quote worksheet. Return to the list and try again."); });
    return () => { active = false; };
  }, [path]);

  function update<Key extends keyof EstimateDraft>(key: Key, value: EstimateDraft[Key]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setDirty(true);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const saved = await estimateCall<{ path: string; fields: EstimateDraft; version: number }, { version: number }>({ path, fields: draft, version });
      setVersion(saved.version);
      setDirty(false);
      setStatus("Worksheet saved.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not save the worksheet.");
    } finally {
      setBusy(false);
    }
  }

  async function exportQuote(email: boolean) {
    if (!quote || dirty || !version) return;
    setBusy(true);
    try {
      const { downloadEstimate } = await import("./estimate-pdf");
      await downloadEstimate({ quote, draft, reference: path.split("/").at(-1)!, email });
      setStatus(email ? "Email draft downloaded. Open it in your mail app, review the PDF, and send it when ready." : "Estimate PDF downloaded.");
    } catch {
      setStatus("Could not export the estimate. Check the contact email and estimate fields.");
    } finally { setBusy(false); }
  }

  const pricing = formatEstimate(draft.hours);
  const canExport = Boolean(version && !dirty && pricing && draft.scope.trim() &&
    Object.keys(checklist).every((key) => draft[key as keyof typeof checklist]));
  return <section className="admin-bookings estimate-workspace">
    <button type="button" className="text-button" onClick={() => {
      if (!dirty || window.confirm("Return to the list and discard unsaved edits?")) close();
    }}>Back to worksheets</button>
    <h2>Call worksheet</h2>
    {quote && <form onSubmit={save} className="estimate-form">
      <div>
        <h3>{quote.fullName || "Quote request"}</h3>
        <p>{quote.origin} → {quote.destination} · {quote.moveSize}</p>
        <p>{quote.phone && <a href={`tel:${quote.phone}`}>{quote.phone}</a>} {quote.email}</p>
        <p>{quote.moveDate ? `Requested move ${new Date(quote.moveDate).toLocaleDateString()}. ` : ""}{quote.preferredCallWindow ? `Preferred call window ${quote.preferredCallWindow}.` : ""}</p>
      </div>
      <details open>
        <summary>Call script</summary>
        <ol>
          <li>“Hi, this is A Moving Service following up on your moving help request. Is now a good time to review the details?”</li>
          <li>“We provide the labor and you provide the truck. What truck or container will you have, and who is driving it?”</li>
          <li>“Can we confirm your date and where you need help? What are the stairs, elevator, loading, and parking options at each stop?”</li>
          <li>“What large or fragile items are you moving? Do you need packing, materials, or any special handling?”</li>
          <li>“I’ll summarize what’s included and email an estimate. We’ll confirm the final scope and availability with you.”</li>
        </ol>
      </details>
      <fieldset disabled={busy}>
        <legend>Call checklist</legend>
        {(Object.entries(checklist) as [keyof typeof checklist, string][]).map(([key, label]) =>
          <label className="estimate-check" key={key}><input type="checkbox" checked={draft[key]} onChange={(event) => update(key, event.target.checked)} />{label}</label>
        )}
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Estimate</legend>
        <label>Estimated labor hours<input type="number" min="2" max="100" step="0.25" value={draft.hours ?? ""} onChange={(event) => update("hours", event.target.value === "" ? null : event.target.valueAsNumber)} /></label>
        <label>Included work and exclusions<textarea maxLength={1200} rows={4} value={draft.scope} onChange={(event) => update("scope", event.target.value)} /></label>
        <label>Internal call notes<textarea maxLength={2000} rows={4} value={draft.notes} onChange={(event) => update("notes", event.target.value)} /></label>
        {pricing && <p className="estimate-total"><strong>{pricing.total} estimated labor</strong><br />{pricing.hours} hours × {pricing.rate} per hour · {pricing.deposit} booking deposit</p>}
      </fieldset>
      <div className="estimate-actions">
        <button type="submit" className="button button-primary button-small" disabled={busy || !dirty}>Save worksheet</button>
        <button type="button" className="button button-outline button-small" disabled={busy || !canExport} onClick={() => void exportQuote(false)}>Download PDF</button>
        <button type="button" className="button button-outline button-small" disabled={busy || !canExport || !quote.email} onClick={() => void exportQuote(true)}>Download email draft</button>
      </div>
      {!canExport && <p>Complete the checklist, add hours and scope, and save to export the estimate.</p>}
    </form>}
    {status && <p role="status">{status}</p>}
  </section>;
}
