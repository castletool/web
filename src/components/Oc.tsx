// Secret companion (requested by ImFullyTheCastle): a pixel OC pinned to the bottom right.
// Tap it to wake it up, then tap anything and it explains what that thing is.
// Frames:  public/oc/inactive.png, public/oc/boop.png, public/oc/active.png   Sound: public/oc/enable.mp3
import { useCallback, useEffect, useRef, useState } from "react";
import { CI } from "@/components/widgets";
import { useApp } from "@/lib/store";
import { MAJOR, MINOR1 } from "@/lib/theme";

const SIZE = 165;          // drawn size in px: 75% of the 220x220 source art, scaled with sharp pixels
const PEEK = 63;           // how much of the sprite stays visible while inactive
const BOOP_MS = 160;       // how long the boop frame shows
const MOVE_MS = 320;       // inactive <-> active slide
const BASE = import.meta.env.BASE_URL;
export const OC_FRAMES = { inactive: `${BASE}oc/inactive.png`, boop: `${BASE}oc/boop.png`, active: `${BASE}oc/active.png` } as const;
export const OC_SOUND = `${BASE}oc/enable.mp3`;

export function playOcEnableSound() {
  try { const a = new Audio(OC_SOUND); a.volume = 0.8; void a.play().catch(() => {}); } catch { /* ignore */ }
}

type Frame = keyof typeof OC_FRAMES;

/* ---------- what things are ---------- */
// Matched (first hit wins) against the tapped element's label: data-oc, aria-label, title, then its text.
const KNOWN: [RegExp, string][] = [
  [/^open editor$/i, "Opens the layer editor for this blueprint, where you draw, move and arrange things."],
  [/^add blueprint$/i, "Adds a new blueprint (an actor type) to this card."],
  [/^add card$/i, "Adds a new empty card to this deck."],
  [/^(clone|clone a deck)$/i, "Downloads a copy of a deck from Castle so you can work on it here."],
  [/^new layer$/i, "Adds a new layer to the picture you're editing."],
  [/^(save|save all)$/i, "Uploads your local changes to Castle. Until you save, everything stays on this device."],
  [/^upload$/i, "Sends this to Castle."],
  [/^(sign in|sign in with castle)$/i, "Logs you in with your Castle account so decks can sync."],
  [/^sign out$/i, "Logs you out. Your local decks stay on this device."],
  [/^faq$/i, "Answers to the questions people ask most."],
  [/^updates$/i, "What's new in Castletool."],
  [/^(community support|requests)$/i, "Where you can ask for help or suggest something."],
  [/^(docs)$/i, "The Castletool documentation."],
  [/^(colophon|terms|privacy)$/i, "A Castle info page. It opens in your browser."],
  [/^github$/i, "The source code for Castletool."],
  [/^(cancel|keep current|go back)$/i, "Backs out without changing anything."],
  [/^(confirm|import|convert|overwrite)$/i, "Goes ahead with what's on screen. Read it first, some of these replace things."],
  [/^discard$/i, "Throws away your unsaved changes. Can't be undone."],
  [/^rename$/i, "Changes the name."],
  [/^copy link$/i, "Copies a link to share."],
  [/^(undo)$/i, "Takes back your last change."],
  [/^(redo)$/i, "Puts back the change you just undid."],
  [/^(delete layer|delete|delete selected)$/i, "Deletes it. Be careful, you may not get it back."],
  [/^more$/i, "Opens more actions."],
  [/^(close|close media picker|deselect all)$/i, "Closes this or clears the selection."],
  [/^back$/i, "Takes you back one screen."],
  [/^profile$/i, "Your profile, settings and sign-in."],
  [/^card settings$/i, "Settings for this card, like size and optimization."],
  [/^(wrap lines)$/i, "Wraps long lines so you don't have to scroll sideways."],
  [/^(download script|download mp3)$/i, "Saves it to your device as a file."],
  [/^restore default script$/i, "Puts the original compressor script back. Your edits are lost."],
  [/^show password$/i, "Shows or hides what you typed."],
  [/size & compression|project optimizer/i, "This is the optimizer. It shrinks the images and sounds in your deck so it fits Castle's size limit."],
  [/open size optimizer|lossless optimization/i, "Shows how big this card is and opens the optimizer to make it smaller."],
  [/^(disk space breakdown|usage pie chart)$/i, "A pie chart of what takes up space: images versus everything else."],
  [/^current card$/i, "Optimize only the card you're on."],
  [/^entire deck$/i, "Optimize every card in this deck."],
  [/^optimize /i, "Starts shrinking things. Changes stay local until you save, and you can undo them."],
  [/^cancel optimization$/i, "Stops optimizing after the current file. Finished cards stay optimized."],
  [/^quality$/i, "Smallest visible change. Best for most decks."],
  [/^balanced$/i, "A middle ground. Smaller files, small colour changes possible."],
  [/^fast$/i, "Quickest and smallest, but colours may shift a bit."],
  [/link identical animation frames/i, "Frames that are exactly the same share one copy. Lossless."],
  [/optimize hosted sounds/i, "Re-encodes your uploaded sounds smaller. Sound quality can change."],
  [/custom python/i, "Advanced: run your own Python compressor on the images."],
  [/^(play|stop)$/i, "Plays or stops the song."],
  [/^follow needle$/i, "Keeps the piano roll scrolling along with the song."],
  [/^instrument \d+$|^instruments$/i, "An instrument from this song. Tap to open its tone settings."],
  [/^tone type$/i, "The wave shape of the sound. Each one sounds different."],
  [/^attack$/i, "How slowly the note fades in. Higher is softer."],
  [/^release$/i, "How long the note rings out after you let go."],
  [/^octave$/i, "Moves the pitch up or down in big steps."],
  [/^note$/i, "Which note in the octave this instrument plays."],
  [/^music to sound$/i, "Turns this music into a single sound effect."],
  [/^(smooth|reduce colors|draw as|fixed pixel size|keep original sizes|override color|colors)$/i, "An image import option. It changes how the picture is converted."],
  [/^(frames per second|every nth frame)$/i, "How many frames of the video or GIF get used. Fewer frames means a smaller deck."],
  [/^legacy layer view$/i, "Switches the Media tab to the old layer list."],
  [/^developer mode$/i, "Shows extra tools and logs for debugging."],
  [/^log verbosity$/i, "How much detail goes into the log."],
  [/^save all logs$/i, "Saves the debug log to a file."],
  [/^decks?$/i, "Your decks."],
];
const OPEN_DECK = /^(open|select) (.+)$/i;

/** Icon fonts put glyphs in private-use code points; they show up in text. Strip them, then tidy spaces. */
const clean = (t: string) => t.replace(/[\uE000-\uF8FF]|[\u{F0000}-\u{10FFFF}]/gu, "").replace(/\s+/g, " ").trim();

function labelOf(el: Element): string {
  const g = (n: string) => (el.getAttribute(n) || "").trim();
  const text = clean((el as HTMLElement).innerText || el.textContent || "");
  return clean(g("data-oc") || g("aria-label") || g("title") || (text.length <= 48 ? text : text.slice(0, 45) + "…") || g("placeholder") || g("alt"));
}

const TARGETS = "[data-oc],button,a,input,select,textarea,label,canvas,img,summary,[role=button],[role=switch],[role=combobox],[role=checkbox],[role=tab],[role=slider],[role=option],[role=dialog],h1,h2,h3";

function kindOf(el: Element): string {
  const tag = el.tagName.toLowerCase(), role = el.getAttribute("role");
  if (role === "combobox" || tag === "select") return "dropdown";
  if (role === "switch" || (tag === "input" && (el as HTMLInputElement).type === "checkbox") || role === "checkbox") return "switch";
  if (role === "slider") return "slider";
  if (tag === "input" || tag === "textarea") return "text box";
  if (tag === "canvas") return "drawing area";
  if (tag === "a") return "link";
  if (tag === "img") return "picture";
  if (tag === "summary") return "collapsible section";
  if (tag.startsWith("h")) return "heading";
  return "button";
}

export function describeTarget(t: Element | null): string {
  if (!t) return "I'm not sure what that is.";
  const el = t.closest(TARGETS);
  if (!el) return "That's just empty space. Nothing to tap here.";
  // a label wrapping a control explains the control
  const inner = el.tagName === "LABEL" ? el.querySelector("input,select,textarea,[role=switch],[role=combobox]") : null;
  const target = inner || el, label = labelOf(el) || labelOf(target), kind = kindOf(target);
  const lower = label.replace(/\.\s.*$/, "");
  const off = target.matches(":disabled,[aria-disabled=true]") || !!target.closest("fieldset:disabled");
  const say = (base: string) => off ? `${base} It's greyed out right now, so you can't use it yet. That usually means something it needs isn't ready, or the app is busy.` : base;
  for (const [re, text] of KNOWN) if (re.test(label) || re.test(lower)) return say(text);
  const open = OPEN_DECK.exec(label);
  if (open) return say(`That's “${open[2]}”. Tap it to ${/^select/i.test(label) ? "select it" : "open it"}.`);
  if (kind === "drawing area") return say("A drawing area. Touch it to interact with what's drawn.");
  if (kind === "heading") return say(label ? `A heading: “${label}”.` : "A heading.");
  const what = label ? `“${label}”` : "an unlabeled";
  const verb: Record<string, string> = {
    button: "Tap it to use it.", dropdown: "Tap it to pick from a list of choices.", switch: "Tap it to turn it on or off.",
    slider: "Drag it to change the value.", "text box": "Type in it.", link: "It opens another page.",
    picture: "Just a picture.", "collapsible section": "Tap to open or close it.",
  };
  return say(`${what === "an unlabeled" ? "That's an unlabeled" : "That's " + what} ${kind}. ${verb[kind] || ""}`.trim());
}

/** What is under this point? Disabled controls swallow clicks (and may be pointer-events:none), so check them by rectangle too. */
function thingAt(x: number, y: number): Element | null {
  const hit = document.elementFromPoint(x, y);
  let best: Element | null = null, bestArea = Infinity;
  document.querySelectorAll("button:disabled,input:disabled,select:disabled,textarea:disabled,[aria-disabled=true]").forEach((d) => {
    const r = d.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || x < r.left || x > r.right || y < r.top || y > r.bottom) return;
    if (hit && !(d.contains(hit) || hit.contains(d))) return;
    if (r.width * r.height < bestArea) { best = d; bestArea = r.width * r.height; }
  });
  return best || hit;
}

/* ---------- component ---------- */
export function Oc() {
  const { ocEnabled } = useApp();
  const [frame, setFrame] = useState<Frame>("inactive");
  const [up, setUp] = useState(false);               // slid up into the active position
  const [say, setSay] = useState<{ id: number; text: string } | null>(null);
  const [leaving, setLeaving] = useState(false);     // bubble pop-out animation
  const root = useRef<HTMLDivElement>(null), timers = useRef<number[]>([]), seq = useRef(0);
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };
  const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  useEffect(() => { Object.values(OC_FRAMES).forEach((s) => { const i = new Image(); i.src = s; }); return clear; }, []);

  const sleep = useCallback(() => { clear(); setSay(null); setLeaving(false); setFrame("inactive"); setUp(false); }, []);
  useEffect(() => { if (!ocEnabled) sleep(); }, [ocEnabled, sleep]);

  const poke = () => {
    if (frame === "boop") return;
    if (up) { sleep(); return; }                      // tap while active → inactive again
    clear(); setFrame("boop");
    later(() => { setFrame("active"); setUp(true); }, BOOP_MS);
  };
  const dismiss = () => { setLeaving(true); later(sleep, 160); };

  // While active a transparent sheet sits over the app: taps land on it (so nothing underneath fires, disabled or not)
  // and we look up what was under the finger.
  const sheet = useRef<HTMLDivElement>(null);
  // Keep dialogs/menus from seeing the tap as an "outside click" and closing.
  useEffect(() => {
    if (!up) return;
    const stop = (e: Event) => { if (e.target === sheet.current) e.stopPropagation(); };
    const names = ["pointerdown", "mousedown", "touchstart", "focusin"];
    names.forEach((n) => window.addEventListener(n, stop, true));
    return () => names.forEach((n) => window.removeEventListener(n, stop, true));
  }, [up]);
  const explain = (e: React.MouseEvent) => {
    const el = sheet.current; if (!el) return;
    el.style.pointerEvents = "none";
    const target = thingAt(e.clientX, e.clientY);
    el.style.pointerEvents = "auto";
    setLeaving(false); setSay({ id: ++seq.current, text: describeTarget(target) });
  };

  if (!ocEnabled) return null;
  return (
    <>
    {up && <div ref={sheet} onClick={explain} aria-hidden style={{ position: "fixed", inset: 0, zIndex: 390, pointerEvents: "auto", touchAction: "manipulation", background: "transparent" }} />}
    <div ref={root} data-oc-root className="oc-root" style={{
      position: "fixed", right: 0, bottom: 0, width: SIZE, height: SIZE, zIndex: 400, pointerEvents: "auto",
      paddingBottom: "env(safe-area-inset-bottom)", boxSizing: "content-box",
      transform: `translateY(${up ? 0 : SIZE - PEEK}px)`, transition: `transform ${MOVE_MS}ms cubic-bezier(.2,.9,.3,1.1)`,
    }}>
      {say && (
        <div key={say.id} role="status" aria-live="polite" className={leaving ? "oc-bubble oc-bubble-out" : "oc-bubble"}
          style={{ position: "absolute", right: 12, bottom: SIZE - 8, width: "max-content", maxWidth: "min(280px, calc(100vw - 24px))", background: "#000", border: `1px solid ${MAJOR}`, borderRadius: 14, color: MAJOR, padding: "10px 38px 10px 12px", fontSize: 14, lineHeight: 1.35 }}>
          {say.text}
          <button type="button" aria-label="Close" onClick={dismiss} className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-lg hover:bg-accent"><CI name="close" size={18} color={MAJOR} /></button>
          <span aria-hidden style={{ position: "absolute", right: 56, bottom: -7, width: 12, height: 12, background: "#000", borderRight: `1px solid ${MAJOR}`, borderBottom: `1px solid ${MAJOR}`, transform: "rotate(45deg)" }} />
        </div>
      )}
      <button type="button" aria-label={up ? "Put companion away" : "Wake companion"} onClick={poke} style={{ display: "block", width: SIZE, height: SIZE, padding: 0, border: 0, background: "none", cursor: "pointer", WebkitTapHighlightColor: "transparent" }}>
        <img src={OC_FRAMES[frame]} width={SIZE} height={SIZE} alt="" draggable={false} style={{ display: "block", imageRendering: "pixelated", userSelect: "none", pointerEvents: "none" }} />
      </button>
    </div>
    </>
  );
}
void MINOR1;
