import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent } from "@/components/ui/card";
import { Play, Pause, RotateCcw, Music4, Sparkles, Beaker, ListMusic } from "lucide-react";

// --- Types
interface ChordToken {
  id: string;
  name: string; // e.g., "Am"
  beats: number; // duration in beats
}

interface TestCase {
  name: string;
  input: string;
  expectedNames: string[];
  expectedBeats: number[];
}

interface TestResult {
  case: TestCase;
  pass: boolean;
  details: string;
}

interface Preset {
  id: string;
  title: string;
  bpm: number;
  progression: string;
  group?: string; // for grouping in UI
}

// --- Helpers
const uid = () => Math.random().toString(36).slice(2);

// Deterministic vivid palette by chord root; falls back to hash hue
const ROOT_HUES: Record<string, number> = {
  C: 200, "C#": 220, Db: 220,
  D: 50,  "D#": 30,  Eb: 30,
  E: 280,
  F: 0,   "F#": 300, Gb: 300,
  G: 140, "G#": 160, Ab: 160,
  A: 20,  "A#": 340, Bb: 340,
  B: 320,
};

// CHORD_SHAPES order: [E, A, D, G, B, e]
const STRING_COLUMNS = [0, 1, 2, 3, 4, 5];

function parseRoot(name: string): string {
  const m = name.match(/^([A-Ga-g])([#b]?)/);
  if (!m) return name;
  const root = m[1].toUpperCase() + (m[2] || "");
  return root as string;
}

function chordHue(name: string): number {
  const root = parseRoot(name);
  if (ROOT_HUES[root] !== undefined) return ROOT_HUES[root];
  // fallback: hash all chars for stable hue
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % 360;
}

export function parseProgression(input: string): ChordToken[] {
  // Accepts formats like: "Am:2 F:2 C:2 G:2" or "Am F C G" (default 4 beats)
  // Barline '|' is ignored. Slash '/' is preserved for slash-chords (e.g., C/G)
  const cleaned = input
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return [];
  return cleaned.split(" ").map((tok) => {
    const [name, beatsStr] = tok.split(":");
    const beats = Math.max(1, Number(beatsStr ?? 4) || 4);
    return { id: uid(), name: name.trim(), beats };
  });
}

// Very tiny chord shape dictionary (EADGBE). Positions: -1 mute, 0 open, >0 fret
const CHORD_SHAPES: Record<string, number[]> = {
  C: [-1, 3, 2, 0, 1, 0],
  G: [3, 2, 0, 0, 0, 3],
  Am: [-1, 0, 2, 2, 1, 0],
  A: [-1, 0, 2, 2, 2, 0],
  D: [-1, -1, 0, 2, 3, 2],
  Dm: [-1, -1, 0, 2, 3, 1],
  E: [0, 2, 2, 1, 0, 0],
  Em: [0, 2, 2, 0, 0, 0],
  F: [1, 3, 3, 2, 1, 1],
  E7: [0, 2, 0, 1, 0, 0],
  A7: [-1, 0, 2, 0, 2, 0],
  D7: [-1, -1, 0, 2, 1, 2],
};

// --- Presets library
const PRESETS: Preset[] = [
  // Кино — Восьмиклассница (Am, ~126 BPM)
  { id: "kino-intro",  title: "Кино — Восьмиклассница: Intro",  bpm: 126, progression: "Am:2 Em:2 Am:2 Em:2 Am:2 Em:2 Am:2 Em:2", group: "Кино — Восьмиклассница" },
  { id: "kino-verse",  title: "Кино — Восьмиклассница: Куплет (loop)", bpm: 126, progression: "Am:2 Em:2 C:2 G:2 F:2 G:2 C:2 Am:2", group: "Кино — Восьмиклассница" },
  { id: "kino-chorus", title: "Кино — Восьмиклассница: Припев", bpm: 126, progression: "F:2 G:2 C:2 Am:2 F:2 G:2 Am:2 Em:2", group: "Кино — Восьмиклассница" },
  { id: "kino-solo",   title: "Кино — Восьмиклассница: Соло (×2)", bpm: 126, progression: "Am:2 Em:2 C:2 G:2 F:2 G:2 C:4 Am:2 Em:2 C:2 G:2 F:2 G:2 C:4", group: "Кино — Восьмиклассница" },
  { id: "kino-outro",  title: "Кино — Восьмиклассница: Аутро", bpm: 126, progression: "F:2 G:2 C:2 Am:2 F:2 G:2 Am:2 Em:2", group: "Кино — Восьмиклассница" },

  // Generic
  { id: "axis-C", title: "Axis progression (C G Am F)", bpm: 120, progression: "C:2 G:2 Am:2 F:2", group: "Generic" },
  { id: "twelvebar-A", title: "12‑bar Blues (A)", bpm: 92, progression: "A7:4 A7:4 A7:4 A7:4 D7:4 D7:4 A7:4 A7:4 E7:4 D7:4 A7:4 E7:4", group: "Generic" },
];

function useInterval(callback: () => void, delayMs: number | null) {
  const savedCallback = useRef(callback);
  useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);
  useEffect(() => {
    if (delayMs === null) return;
    const id = setInterval(() => savedCallback.current(), delayMs);
    return () => clearInterval(id);
  }, [delayMs]);
}

// --- Mini "аппликатура" (маленькая диаграмма)
function MiniAplikatura({ name }: { name: string }) {
  const shape = CHORD_SHAPES[name];
  if (!shape) return null;

  // Use a consistent 5-fret grid with 6 horizontal positions (nut-to-5th fret spacing)
  const GRID_LINES = 5; // number of fret wires rendered
  const SEGMENTS = GRID_LINES + 1; // for equal spacing math

  const positive = shape.filter((f) => f > 0);
  const maxFret = Math.max(...positive, 1);
  const baseFret = maxFret > GRID_LINES ? Math.min(...positive) : 1;

  return (
    <div className="relative w-24 h-20 border border-white/20 rounded-md bg-white/90 text-black overflow-visible">
      {/* fret wires */}
      {[...Array(GRID_LINES)].map((_, i) => (
        <div
          key={`fw-${i}`}
          className="absolute left-0 right-0 border-t border-black/30"
          style={{ top: `${(i + 1) * (100 / SEGMENTS)}%` }}
        />
      ))}
      {/* strings 6 -> 1 */}
      {[...Array(6)].map((_, s) => (
        <div
          key={`st-${s}`}
          className="absolute top-0 bottom-0 border-l border-black/20"
          style={{ left: `${(s + 1) * (100 / 7)}%` }}
        />
      ))}
      {/* dots: center exactly ON the fret wire ("порожек") for given fret */}
      {shape.map((fret, sIdx) => {
        if (fret <= 0) return null;
        const rel = Math.max(1, Math.min(GRID_LINES, fret - baseFret + 1));
        const y = rel * (100 / SEGMENTS); // exact wire position
        return (
          <div
            key={`dot-${sIdx}`}
            className="absolute w-2.5 h-2.5 rounded-full bg-black border border-white/70"
            style={{ left: `${(sIdx + 1) * (100 / 7)}%`, top: `${y}%`, transform: "translate(-50%, -50%)" }}
            title={`string ${6 - sIdx} fret ${fret}`}
          />
        );
      })}
      {baseFret > 1 && (
        <div className="absolute right-0.5 top-0.5 text-[9px] bg-black text-white px-0.5 rounded">{baseFret}fr</div>
      )}

      {/* Fret numbers (actual) at each wire, left side */}
      {[...Array(GRID_LINES)].map((_, i) => (
        <div
          key={`fn-${i}`}
          className="absolute text-[9px] text-black/70 select-none"
          style={{ left: "-0.6rem", top: `${(i + 1) * (100 / SEGMENTS)}%`, transform: "translateY(-50%)" }}
        >
          {baseFret + i}
        </div>
      ))}

      {/* String numbers at bottom: 6 (left) → 1 (right) */}
      {[...Array(6)].map((_, s) => (
        <div
          key={`sn-${s}`}
          className="absolute text-[9px] text-black/70 select-none"
          style={{ left: `${(s + 1) * (100 / 7)}%`, bottom: "-0.6rem", transform: "translateX(-50%)" }}
        >
          {6 - s}
        </div>
      ))}
    </div>
  );
}

// --- Chord banner (full-width, только название, без точек)
function ChordBanner({
  name,
  travel,
  markerAtBottomPx,
  bottomPx = 112,
  durationSec = 8,
}: {
  name: string;
  travel: number;
  markerAtBottomPx: number;
  bottomPx?: number;
  durationSec?: number;
}) {
  const hue = chordHue(name);
  const hue2 = (hue + 24) % 360;
  const tMarker = travel > 0 ? Math.max(0, Math.min(1, markerAtBottomPx / travel)) : 0.5;

  return (
    <motion.div
      initial={{ y: 0, opacity: 0.0, scale: 0.98, filter: "grayscale(0%)" }}
      animate={{ y: -travel, opacity: 1, scale: 1, filter: ["grayscale(0%)", "grayscale(0%)", "grayscale(100%)"] }}
      exit={{ opacity: 0 }}
      transition={{ duration: durationSec, ease: "linear", times: [0, tMarker, 1] }}
      className="absolute left-0 right-0 px-2"
      style={{ bottom: bottomPx }}
    >
      <div
        className="relative w-full rounded-xl shadow-xl border backdrop-blur p-3 overflow-hidden"
        style={{
          background: `linear-gradient(90deg, hsla(${hue},92%,58%,0.72) 0%, hsla(${hue2},90%,60%,0.55) 60%, hsla(${hue},88%,58%,0.28) 100%)`,
          borderColor: `hsla(${hue},92%,40%,0.55)`,
        }}
      >
        <div className="absolute inset-y-0 left-0 w-1.5" style={{ background: `hsl(${hue},95%,55%)` }} />
        <div className="text-3xl md:text-4xl font-extrabold text-white text-center leading-tight select-none">
          {name}
        </div>
      </div>
    </motion.div>
  );
}

// --- Chord diagram (for reference panel)
function ChordDiagram({ name }: { name: string }) {
  const shape = CHORD_SHAPES[name];
  if (!shape) {
    return (
      <div className="text-xs text-muted-foreground">Нет схемы для {name}</div>
    );
  }

  const GRID_LINES = 5;
  const SEGMENTS = GRID_LINES + 1;

  const positive = shape.filter((f) => f > 0);
  const maxFret = Math.max(...positive, 1);
  const baseFret = maxFret > GRID_LINES ? Math.min(...positive) : 1;

  return (
    <div className="inline-flex flex-col items-center">
      <div className="text-xs font-medium mb-1">{name}</div>
      <div className="relative w-28 h-32 border rounded-lg bg-white">
        {/* fret wires */}
        {[...Array(GRID_LINES)].map((_, i) => (
          <div key={i} className="absolute left-0 right-0 border-t border-gray-300" style={{ top: `${(i + 1) * (100 / SEGMENTS)}%` }} />
        ))}
        {/* vertical strings: 6 -> 1 (left -> right) */}
        {[...Array(6)].map((_, s) => (
          <div key={s} className="absolute top-0 bottom-0 border-l border-gray-300" style={{ left: `${(s + 1) * (100 / 7)}%` }} />
        ))}
        {/* dots ON fret wires */}
        {shape.map((fret, sIdx) => {
          if (fret < 0) {
            return (
              <div key={sIdx} className="absolute text-[10px] text-gray-500" style={{ left: `${(sIdx + 1) * (100 / 7)}%`, top: "-10%", transform: "translateX(-50%)" }}>×</div>
            );
          }
          if (fret === 0) {
            return (
              <div key={sIdx} className="absolute text-[10px] text-gray-500" style={{ left: `${(sIdx + 1) * (100 / 7)}%`, top: "-10%", transform: "translateX(-50%)" }}>○</div>
            );
          }
          const rel = Math.max(1, Math.min(GRID_LINES, fret - baseFret + 1));
          const y = rel * (100 / SEGMENTS);
          return (
            <div key={sIdx} className="absolute w-3 h-3 rounded-full bg-black border border-white/70" style={{ left: `${(sIdx + 1) * (100 / 7)}%`, top: `${y}%`, transform: "translate(-50%, -50%)" }} />
          );
        })}
        {baseFret > 1 && (
          <div className="absolute right-1 top-1 text-[10px] bg-black text-white px-1 rounded">{baseFret}fr</div>
        )}
      </div>
    </div>
  );
}

// --- Lightweight in-app tests for parser
function runParserTests(): TestResult[] {
  const cases: TestCase[] = [
    { name: "Colon beats", input: "Am:2 F:2 C:2 G:2", expectedNames: ["Am", "F", "C", "G"], expectedBeats: [2, 2, 2, 2] },
    { name: "Default beats", input: "C G Am F", expectedNames: ["C", "G", "Am", "F"], expectedBeats: [4, 4, 4, 4] },
    { name: "Barline '|' ignored", input: "C | G | Am F", expectedNames: ["C", "G", "Am", "F"], expectedBeats: [4, 4, 4, 4] },
    { name: "Slash chord preserved", input: "C/G Am", expectedNames: ["C/G", "Am"], expectedBeats: [4, 4] },
    { name: "Edge beats clamped & fallback", input: "Em:0 D:-1 C:abc", expectedNames: ["Em", "D", "C"], expectedBeats: [1, 1, 4] },
    { name: "Empty input", input: "   \n\t ", expectedNames: [], expectedBeats: [] },
  ];

  const results: TestResult[] = cases.map((c) => {
    const out = parseProgression(c.input);
    const names = out.map((t) => t.name);
    const beats = out.map((t) => t.beats);
    const namesOk = JSON.stringify(names) === JSON.stringify(c.expectedNames);
    const beatsOk = JSON.stringify(beats) === JSON.stringify(c.expectedBeats);
    const pass = namesOk && beatsOk;
    const details = pass ? "OK" : `Got names=${JSON.stringify(names)} beats=${JSON.stringify(beats)}`;
    // eslint-disable-next-line no-console
    console.assert(pass, `Test failed: ${c.name} -> ${details}`);
    return { case: c, pass, details };
  });

  return results;
}

export default function ChordRisePrototype() {
  const [bpm, setBpm] = useState(90);
  const [input, setInput] = useState("Am:2 F:2 C:2 G:2");
  const [isPlaying, setIsPlaying] = useState(false);
  const [showShapes, setShowShapes] = useState(true);
  const [showTests, setShowTests] = useState(false);
  const [testResults, setTestResults] = useState<TestResult[] | null>(null);
  const [spawned, setSpawned] = useState<Array<{ id: string; name: string; travel: number; markerAtBottomPx: number; durationSec: number }>>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [cueIdx, setCueIdx] = useState(0); // индекс аккорда, который показываем в мини‑аппликатуре ДО момента игры

  // Metronome state
  const [metroEnabled, setMetroEnabled] = useState(true);
  const [metroVol, setMetroVol] = useState(0.3); // 0..1
  const [metroBeatsPerBar, setMetroBeatsPerBar] = useState(4);
  const [metroBeatCounter, setMetroBeatCounter] = useState(0); // for visual pulse

  const parsed = useMemo(() => parseProgression(input), [input]);
  const beatMs = useMemo(() => 60_000 / Math.max(30, Math.min(240, bpm)), [bpm]);

  // frame & spawn/marker geometry
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [frameH, setFrameH] = useState<number>(640);
  const BOTTOM_SPAWN_PX = 112; // ~96px (bottom HUD) + small margin
  const BUBBLE_EST_HEIGHT = 72; // banner height (без точек)
  const RISE_DURATION_SEC = 8; // total banner travel duration
  const MARKER_RATIO = 0.62; // подняли линию игры выше

  // timers for auto-removal & cue switch
  const removalTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const cueTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  function clearAllTimers() {
    if (nextTimeoutRef.current) clearTimeout(nextTimeoutRef.current);
    removalTimersRef.current.forEach((t) => clearTimeout(t));
    cueTimersRef.current.forEach((t) => clearTimeout(t));
    removalTimersRef.current = [];
    cueTimersRef.current = [];
  }

  // observe frame size to keep geometry correct
  useEffect(() => {
    function recalc() {
      setFrameH(frameRef.current?.clientHeight ?? 640);
    }
    recalc();
    const ro = new ResizeObserver(() => recalc());
    if (frameRef.current) ro.observe(frameRef.current);
    window.addEventListener("resize", recalc);
    return () => { window.removeEventListener("resize", recalc); ro.disconnect(); };
  }, []);

  // schedule next chord spawns according to beats per token
  const nextTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // reset when progression changes
    setSpawned([]);
    setCurrentIdx(0);
    setCueIdx(0); // показать первую аппликатуру и держать до момента игры
    clearAllTimers();
  }, [input]);

  useEffect(() => {
    if (!isPlaying || parsed.length === 0) return;

    function scheduleNext(idx: number) {
      const token = parsed[idx % parsed.length];

      // measure frame height and compute travel distance so banner goes from bottom to top
      const h = frameRef.current?.clientHeight ?? frameH;
      const travel = Math.max(0, h - BOTTOM_SPAWN_PX - BUBBLE_EST_HEIGHT);
      const markerBottomPx = Math.round(h * MARKER_RATIO);
      const markerAtBottomPx = Math.max(0, markerBottomPx - BOTTOM_SPAWN_PX);

      // spawn visual banner
      const id = uid();
      const tMarkerFrac = travel > 0 ? Math.min(1, markerAtBottomPx / travel) : 0.5;
      const secPerBeat = beatMs / 1000; // seconds per beat
      const chordSec = Math.max(0.1, token.beats * secPerBeat);
      const durationSec = Math.max(0.25, chordSec / Math.max(0.05, tMarkerFrac));
      setSpawned((s) => [...s, { id, name: token.name, travel, markerAtBottomPx, durationSec }]);
      const crossMs = tMarkerFrac * durationSec * 1000;
      const cueTimerId = setTimeout(() => {
        setCueIdx((idx + 1) % Math.max(parsed.length, 1));
      }, crossMs);
      cueTimersRef.current.push(cueTimerId);

      // schedule removal: 2s AFTER crossing the play line
      const removeTimerId = setTimeout(() => {
        setSpawned((s) => s.filter((x) => x.id !== id));
      }, crossMs + 2000);
      removalTimersRef.current.push(removeTimerId);

      setCurrentIdx(idx);
      const waitMs = token.beats * beatMs;
      nextTimeoutRef.current = setTimeout(() => scheduleNext(idx + 1), waitMs);
    }

    scheduleNext(currentIdx);

    return () => {
      clearAllTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, beatMs, parsed.length, frameH, MARKER_RATIO]);

  // Periodic safety cleanup for runaway banners
  useInterval(() => {
    setSpawned((s) => (s.length > 20 ? s.slice(-20) : s));
  }, 2000);

  const cueName = parsed.length ? parsed[cueIdx % parsed.length].name : "";

  // Test panel
  const runTests = () => {
    const results = runParserTests();
    setTestResults(results);
    setShowTests(true);
  };

  // Marker position in pixels for rendering
  const markerBottomPx = Math.round(frameH * MARKER_RATIO);

  const applyPreset = (p: Preset) => {
    setInput(p.progression);
    setBpm(p.bpm);
    // мягкий рестарт визуала
    setSpawned([]);
    setCurrentIdx(0);
    setCueIdx(0);
  };

  // group presets by group field
  const groups = PRESETS.reduce<Record<string, Preset[]>>((acc, p) => {
    const g = p.group || "Прочее";
    (acc[g] ||= []).push(p);
    return acc;
  }, {});

  // --- METRONOME (WebAudio scheduler with lookahead)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const metroGainRef = useRef<GainNode | null>(null);
  const metroTimerRef = useRef<number | null>(null);
  const metroUITimersRef = useRef<number[]>([]);
  const nextBeatTimeRef = useRef<number>(0); // in AudioContext time (seconds)
  const beatIndexRef = useRef<number>(0);

  function initAudio() {
    if (!audioCtxRef.current) {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      audioCtxRef.current = ctx;
      const g = ctx.createGain();
      g.gain.value = metroVol;
      g.connect(ctx.destination);
      metroGainRef.current = g;
    }
    // resume if suspended (autoplay policy)
    if (audioCtxRef.current.state === "suspended") {
      audioCtxRef.current.resume();
    }
  }

  function scheduleClick(time: number, accent: boolean) {
    const ctx = audioCtxRef.current!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();

    osc.type = "square"; // короткий щелчок
    osc.frequency.setValueAtTime(accent ? 1700 : 1100, time);

    // envelope
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(accent ? 0.9 : 0.6, time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.06);

    osc.connect(g);
    g.connect(metroGainRef.current!);

    osc.start(time);
    osc.stop(time + 0.07);
  }

  function clearMetroTimers() {
    if (metroTimerRef.current) {
      clearInterval(metroTimerRef.current);
      metroTimerRef.current = null;
    }
    metroUITimersRef.current.forEach((id) => clearTimeout(id));
    metroUITimersRef.current = [];
  }

  useEffect(() => {
    // keep output volume in sync
    if (metroGainRef.current) metroGainRef.current.gain.value = Math.max(0, Math.min(1, metroVol));
  }, [metroVol]);

  useEffect(() => {
    // Start/stop scheduler depending on flags
    const shouldRun = metroEnabled && isPlaying;
    if (!shouldRun) {
      clearMetroTimers();
      return;
    }

    initAudio();
    const ctx = audioCtxRef.current!;
    const lookaheadMs = 25; // scheduler tick
    const scheduleAheadSec = 0.1; // window

    // (re)align next beat to near-future
    nextBeatTimeRef.current = ctx.currentTime + 0.1;
    beatIndexRef.current = 0;

    const tick = () => {
      const beatDur = 60 / Math.max(30, Math.min(240, bpm));
      while (nextBeatTimeRef.current < ctx.currentTime + scheduleAheadSec) {
        const isAccent = (beatIndexRef.current % Math.max(1, metroBeatsPerBar)) === 0;
        scheduleClick(nextBeatTimeRef.current, isAccent);
        // UI pulse timed with audio
        const delayMs = Math.max(0, (nextBeatTimeRef.current - ctx.currentTime) * 1000);
        const uiId = window.setTimeout(() => setMetroBeatCounter((v) => v + 1), delayMs);
        metroUITimersRef.current.push(uiId);

        nextBeatTimeRef.current += beatDur;
        beatIndexRef.current += 1;
      }
    };

    tick();
    metroTimerRef.current = window.setInterval(tick, lookaheadMs);

    return () => {
      clearMetroTimers();
    };
  }, [metroEnabled, isPlaying, bpm, metroBeatsPerBar]);

  const isAccent = (metroBeatCounter % Math.max(1, metroBeatsPerBar)) === 0;

  return (
    <div className="w-full min-h-[100svh] bg-gradient-to-b from-zinc-900 via-zinc-800 to-zinc-900 text-zinc-100 p-4 flex flex-col items-center">
      <div className="mb-4 flex items-center gap-2">
        <Music4 className="w-5 h-5" />
        <div className="text-lg font-semibold">Vertical Tabs • Chord Rise (Prototype)</div>
        <Sparkles className="w-4 h-4 opacity-70" />
      </div>

      {/* Phone frame */}
      <div ref={frameRef} className="relative w-full max-w-sm aspect-[9/19.5] rounded-[2.2rem] border border-white/10 shadow-2xl overflow-hidden bg-zinc-900">
        {/* lane background with VERTICAL strings: 6 (left) -> 1 (right) */}
        <div className="absolute inset-0">
          <div className="absolute inset-0 bg-gradient-to-t from-zinc-900/80 via-zinc-800/40 to-zinc-900/80" />
          <div className="absolute top-6 bottom-6 inset-x-2">
            {[...Array(6)].map((_, i) => (
              <div
                key={i}
                className="absolute top-0 bottom-0 w-px"
                style={{ left: `${(i + 1) * (100 / 7)}%`, background: "linear-gradient(0deg, rgba(255,255,255,0.25), rgba(255,255,255,0.45), rgba(255,255,255,0.25))" }}
              />
            ))}
          </div>
          {/* NOW marker — поднята выше */}
          <div className="absolute left-2 right-2" style={{ bottom: markerBottomPx }}>
            <div className="h-0.5 bg-emerald-400/80" />
            <div className="text-[10px] text-emerald-300/80 mt-1">Сыграй здесь</div>
          </div>
        </div>

        {/* chord banners rising (full width, desaturate on crossing, auto-remove after 2s) */}
        <div className="absolute inset-0">
          <AnimatePresence initial={false}>
            {spawned.map((s) => (
              <ChordBanner
                key={s.id}
                name={s.name}
                travel={s.travel}
                markerAtBottomPx={s.markerAtBottomPx}
                bottomPx={BOTTOM_SPAWN_PX}
                durationSec={s.durationSec}
              />
            ))}
          </AnimatePresence>
        </div>

        {/* Mini апликатура — низ справа (держим ДО момента игры, затем переключаем) */}
        <div className="absolute bottom-24 right-2 z-20 pointer-events-none">
          <div className="bg-black/40 backdrop-blur rounded-lg p-1.5 border border-white/10">
            <MiniAplikatura name={cueName} />
          </div>
        </div>

        {/* bottom HUD */}
        <div className="absolute left-0 right-0 bottom-0 p-3">
          <Card className="bg-white/90 backdrop-blur border-white/30">
            <CardContent className="p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {/* Metronome pulse */}
                <div
                  key={metroBeatCounter}
                  className="w-3.5 h-3.5 rounded-full border"
                  style={{
                    background: isAccent ? "#34d399" : "#a3a3a3",
                    borderColor: isAccent ? "#10b981" : "#737373",
                    boxShadow: isAccent ? "0 0 0 6px rgba(16,185,129,0.15)" : "0 0 0 4px rgba(115,115,115,0.12)",
                    transform: "scale(1.0)",
                    transition: "box-shadow 80ms ease, background 80ms ease, border-color 80ms ease",
                  }}
                  title="Метроном"
                />
                <div className="text-xs text-zinc-600">Текущий</div>
                <div className="text-xl font-bold">{cueName || "—"}</div>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant={isPlaying ? "secondary" : "default"} onClick={() => setIsPlaying((p) => !p)}>
                  {isPlaying ? (
                    <div className="flex items-center gap-1"><Pause className="w-4 h-4" /> Пауза</div>
                  ) : (
                    <div className="flex items-center gap-1"><Play className="w-4 h-4" /> Пуск</div>
                  )}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => { setSpawned([]); setCurrentIdx(0); setCueIdx(0); clearAllTimers(); }}>
                  <RotateCcw className="w-4 h-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Controls */}
      <div className="mt-4 w-full max-w-3xl grid grid-cols-1 md:grid-cols-3 gap-3">
        <Card className="bg-zinc-800/60 border-white/10 md:col-span-1">
          <CardContent className="p-4 space-y-3">
            <div className="text-sm font-medium">Темп: {bpm} BPM</div>
            <Slider value={[bpm]} min={40} max={200} step={1} onValueChange={(v) => setBpm(v[0] ?? 90)} />
            <div className="text-xs text-zinc-400">Линия «Сыграй здесь» поднята выше. Плашка показывает только название аккорда. После пересечения линии баннер исчезает через 2 секунды. Мини‑аппликатура держится до момента игры и переключается сразу после.</div>
          </CardContent>
        </Card>

        <Card className="bg-zinc-800/60 border-white/10 md:col-span-2">
          <CardContent className="p-4 space-y-2">
            <div className="text-sm font-medium">Прогрессия (формат: Am:2 F:2 C:2 G:2)</div>
            <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Am:2 F:2 C:2 G:2" />
            <div className="text-[11px] text-zinc-400">Барлайн «|» можно ставить для читабельности — я его игнорирую. Слэш-аккорды (напр., C/G) **сохраняю**.</div>
          </CardContent>
        </Card>

        {/* Metronome controls */}
        <Card className="md:col-span-3 bg-zinc-800/60 border-white/10">
          <CardContent className="p-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
            <div className="flex items-center gap-3">
              <Switch checked={metroEnabled} onCheckedChange={setMetroEnabled} id="metro" />
              <label htmlFor="metro" className="text-sm">Метроном (синхронизация по BPM)</label>
            </div>
            <div className="space-y-1">
              <div className="text-xs text-zinc-400">Громкость: {Math.round(metroVol * 100)}%</div>
              <Slider value={[metroVol]} min={0} max={1} step={0.01} onValueChange={(v) => setMetroVol(v[0] ?? 0.3)} />
            </div>
            <div className="flex items-center gap-3">
              <div className="text-sm">Долей в такте:</div>
              <Input
                type="number"
                className="w-20"
                value={metroBeatsPerBar}
                onChange={(e) => setMetroBeatsPerBar(() => {
                  const n = parseInt(e.target.value || "4", 10);
                  return Math.min(12, Math.max(1, isNaN(n) ? 4 : n));
                })}
              />
            </div>
          </CardContent>
        </Card>

        {/* Presets */}
        <Card className="md:col-span-3 bg-zinc-800/60 border-white/10">
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center gap-2 mb-1"><ListMusic className="w-4 h-4" /><div className="text-sm font-medium">Пресеты (песни/секции)</div></div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {Object.entries(groups).map(([group, list]) => (
                <div key={group} className="space-y-2">
                  <div className="text-xs uppercase tracking-wide text-zinc-400">{group}</div>
                  <div className="flex flex-col gap-2">
                    {list.map((p) => (
                      <Button key={p.id} size="sm" variant="secondary" className="justify-between"
                        onClick={() => applyPreset(p)}
                        title={`${p.progression}`}
                      >
                        <span className="truncate mr-2">{p.title}</span>
                        <span className="text-[10px] opacity-80">{p.bpm} BPM</span>
                      </Button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="md:col-span-3 bg-zinc-800/60 border-white/10">
          <CardContent className="p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Beaker className="w-4 h-4" />
              <div className="text-sm font-medium">Тесты парсера</div>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={runTests}>Запустить тесты</Button>
              <Switch checked={showTests} onCheckedChange={setShowTests} id="showtests" />
              <label htmlFor="showtests" className="text-sm">Показывать результаты</label>
            </div>
          </CardContent>
        </Card>

        {showShapes && (
          <Card className="md:col-span-3 bg-zinc-800/60 border-white/10">
            <CardContent className="p-4">
              <div className="text-sm font-medium mb-3">Схемы (текущий и следующий)</div>
              <div className="flex flex-wrap gap-6 items-start">
                {parsed.slice(cueIdx % Math.max(parsed.length, 1), (cueIdx % Math.max(parsed.length, 1)) + 2).map((t, i) => (
                  <div key={i} className="flex flex-col items-center">
                    <ChordDiagram name={t.name} />
                    <div className="mt-2 text-xs text-zinc-400">{i === 0 ? "Текущий" : "Далее"}</div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {showTests && (
          <Card className="md:col-span-3 bg-zinc-800/60 border-white/10">
            <CardContent className="p-4">
              <div className="text-sm font-medium mb-3">Результаты тестов</div>
              <div className="text-xs text-zinc-300">
                {(testResults ?? []).length === 0 && <div>Ещё не запускали.</div>}
                {(testResults ?? []).map((r, idx) => (
                  <div key={idx} className="flex items-center justify-between py-1 border-b border-white/10">
                    <div>
                      <div className="font-mono">{r.case.name}</div>
                      <div className="opacity-70">input: <span className="font-mono">{r.case.input}</span></div>
                    </div>
                    <div className={r.pass ? "text-emerald-400" : "text-red-400"}>
                      {r.pass ? "PASS" : `FAIL: ${r.details}`}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      <div className="mt-4 text-[11px] text-zinc-400 text-center max-w-xl">
        Линия игры поднята. Плашки — только название, без точек. Внизу справа — компактная аппликатура (кружки строго на порожках). Она держится до момента игры текущего аккорда и переключается сразу после. Отplayed баннер исчезает через 2 секунды после пересечения линии. В пресетах можно быстро переключать секции «Восьмиклассницы» и типовые прогрессии. Добавлен метроном (WebAudio) с акцентом первой доли, регулировкой громкости и числом долей в такте.
      </div>
    </div>
  );
}
