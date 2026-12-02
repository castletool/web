import { useState, useSyncExternalStore } from "react";
import { CI, IconButton, Minor, PillButton, Spinner, TextAction, confirmDialog, infoDialog, showDialog } from "@/components/widgets";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import * as api from "@/lib/api";
import { DANGER, MAJOR, MINOR1 } from "@/lib/theme";
import { applyDeckVisibility, closeDialog, deckHasUnsaved, ensureOnline, forgetDeck, get, log, toast } from "@/lib/store";

// Bulk deck actions on the Decks screen (ported from Castletool Android).
// Long-press a deck to start selecting, tap decks to add or remove them; the top bar turns into a selection bar:
//   left ✕ deselects everything, right ⋯ → Set Visibility… / Delete Selected.

const subs = new Set<() => void>();
let selection = new Map<string, string>(); // deckId -> name
const emit = () => { selection = new Map(selection); subs.forEach((f) => f()); };

export const useDeckSelection = () => useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => selection);
export const toggleDeckSelected = (deckId: string, name: string) => { if (selection.has(deckId)) selection.delete(deckId); else selection.set(deckId, name); emit(); };
export const clearDeckSelection = () => { if (selection.size) { selection.clear(); emit(); } };

const VISIBILITIES: [string, string][] = [["public", "Public"], ["unlisted", "Unlisted"], ["private", "Private"]];
const PAUSE = 120; // ms between requests (be nice to Castle)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Progress modal + one request per deck. Returns the failures. */
async function runBulk(heading: string, ids: string[], work: (deckId: string) => Promise<void>) {
  let setStatus: (s: string) => void = () => {};
  const Status = () => {
    const [s, set] = useState(`0 / ${ids.length}`);
    setStatus = set;
    return <div className="flex items-center gap-3"><Spinner size={20} /><Minor size={14}>{s}</Minor></div>;
  };
  const dlg = showDialog(heading, () => <Status />, { closable: false });
  const fails: [string, string][] = [];
  for (let i = 0; i < ids.length; i++) {
    setStatus(`${i + 1} / ${ids.length}`);
    try { await work(ids[i]); }
    catch (e: any) { fails.push([ids[i], e?.message || String(e)]); log(`error: ${heading}: ${ids[i]}: ${e?.message || e}`); }
    await sleep(PAUSE);
  }
  closeDialog(dlg);
  return fails;
}

function report(okMsg: string, ids: string[], fails: [string, string][]) {
  const names = new Map(selection);
  clearDeckSelection();
  if (!fails.length) { toast(okMsg); return; }
  const lines = fails.slice(0, 8).map(([d, m]) => `${names.get(d) || d}: ${m}`).join("\n");
  infoDialog(`${ids.length - fails.length} done, ${fails.length} failed`, lines + (fails.length > 8 ? `\n…and ${fails.length - 8} more` : ""));
}

// ── visibility ─────────────────────────────────────────────────────────

function visibilityDialog() {
  const ids = [...selection.keys()];
  if (!ids.length) return;
  const chosen = { v: "private" };
  const Body = () => {
    const [v, setV] = useState(chosen.v);
    return (
      <div className="flex flex-col gap-3" style={{ width: 280 }}>
        <Minor size={14}>{`${ids.length} deck${ids.length !== 1 ? "s" : ""} selected.`}</Minor>
        <div className="flex gap-1.5">{VISIBILITIES.map(([k, label]) => <PillButton key={k} label={label} filled={v === k} onClick={() => { chosen.v = k; setV(k); }} className="min-w-0 flex-1 px-0" />)}</div>
      </div>
    );
  };
  showDialog("Set Visibility", () => <Body />, {
    actions: (close) => <TextAction label="Confirm" onClick={() => { close(); void setVisibility(ids, chosen.v); }} />,
  });
}

async function setVisibility(ids: string[], visibility: string) {
  if (!(await ensureOnline())) return;
  const fails = await runBulk("Setting visibility", ids, async (deckId) => {
    const s = get(), rec = s.local[deckId], remote = s.globalDecks.find((d: any) => d.deckId === deckId) || {};
    let title = (rec?.deck.title || remote.title || ""), caption = (rec?.deck.caption || remote.caption || "");
    if (title === "(untitled)") title = "";
    const got = await api.setDeckVisibility(deckId, visibility, title, caption);
    await applyDeckVisibility(deckId, got);
  });
  report(`Visibility set to ${visibility}.`, ids, fails);
}

// ── delete ─────────────────────────────────────────────────────────────

function deleteSelected() {
  const ids = [...selection.keys()];
  if (!ids.length) return;
  const s = get();
  const tail = ids.some((d) => deckHasUnsaved(s.local[d])) ? " Unsaved changes on this device are lost too." : "";
  if (ids.length === 1) {
    confirmDialog(`Delete "${selection.get(ids[0])}"?`, "This permanently deletes the deck from Castle and from this device." + tail, "Delete", () => void deleteDecks(ids));
    return;
  }
  showDialog(null, () => <p className="text-sm" style={{ color: DANGER }}>{"You are about to permanently delete multiple decks at once. This is dangerous!" + tail}</p>, {
    actions: (close) => <>
      <TextAction label="Go Back" onClick={close} />
      <TextAction label="I understand and accept these risks" color={DANGER} onClick={() => { close(); usernameStep(ids); }} />
    </>,
  });
}

function usernameStep(ids: string[]) {
  const username = (get().user?.username || "").trim();
  if (!username) { toast("Sign in first.", true); return; }
  const typed = { v: "" };
  const ok = () => typed.v.trim().toLowerCase() === username.toLowerCase();
  const Body = ({ close }: { close: () => void }) => {
    const [v, setV] = useState("");
    typed.v = v;
    const match = v.trim().toLowerCase() === username.toLowerCase();
    return (
      <div className="flex flex-col gap-3" style={{ width: 280 }}>
        <Minor size={14}>{`To delete ${ids.length} decks, type your username (${username}).`}</Minor>
        <Input autoFocus placeholder={username} value={v} onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && match) { close(); void deleteDecks(ids); } }} />
      </div>
    );
  };
  showDialog(null, (close) => <Body close={close} />, {
    actions: (close) => <>
      <TextAction label="Go Back" onClick={close} />
      <TextAction label={`Delete ${ids.length} Decks`} color={DANGER} onClick={() => { if (!ok()) return; close(); void deleteDecks(ids); }} />
    </>,
  });
}

async function deleteDecks(ids: string[]) {
  if (!(await ensureOnline())) return;
  const fails = await runBulk("Deleting", ids, async (deckId) => {
    await api.deleteDeckRemote(deckId);
    await forgetDeck(deckId);
  });
  const n = ids.length - fails.length;
  report(`Deleted ${n} deck${n !== 1 ? "s" : ""}.`, ids, fails);
}

// ── the bar ────────────────────────────────────────────────────────────

/** Replaces the Decks top bar while decks are selected. */
export function SelectionBar() {
  const sel = useDeckSelection();
  const [open, setOpen] = useState(false);
  if (!sel.size) return null;
  const item = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-accent";
  return (
    <div className="flex shrink-0 items-center px-1.5 py-1">
      <div className="flex justify-start" style={{ width: 56 }}>
        <IconButton size={44} tooltip="Deselect all" onClick={clearDeckSelection}><CI name="close" size={22} /></IconButton>
      </div>
      <div className="flex min-w-0 flex-1 items-center justify-center"><Minor size={14}>{`${sel.size} selected`}</Minor></div>
      <div className="flex justify-end" style={{ width: 56 }}>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild><IconButton size={44} tooltip="More"><CI name="more" size={22} /></IconButton></PopoverTrigger>
          <PopoverContent align="end" className="w-[220px] p-1.5">
            <button type="button" className={item} style={{ color: MAJOR }} onClick={() => { setOpen(false); visibilityDialog(); }}><CI name="people" size={20} />Set Visibility...</button>
            <button type="button" className={item} style={{ color: DANGER }} onClick={() => { setOpen(false); deleteSelected(); }}><CI name="delete" size={20} color={DANGER} />Delete Selected</button>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}
void MINOR1;
