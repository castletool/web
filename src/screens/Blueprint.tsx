import { useEffect, useMemo, useRef, useState } from "react";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CI, ColorField, NumberBox, IconButton, InfoNote, MI, Minor, PillButton, TextAction, confirmDialog, showDialog, contrastBg } from "@/components/widgets";
import { LogView } from "@/components/LogView";
import { openImportDialog } from "@/components/ImportDialog";
import { BlueprintIcon } from "./Card";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Chevron, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BG, MAJOR, MINOR1, SEP } from "@/lib/theme";
import { useApp, cardOf, editQuick, editAsync, ensureOnline, toast, back, nav, setSetting, useApp as _u, get } from "@/lib/store";
import * as ops from "@/lib/ops";
import { OpError, drawFrame, drawingInfo, frameCount, layerSummary, layersOf, d2Of, deleteLayer, moveLayer, renameLayer, makeCanvas, sceneBounds, NEW } from "@/lib/drawing";
import { IMAGE_EXTS, VIDEO_EXTS, VECTOR_EXTS, FONT_EXTS, AUDIO_EXTS } from "@/lib/imaging";
import { musicStats, trackColors } from "@/lib/synth";
import { PianoRoller } from "@/components/PianoRoller";
import { stopRollers } from "@/lib/roller";
import { AUDIO_SPEEDS, audioUrls } from "@/lib/audio";
import { VOLUME_OFFSET_MIN, VOLUME_OFFSET_MAX, clampVolumeOffset } from "@/lib/midi";
import { pickFile, pickFiles, saveBlob } from "@/lib/pick";
import { exportLayer } from "@/lib/export";
import { cn } from "@/lib/utils";

const ARCHIVES = ["zip", "tar", "gz", "tgz", "bz2", "xz", "tbz2", "txz"];
const ext = (s: Set<string>) => [...s].map((e) => e.replace(".", ""));
const MEDIA_EXTS = [...new Set([...ext(IMAGE_EXTS), ...ext(VIDEO_EXTS), ...ext(VECTOR_EXTS), ...ARCHIVES])].sort();
const LAYER_ROW_H = 48;
const AUDIO_PICK = [...new Set([...ext(AUDIO_EXTS), ...ARCHIVES])].sort();

type Tab = "media" | "music" | "audio";
interface P { deckId: string; cardId: string; entryId: string }

export function BlueprintView({ deckId, cardId, entryId }: P) {
  useApp();
  const rc = cardOf(deckId, cardId), bp = rc ? ops.libraryOf(rc)[entryId] : undefined;
  const [tab, setTab] = useState<Tab>("media");
  useEffect(() => { if (rc && !bp) back(); }, [rc, bp]);       
  if (!rc || !bp) return <div />;
  const isText = !!ops.textComponent(bp), name = ops.blueprintTitle(bp, entryId);
  const tabBtn = (key: Tab, label: string, icon: string) => {
    const active = tab === key;
    return (
      <button key={key} type="button" onClick={() => setTab(key)} className="flex flex-1 flex-col items-center gap-0.5 py-2 hover:bg-accent/40" style={{ borderBottom: `${active ? 2 : 1}px solid ${active ? MAJOR : SEP}` }}>
        <CI name={icon} size={24} color={active ? MAJOR : MINOR1} />
        <span className="text-xs" style={{ color: active ? MAJOR : MINOR1, fontWeight: active ? 700 : 400 }}>{label}</span>
      </button>
    );
  };
  return (
    <div className="h-full overflow-auto">
      <div className="flex items-center gap-3.5 p-3.5">
        <BlueprintIcon bp={bp} size={72} holder={76} />
        <div className="line-clamp-2 min-w-0 flex-1 text-xl font-bold">{name}</div>
      </div>
      <div className="flex">{tabBtn("media", "Media", "pencil")}{tabBtn("music", "Music", "music")}{tabBtn("audio", "Audio", "unmuted")}</div>
      <div className="p-3.5">
        {tab === "media" ? (isText ? <TextPanel key={entryId} {...{ deckId, cardId, entryId }} /> : <MediaPanel {...{ deckId, cardId, entryId }} />)
          : tab === "music" ? <MusicPanel {...{ deckId, cardId, entryId }} /> : <AudioPanel {...{ deckId, cardId, entryId }} />}
      </div>
    </div>
  );
}

const LogBox = () => { const { devMode } = useApp(); return devMode ? <div className="mt-3.5 flex flex-col gap-1"><Minor size={11}>Activity</Minor><LogView height={110} /></div> : null; };

export async function startMediaImport(deckId: string, cardId: string, entryId: string, target: string, hooks: { before?: () => Promise<boolean>; done?: () => void } = {}) {
  const picked = await pickFiles(MEDIA_EXTS);
  if (!picked.length) return;
  const f = picked[0];
  let info: ops.MediaInfo;
  try { info = await ops.inspectMedia(picked.length === 1 ? f : picked); } catch (e: any) { toast(e?.message || String(e), true); return; }
  if (info.category === "audio") { toast("That's audio. Use the Audio tab.", true); return; }
  if (info.category === "font") { toast("Fonts are used from text layers in the art editor.", true); return; }
  if (info.unsupported) { toast(info.unsupported, true); return; }
  if (hooks.before && !(await hooks.before())) return;
  openImportDialog({ deckId, cardId, entryId, file: f, info, layer: target, onImported: hooks.done });
}

function MediaPanel({ deckId, cardId, entryId }: P) {
  const { legacyEditor } = useApp();
  const rc = cardOf(deckId, cardId)!, bp = ops.libraryOf(rc)[entryId], d2 = d2Of(bp), has = !!d2 && frameCount(d2) > 0;
  return (
    <div className="flex flex-col gap-2.5">
      {has ? <PreviewBlock d2={d2} /> : <div className="flex h-[140px] items-center justify-center"><CI name="pencil" size={30} color={MINOR1} /></div>}
      {legacyEditor ? <>
        <div className="flex"><PillButton label="New Layer" filled icon={<CI name="add" size={18} color={BG} />} onClick={() => void startMediaImport(deckId, cardId, entryId, NEW)} /></div>
        <LayerList {...{ deckId, cardId, entryId }} onPick={(id) => void startMediaImport(deckId, cardId, entryId, id)} />
      </> : (
        <div className="flex"><PillButton label="Open Editor" filled icon={<CI name="pencil" size={18} color={BG} />} onClick={() => nav({ editor: true })} /></div>
      )}
      <div className="mt-1 flex items-center"><span className="flex-1 text-sm" style={{ color: MINOR1 }}>Legacy layer view</span><Switch checked={legacyEditor} onCheckedChange={(v) => setSetting("legacy_editor", v)} /></div>
      <LogBox />
    </div>
  );
}

function PreviewBlock({ d2 }: { d2: any }) {
  const info = drawingInfo(d2), n = info.frames, cv = useRef<HTMLCanvasElement>(null);
  const [i, setI] = useState(0), [playing, setPlaying] = useState(info.playMode !== "still");
  const bounds = useMemo(() => sceneBounds(d2, Array.from({ length: n }, (_, k) => k)), [d2, n]);
  useEffect(() => { setI((x) => Math.min(x, Math.max(0, n - 1))); }, [n]);
  useEffect(() => { void drawFrame(cv.current!, d2, i, bounds); }, [d2, i, bounds]);
  useEffect(() => {
    if (n <= 1 || !playing) return;
    const h = window.setInterval(() => setI((x) => (x + 1) % n), 1000 / Math.max(1, Math.min(60, +info.fps || 4)));
    return () => clearInterval(h);
  }, [n, playing, info.fps, d2]);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-[250px] items-center justify-center"><canvas ref={cv} width={480} height={480} style={{ width: 240, height: 240 }} /></div>
      {n > 1 && (
        <div className="flex items-center">
          <IconButton size={36} onClick={() => setPlaying(!playing)} tooltip={playing ? "Pause" : "Play"}><CI name={playing ? "pause" : "play"} size={22} /></IconButton>
          <Slider min={1} max={n} step={1} value={[i + 1]} onValueChange={(v) => setI(v[0] - 1)} className="mx-2" />
          <Minor className="w-14 text-right">{`${i + 1} / ${n}`}</Minor>
        </div>
      )}
    </div>
  );
}

function LayerRow({ layer, deckId, cardId, entryId, onPick }: { layer: any; onPick: (id: string) => void } & P) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: layer.id });
  const run = (fn: (d2: any) => void) => editQuick(deckId, cardId, (rc) => { const d2 = d2Of(ops.libraryOf(rc)[entryId]); if (!d2 || !layersOf(d2).length) throw new OpError("This blueprint has no drawing."); fn(d2); });
  const rename = () => {
    const Body = ({ close }: { close: () => void }) => {
      const [v, setV] = useState(layer.title);
      const save = () => { const name = v.trim(); if (!name) { toast("A layer needs a name.", true); return; } close(); if (name !== layer.title) void run((d2) => renameLayer(d2, layer.id, name)); };
      (Body as any).save = save;
      return <div style={{ width: 260 }}><Input autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); }} /></div>;
    };
    showDialog("Rename layer", (close) => <Body close={close} />, { actions: () => <TextAction label="Save" onClick={() => (Body as any).save?.()} /> });
  };
  const exportIt = async () => {
    try {
      const d2 = d2Of(ops.libraryOf(cardOf(deckId, cardId)!)[entryId]);
      const r = await exportLayer(d2, layer.id);
      const base = `${ops.blueprintTitle(ops.libraryOf(cardOf(deckId, cardId)!)[entryId], entryId)}-${layer.title || "Layer"}`.replace(/[\\/:*?"<>|]+/g, "_").trim() || "layer";
      saveBlob(`${base}.png`, new Blob([r.bytes as BlobPart], { type: "image/png" }));   // an APNG is a PNG that animates, so .png opens everywhere
      toast(r.frames > 1 ? `Exported ${r.frames} frames as APNG.` : "Exported PNG.");
    } catch (e: any) { toast(e?.message || String(e), true); }
  };
  return (
    <div ref={setNodeRef} className="flex items-center border-b bg-black" style={{ height: LAYER_ROW_H, borderColor: SEP, transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.7 : 1, position: "relative", zIndex: isDragging ? 5 : 0 }}>
      <div {...attributes} {...listeners} className="flex cursor-grab touch-none items-center justify-center" style={{ width: 40, height: LAYER_ROW_H }}><MI name="menu" size={22} color={MINOR1} /></div>
      <button type="button" onClick={rename} className="h-full min-w-0 flex-1 truncate text-left text-sm hover:bg-accent/40">{layer.title || "Layer"}</button>
      <IconButton size={40} tooltip={frameCount(d2Of(ops.libraryOf(cardOf(deckId, cardId)!)[entryId])) > 1 ? "Export layer as APNG" : "Export layer as PNG"} onClick={exportIt}><CI name="download2" size={20} /></IconButton>
      <IconButton size={40} tooltip="Overwrite layer" onClick={() => onPick(layer.id)}><CI name="upload" size={20} /></IconButton>
      <IconButton size={40} tooltip="Delete layer" onClick={() => confirmDialog(`Delete "${layer.title || "Layer"}"?`, "", "Delete", () => void run((d2) => deleteLayer(d2, layer.id)))}><CI name="delete" size={20} /></IconButton>
    </div>
  );
}

/** Top layer first (like Castle's own layer list). Drag a layer's menu icon to move it. */
function LayerList({ deckId, cardId, entryId, onPick }: P & { onPick: (id: string) => void }) {
  const rc = cardOf(deckId, cardId)!, d2 = d2Of(ops.libraryOf(rc)[entryId]), layers = layerSummary(d2), shown = [...layers].reverse();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  if (!layers.length) return null;
  const onEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const n = layers.length, from = shown.findIndex((l) => l.id === e.active.id), to = shown.findIndex((l) => l.id === e.over!.id);
    // the list shows the top layer first: display index i is storage index n - 1 - i
    void editQuick(deckId, cardId, (c) => moveLayer(d2Of(ops.libraryOf(c)[entryId]), n - 1 - from, n - 1 - to));
  };
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onEnd}>
      <SortableContext items={shown.map((l) => l.id)} strategy={verticalListSortingStrategy}>
        <div>{shown.map((l) => <LayerRow key={l.id} layer={l} {...{ deckId, cardId, entryId, onPick }} />)}</div>
      </SortableContext>
    </DndContext>
  );
}

// ── TEXT ACTOR ─────────────────────────────────────────────────────────
function useWidth() {
  const ref = useRef<HTMLDivElement>(null), [w, setW] = useState(360);
  useEffect(() => { const el = ref.current; if (!el) return; const o = new ResizeObserver(() => setW(el.clientWidth)); o.observe(el); setW(el.clientWidth); return () => o.disconnect(); }, []);
  return [ref, w] as const;
}
const ALIGN_ICON: Record<string, string> = { "top,left": "arrow_insert", "top,center": "arrow_upward", "top,right": "arrow_outward", "middle,left": "arrow_back", "middle,center": "center_focus_weak", "middle,right": "arrow_forward", "bottom,left": "arrow_insert", "bottom,center": "arrow_downward", "bottom,right": "arrow_outward" };
function AlignIcon({ v, h, color }: { v: string; h: string; color: string }) {
  const flip = v === "bottom" && (h === "left" || h === "right");      
  return <span style={{ display: "inline-block", transform: flip ? "scaleY(-1)" : undefined }}><MI name={ALIGN_ICON[`${v},${h}`]} size={26} color={color} /></span>;
}
const title1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function TextPanel({ deckId, cardId, entryId }: P) {
  useApp();
  const rc = cardOf(deckId, cardId)!, t = ops.textComponent(ops.libraryOf(rc)[entryId]) || {};
  const stored = t.content || "", [content, setContent] = useState<string>(stored), timer = useRef<number | null>(null), area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (document.activeElement !== area.current) setContent(stored); }, [stored]);
  const commit = (props: Record<string, any>) => editQuick(deckId, cardId, (c) => { const bp = ops.libraryOf(c)[entryId]; ops.setTextProps(bp, props); });
  const saveContent = (value: string) => { if (timer.current) clearTimeout(timer.current); if (value !== (ops.textComponent(ops.libraryOf(cardOf(deckId, cardId)!)[entryId])?.content || "")) void commit({ content: value }); };
  const curColor = ops.textColorHex(t.color), fontName = t.fontName, [fontsRef, width] = useWidth();
  const gap = 4, nF = ops.TEXT_FONTS.length, iconPx = Math.max(12, Math.min(28, ((width - gap * (nF - 1)) / nF) * 0.6));
  const curH = ops.TEXT_H_ALIGN.includes(t.alignment) ? t.alignment : "center", curV = ops.TEXT_V_ALIGN.includes(t.verticalAlignment) ? t.verticalAlignment : "top";
  const openAlign = () => showDialog(null, (close) => (
    <div className="flex flex-col gap-2">{ops.TEXT_V_ALIGN.map((v) => (
      <div key={v} className="flex gap-2">{ops.TEXT_H_ALIGN.map((h) => {
        const on = v === curV && h === curH;
        return <button key={h} type="button" onClick={() => { close(); void commit({ alignment: h, verticalAlignment: v }); }} className="flex items-center justify-center rounded-[10px] border hover:bg-accent" style={{ width: 56, height: 56, borderColor: on ? MAJOR : SEP }}><AlignIcon v={v} h={h} color={on ? MAJOR : MINOR1} /></button>;
      })}</div>))}</div>
  ));
  return (
    <div className="flex flex-col gap-3.5">
      <textarea ref={area} rows={3} value={content} onChange={(e) => { setContent(e.target.value); if (timer.current) clearTimeout(timer.current); const v = e.target.value; timer.current = window.setTimeout(() => saveContent(v), 800); }} onBlur={() => saveContent(content)}
        className="max-h-[220px] min-h-[84px] w-full resize-none rounded-lg border p-3 outline-none" style={{ fontFamily: `"${fontName || "DMSans"}", sans-serif`, color: curColor, caretColor: curColor, background: contrastBg(curColor), fontSize: 16, borderColor: SEP }} />
      <div ref={fontsRef} className="flex" style={{ gap }}>
        {ops.TEXT_FONTS.map(([name, icon]) => (
          <button key={name} type="button" onClick={() => void commit({ fontName: name })} className="flex flex-1 items-center justify-center rounded-lg border hover:bg-accent" style={{ aspectRatio: "1", borderColor: name === fontName ? MAJOR : SEP }}>
            <CI name={icon} size={iconPx} color={name === fontName ? MAJOR : MINOR1} />
          </button>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" onClick={openAlign} className="flex items-center justify-center rounded-[10px] border hover:bg-accent" style={{ width: 48, height: 48, borderColor: SEP }}><AlignIcon v={curV} h={curH} color={MAJOR} /></button>
        <span className="text-sm">{`${title1(curV)} ${title1(curH)}`}</span>
      </div>
      <div><ColorField value={curColor} onChange={(v) => void commit({ color: v })} /></div>
      <LogBox />
    </div>
  );
}

interface MidiChoice { v: number; long: boolean; step: number; decay: boolean }
function MidiSettings({ choice }: { choice: MidiChoice }) {
  const [v, setV] = useState(choice.v), [long, setLong] = useState(choice.long), [step, setStep] = useState(choice.step), [decay, setDecay] = useState(choice.decay);
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-2">
        <div className="text-sm" style={{ color: MINOR1 }}>{v ? `Volume offset: ${v > 0 ? "+" : ""}${v}` : "Volume offset: 0"}</div>
        <Slider min={VOLUME_OFFSET_MIN} max={VOLUME_OFFSET_MAX} step={1} value={[v]} onValueChange={(x) => { const n = clampVolumeOffset(x[0]); setV(n); choice.v = n; }} />
      </div>
      <div className="flex items-center"><span className="flex-1 text-sm">Long notes</span><Switch checked={long} onCheckedChange={(c) => { setLong(c); choice.long = c; }} /></div>
      <NumberBox label="Steps between long notes" value={step} minimum={1} enabled={long} width={260}
        onChange={(t) => { const n = Math.max(1, Math.round(Number(t)) || 1); setStep(n); choice.step = n; }} />
      <div className="flex items-center" style={{ opacity: long ? 1 : 0.4 }}><span className="flex-1 text-sm">Decay long notes</span><Switch checked={decay} disabled={!long} onCheckedChange={(c) => { setDecay(c); choice.decay = c; }} /></div>
    </div>
  );
}

const TONES: [string, string][] = [["sine", "Sine"], ["square", "Square"], ["sawtooth", "Sawtooth"], ["noise", "Noise"]];
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Tone settings of one tonal instrument: tone type, attack, release, octave and note (Castle's "midiNote"; 48 = C3). */
function InstrumentRow({ deckId, cardId, entryId, index, track, color, open, onToggle }: P & { index: number; track: any; color: string; open: boolean; onToggle: () => void }) {
  const sample = track.instrument.sample, midi = Math.max(0, Math.min(127, Math.round(+(sample.midiNote ?? 48))));
  const [attack, setAttack] = useState(+(sample.attack ?? 0)), [release, setRelease] = useState(+(sample.release ?? 0.3));
  const timer = useRef<number | null>(null);
  const octave = Math.floor(midi / 12) - 1, note = midi % 12;
  const commit = (patch: Record<string, any>) => {
    void editQuick(deckId, cardId, (rc) => {
      const m = ops.components(ops.libraryOf(rc)[entryId]).Music, t = m?.song?.tracks?.[index];
      if (!t?.instrument?.sample) throw new OpError("This instrument is gone.");
      Object.assign(t.instrument.sample, patch);
    });
  };
  const later = (patch: Record<string, any>) => { if (timer.current !== null) window.clearTimeout(timer.current); timer.current = window.setTimeout(() => commit(patch), 450); };
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  const setMidi = (oct: number, n: number) => commit({ midiNote: Math.max(0, Math.min(127, (oct + 1) * 12 + n)) });
  return (
    <div className="flex flex-col rounded-xl border" style={{ borderColor: SEP }}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center gap-2 rounded-xl px-3 py-3 text-left">
        <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ background: color }} />
        <span className="min-w-0 flex-1 truncate text-sm font-bold">{track.instrument.props?.name || `Instrument ${index + 1}`}</span>
        <Chevron className={cn("text-muted-foreground", open && "rotate-180")} />
      </button>
      {open && <div className="flex flex-col gap-3.5 px-3 pb-3 pt-1.5">
      <div className="relative">
        <span className="pointer-events-none absolute -top-2 left-2 z-10 bg-black px-1 text-[12px]" style={{ color: MINOR1 }}>Tone type</span>
        <Select value={sample.waveform || "sine"} onValueChange={(v) => commit({ waveform: v })}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>{TONES.map(([k, t]) => <SelectItem key={k} value={k}>{t}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="flex flex-wrap gap-3.5">
        <NumberBox label="Attack" value={attack} minimum={0} maximum={10} step={0.05} decimals={2} width={150}
          onChange={(t) => { const n = Math.max(0, Math.min(10, parseFloat(t) || 0)); setAttack(n); later({ attack: n }); }} />
        <NumberBox label="Release" value={release} minimum={0} maximum={10} step={0.05} decimals={2} width={150}
          onChange={(t) => { const n = Math.max(0, Math.min(10, parseFloat(t) || 0)); setRelease(n); later({ release: n }); }} />
      </div>
      <div className="flex flex-wrap items-center gap-3.5">
        <NumberBox label="Octave" value={octave} minimum={-1} maximum={9} width={150}
          onChange={(t) => { const n = Math.max(-1, Math.min(9, Math.round(parseFloat(t)))); if (Number.isFinite(n)) setMidi(n, note); }} />
        <div className="relative w-[100px]">
          <span className="pointer-events-none absolute -top-2 left-2 z-10 bg-black px-1 text-[12px]" style={{ color: MINOR1 }}>Note</span>
          <Select value={String(note)} onValueChange={(v) => setMidi(octave, Number(v))}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{NOTE_NAMES.map((t, i) => <SelectItem key={t} value={String(i)}>{t}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      </div>}
    </div>
  );
}

/** Tonal instruments only: drums and non-tone samples are left out of the list. */
function InstrumentEditor({ deckId, cardId, entryId, music }: P & { music: any }) {
  const rows = ((music?.song?.tracks || []) as any[]).map((track, index) => ({ track, index }))
    .filter(({ track }) => track?.instrument?.type !== "drums" && track?.instrument?.sample && (track.instrument.sample.type ?? "tone") === "tone");
  const colors = trackColors(music);   // same colors the piano roller uses for each track
  const [openIdx, setOpenIdx] = useState<Set<number>>(() => new Set());   // lives here: rows remount whenever their settings change
  const toggle = (i: number) => setOpenIdx((o) => { const n = new Set(o); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  if (!rows.length) return null;
  const sig = (t: any) => [t.instrument.sample.waveform, t.instrument.sample.attack, t.instrument.sample.release, t.instrument.sample.midiNote].join("|");
  return (
    <div className="mt-2 flex flex-col gap-2.5">
      <Minor size={12}>Instruments</Minor>
      {rows.map(({ track, index }) => <InstrumentRow key={`${index}:${sig(track)}`} {...{ deckId, cardId, entryId }} index={index} track={track} color={colors[index] || "#ffffff"} open={openIdx.has(index)} onToggle={() => toggle(index)} />)}
    </div>
  );
}

function MusicPanel({ deckId, cardId, entryId }: P) {
  const rc = cardOf(deckId, cardId)!, bp = ops.libraryOf(rc)[entryId], music = ops.components(bp).Music, bpm = ops.cardTempo(rc);
  const upload = async () => {
    const f = await pickFile(["mid", "midi", "smf"]);
    if (!f) return;
    stopRollers();
    const run = async (volumeOffset: number, long: { enabled: boolean; step: number; decay: boolean }) => {
      const res = await editAsync(deckId, cardId, "Importing MIDI", (task, c, rec) => ops.importMidi({ rc: c, rec, entryId }, f, task, volumeOffset, long));
      if (res) toast("MIDI imported.");
    };
    const chosen: MidiChoice = { v: 0, long: false, step: 1, decay: false };
    showDialog("Import MIDI", () => <MidiSettings choice={chosen} />, {
      actions: (close) => <TextAction label="Import" onClick={() => { close(); void run(clampVolumeOffset(chosen.v), { enabled: chosen.long, step: chosen.step, decay: chosen.decay }); }} />,
    });
  };
  const download = () => {
    try {
      const base = ((bp.title || "music") + "-music").replace(/[\\/:*?"<>|]+/g, "_").trim() || "music";
      saveBlob(`${base}.mp3`, ops.exportMusicMp3(rc, entryId));
      toast("Saved MP3.");
    } catch (e: any) { toast(e?.message || String(e), true); }
  };
  const toSound = async () => {
    if (!(await ensureOnline())) return;
    const res = await editAsync(deckId, cardId, "Converting music", (task, c, rec) => ops.musicToSound({ rc: c, rec, entryId }, task));
    if (res) toast("Music converted to sound.");
  };
  const askToSound = () => {
    const hasSound = audioUrls(bp).length > 0;
    showDialog("Convert Music to Sound?", () => (
      <div className="flex flex-col gap-2.5 text-sm" style={{ color: MINOR1 }}>
        <p>The music is rendered to an MP3 and uploaded to Castle as this blueprint's sound. The music data is deleted in favor of the sound data, so it can't be edited or played as music afterwards.</p>
        {hasSound && <p>This blueprint already has a sound uploaded. It will be overwritten.</p>}
      </div>
    ), { actions: (close) => <TextAction label="Convert" onClick={() => { close(); void toSound(); }} /> });
  };
  const st = music ? musicStats(music, bpm) : null;
  return (
    <div className="flex flex-col gap-2">
      {music && st ? <>
        <Minor size={12}>{`${st.tracks} track${st.tracks !== 1 ? "s" : ""} · ${st.notes.toLocaleString("en-US")} notes · ${+bpm.toPrecision(12)} BPM`}</Minor>
        <PianoRoller music={music} bpm={bpm} />
        <InstrumentEditor {...{ deckId, cardId, entryId }} music={music} />
        <Minor size={12} className="block leading-relaxed">This music preview isn't fully accurate to the Castle app. Instruments, claps, other drums and mixing may sound different.</Minor>
      </> : <div className="flex h-[120px] items-center justify-center"><CI name="music" size={30} color={MINOR1} /></div>}
      <div className="mt-3.5 flex"><PillButton label="Upload" filled icon={<CI name="upload" size={18} color={BG} />} onClick={() => void upload()} /></div>
      {music && ops.hasMusic(bp) && (
        <div className="flex flex-wrap gap-2">
          <PillButton label="Download MP3" icon={<CI name="download2" size={18} />} onClick={download} />
          <PillButton label="Music to Sound" onClick={askToSound} />
        </div>
      )}
      <LogBox />
    </div>
  );
}

// ── AUDIO ──────────────────────────────────────────────────────────────
function SoundSpeed({ onChange }: { onChange: (v: number) => void }) {
  const [speed, setSpeed] = useState(0);
  const pick = (i: number) => { setSpeed(i); onChange(i); };
  return (
    <div className="flex flex-col gap-2">
      <Minor>Speed up</Minor>
      <div className="flex gap-1.5">{AUDIO_SPEEDS.map((k, i) => <PillButton key={k} label={`${k}x`} filled={speed === i} onClick={() => pick(i)} className="min-w-0 flex-1 px-0" />)}</div>
      {speed > 0 && <InfoNote>{`The sound is sped up ${AUDIO_SPEEDS[speed]}x (samples are dropped, which bit-crushes it), then played back at 1/${AUDIO_SPEEDS[speed]} speed. Each 30 second segment holds ${AUDIO_SPEEDS[speed]}x more of the sound, so fewer segments are needed.`}</InfoNote>}
    </div>
  );
}

function AudioPanel({ deckId, cardId, entryId }: P) {
  const rc = cardOf(deckId, cardId)!, urls = audioUrls(ops.libraryOf(rc)[entryId]);
  const upload = async () => {
    if (!(await ensureOnline())) return;
    const f = await pickFile(AUDIO_PICK);
    if (!f) return;
    let info: ops.MediaInfo;
    try { info = await ops.inspectMedia(f); } catch (e: any) { toast(e?.message || String(e), true); return; }
    const run = async (speed: number) => {
      const res = await editAsync(deckId, cardId, "Uploading audio", (task, c, rec) => ops.importAudio({ rc: c, rec, entryId }, info, task, speed));
      if (res) toast(res.length === 1 ? "Audio added." : `Added ${res.length} actors.`);
    };
    const chosen = { v: 0 };
    showDialog("Import sound", () => <SoundSpeed onChange={(v) => { chosen.v = v; }} />, {
      actions: (close) => <TextAction label="Import" onClick={() => { close(); void run(chosen.v); }} />,
    });
  };
  return (
    <div className="flex flex-col gap-2">
      {urls.length ? urls.map((u, i) => (
        <div key={i} className="flex items-center rounded-lg border px-2.5 py-1.5" style={{ borderColor: SEP }}>
          <Minor className="w-5">{i + 1}</Minor>
          <span className="min-w-0 flex-1 select-text break-all text-xs">{u.replace(/\?.*$/, "").replace(/\/+$/, "").split("/").pop()}</span>
        </div>
      )) : <div className="flex h-[120px] items-center justify-center"><CI name="unmuted" size={30} color={MINOR1} /></div>}
      <div className="mt-3.5 flex"><PillButton label="Upload" filled icon={<CI name="upload" size={18} color={BG} />} onClick={() => void upload()} /></div>
      <InfoNote>Audio is split into 30 second segments</InfoNote>
      <LogBox />
    </div>
  );
}
void cn; void _u; void get; void makeCanvas;
