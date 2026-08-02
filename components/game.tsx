"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { Terminal, useTerminal } from "@wterm/react";
import type { WTerm } from "@wterm/dom";
import "@wterm/react/css";
import {
  LESSONS,
  TOTAL_XP,
  matchesChain,
  type HerdrAgent,
  type HerdrSnapshot,
  type Lesson,
} from "@/lib/lessons";
import { BOOT_STEPS, LANDING, BOOTING, BADGES, ENDED } from "@/lib/copy";
import { isTerminalLocked, terminalRedrawMessages } from "@/lib/game-state";
import { stageLesson, fetchAgents, fetchSnapshot } from "@/lib/stage";

type Phase = "landing" | "booting" | "playing" | "ended";

type SandboxInfo = { sandboxName: string; url: string; cold: boolean };

export default function Game() {
  const [phase, setPhase] = useState<Phase>("landing");
  const [bootStep, setBootStep] = useState(0);
  const [bootError, setBootError] = useState<string | null>(null);
  const [sandbox, setSandbox] = useState<SandboxInfo | null>(null);

  const [lessonIdx, setLessonIdx] = useState(0);
  const [passedIds, setPassedIds] = useState<Set<string>>(new Set());
  const [xp, setXp] = useState(0);
  const [status, setStatus] = useState<"active" | "passed">("active");
  const [showHint, setShowHint] = useState(false);
  const [connected, setConnected] = useState(false);
  const [terminalPainted, setTerminalPainted] = useState(false);
  const [staging, setStaging] = useState(false);
  const [stagingError, setStagingError] = useState<string | null>(null);
  const [stageAttempt, setStageAttempt] = useState(0);

  const { ref, write } = useTerminal();
  const wsRef = useRef<WebSocket | null>(null);
  const wtRef = useRef<WTerm | null>(null);
  const dimsRef = useRef<{ cols: number; rows: number } | null>(null);
  const inputBufRef = useRef("");
  const baselineRef = useRef<HerdrSnapshot | null>(null);
  const agentBaselineRef = useRef<HerdrAgent[] | null>(null);
  const lessonIdxRef = useRef(0);
  const statusRef = useRef<"active" | "passed">("active");
  const sandboxRef = useRef<SandboxInfo | null>(null);
  const phaseRef = useRef<Phase>("landing");

  const passedRef = useRef<Set<string>>(passedIds);
  const stagingRef = useRef(false);
  const stagingErrorRef = useRef<string | null>(null);
  const terminalPaintedRef = useRef(false);

  useEffect(() => {
    lessonIdxRef.current = lessonIdx;
    statusRef.current = status;
    sandboxRef.current = sandbox;
    phaseRef.current = phase;
    passedRef.current = passedIds;
    stagingRef.current = staging;
    stagingErrorRef.current = stagingError;
    terminalPaintedRef.current = terminalPainted;
  }, [lessonIdx, status, sandbox, phase, passedIds, staging, stagingError, terminalPainted]);

  const lesson: Lesson | undefined = LESSONS[lessonIdx];

  const startStaging = useCallback(() => {
    stagingRef.current = true;
    stagingErrorRef.current = null;
    terminalPaintedRef.current = false;
    setStagingError(null);
    setTerminalPainted(false);
    setStaging(true);
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest(".wterm")) {
      active.blur();
    }
  }, []);

  // ── boot ──────────────────────────────────────────────────────────────────
  const boot = useCallback(async () => {
    setPhase("booting");
    setBootError(null);
    setBootStep(0);
    const stepTimer = setInterval(
      () => setBootStep((s) => Math.min(s + 1, BOOT_STEPS.length - 1)),
      9000
    );
    try {
      const res = await fetch("/api/sandbox", { method: "POST" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `boot failed (${res.status})`);
      clearInterval(stepTimer);
      setBootStep(BOOT_STEPS.length - 1);
      startStaging();
      setSandbox(body as SandboxInfo);
      setPhase("playing");
    } catch (err) {
      clearInterval(stepTimer);
      setBootError(err instanceof Error ? err.message : String(err));
    }
  }, [startStaging]);

  // stop sandbox on tab close (best effort)
  useEffect(() => {
    const onUnload = () => {
      const sb = sandboxRef.current;
      if (sb) {
        navigator.sendBeacon(
          "/api/sandbox/stop",
          new Blob([JSON.stringify({ sandboxName: sb.sandboxName })], {
            type: "application/json",
          })
        );
      }
    };
    window.addEventListener("pagehide", onUnload);
    return () => window.removeEventListener("pagehide", onUnload);
  }, []);

  // ── lesson pass/advance ──────────────────────────────────────────────────
  const passLesson = useCallback((idx: number) => {
    const l = LESSONS[idx];
    if (!l || statusRef.current === "passed") return;
    const alreadyPassed = passedRef.current.has(l.id);
    setStatus("passed");
    setPassedIds((prev) => {
      if (prev.has(l.id)) return prev;
      const next = new Set(prev);
      next.add(l.id);
      return next;
    });
    if (!alreadyPassed) setXp((x) => x + l.xp);
    // The final lesson ends the course; every other lesson waits for the
    // player to press Enter — no auto-advance.
    if (idx >= LESSONS.length - 1) {
      setTimeout(() => setPhase("ended"), 1600);
    }
  }, []);

  /** Move to the next lesson (called from the Enter key or the Next button). */
  const advance = useCallback(() => {
    const idx = lessonIdxRef.current;
    if (idx >= LESSONS.length - 1) {
      setPhase("ended");
      return;
    }
    startStaging();
    setLessonIdx(idx + 1);
    setStatus("active");
    setShowHint(false);
    inputBufRef.current = "";
    baselineRef.current = null;
    agentBaselineRef.current = null;
  }, [startStaging]);

  const skipLesson = advance;

  // After a lesson is passed, Enter (or Space / → / N) advances. Captured at
  // the window level so the keystroke never reaches the terminal.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phaseRef.current !== "playing" || statusRef.current !== "passed") return;
      if (lessonIdxRef.current >= LESSONS.length - 1) return; // course end handles itself
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowRight" || e.key.toLowerCase() === "n") {
        e.preventDefault();
        e.stopPropagation();
        advance();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [advance]);

  /** Sidebar navigation: jump straight to any lesson. */
  const jumpToLesson = useCallback((idx: number) => {
    if (idx < 0 || idx >= LESSONS.length || idx === lessonIdxRef.current) return;
    startStaging();
    setLessonIdx(idx);
    setStatus("active");
    setShowHint(false);
    inputBufRef.current = "";
    baselineRef.current = null;
    agentBaselineRef.current = null;
  }, [startStaging]);

  // Stage the lesson's starting state (e.g. open multiple panes before Zoom
  // or Resize), then capture the baseline snapshot the checks compare against.
  useEffect(() => {
    if (phase !== "playing" || !sandbox || !lesson) return;
    let cancelled = false;
    (async () => {
      try {
        const base = await stageLesson(sandbox.url, lesson.setup);
        const agents = lesson.check.type === "agent" ? await fetchAgents(sandbox.url) : null;
        if (cancelled) return;
        baselineRef.current = base;
        agentBaselineRef.current = agents;
        inputBufRef.current = "";
        stagingErrorRef.current = null;
        setStagingError(null);
      } catch (err) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : String(err);
        stagingErrorRef.current = message;
        setStagingError(message);
      } finally {
        if (!cancelled) {
          stagingRef.current = false;
          setStaging(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, sandbox, lessonIdx, stageAttempt]);

  // Poll live herdr or agent state for exercises that require runtime proof.
  useEffect(() => {
    if (phase !== "playing" || !sandbox || !lesson) return;
    if (lesson.check.type !== "state" && lesson.check.type !== "agent") return;
    if (status !== "active" || staging || stagingError) return;

    let cancelled = false;
    const timer = setInterval(async () => {
      if (
        cancelled ||
        statusRef.current !== "active" ||
        stagingRef.current ||
        stagingErrorRef.current
      ) return;
      const check = LESSONS[lessonIdxRef.current]?.check;
      if (check?.type === "agent") {
        const agents = await fetchAgents(sandbox.url);
        if (!cancelled && agents && check.pass(agents, agentBaselineRef.current)) {
          passLesson(lessonIdxRef.current);
        }
        return;
      }
      const snap = await fetchSnapshot(sandbox.url);
      if (cancelled || !snap) return;
      if (!baselineRef.current) {
        baselineRef.current = snap;
        return;
      }
      if (check?.type === "state" && check.pass(snap, baselineRef.current)) {
        passLesson(lessonIdxRef.current);
      }
    }, 1500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [phase, sandbox, lessonIdx, status, staging, stagingError, lesson, passLesson]);

  // Unlocking can coincide with wterm's initial render or auto-resize. Nudge the
  // real PTY after the overlay is gone so Herdr repaints visible terminal rows.
  useEffect(() => {
    if (phase !== "playing" || staging || stagingError || !connected) return;
    const frame = requestAnimationFrame(() => {
      const ws = wsRef.current;
      const wt = wtRef.current;
      if (!wt || ws?.readyState !== WebSocket.OPEN) return;
      const rows = wt.element.querySelectorAll(".term-row");
      const hasVisibleText = Array.from(rows).some(
        (row) => (row.textContent ?? "").trim().length > 0
      );
      if (hasVisibleText && !terminalPaintedRef.current) {
        terminalPaintedRef.current = true;
        setTerminalPainted(true);
      }
      const dims = dimsRef.current ?? { cols: wt.cols, rows: wt.rows };
      for (const message of terminalRedrawMessages(dims)) ws.send(message);
    });
    return () => cancelAnimationFrame(frame);
  }, [phase, lessonIdx, staging, stagingError, connected]);

  // ── terminal wiring ──────────────────────────────────────────────────────
  const connectWs = useCallback(
    (wt: WTerm) => {
      const sb = sandboxRef.current;
      if (!sb) return;
      terminalPaintedRef.current = false;
      setTerminalPainted(false);
      const wsUrl = sb.url.replace(/^https:/, "wss:").replace(/^http:/, "ws:") + "/term";
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      ws.onopen = () => {
        setConnected(true);
        const d = dimsRef.current ?? { cols: wt.cols, rows: wt.rows };
        ws.send(`\x1b[RESIZE:${d.cols};${d.rows}]`);
        // Re-sync once the auto-resize has measured the real container —
        // guarantees herdr redraws at the true grid size.
        setTimeout(() => {
          const d2 = dimsRef.current;
          if (ws.readyState === WebSocket.OPEN && d2) {
            for (const message of terminalRedrawMessages(d2)) ws.send(message);
          }
        }, 800);
      };
      ws.onmessage = (event: MessageEvent) => {
        const data = typeof event.data === "string" ? event.data : "";
        write(data);
        if (data && !stagingRef.current && !terminalPaintedRef.current) {
          const waitForVisibleRows = (attempt: number) => {
            requestAnimationFrame(() => {
              if (stagingRef.current || wsRef.current !== ws || terminalPaintedRef.current) return;
              const rows = wtRef.current?.element.querySelectorAll(".term-row");
              const hasVisibleText =
                !!rows && Array.from(rows).some((row) => (row.textContent ?? "").trim().length > 0);
              if (hasVisibleText) {
                terminalPaintedRef.current = true;
                setTerminalPainted(true);
              } else if (attempt < 120) {
                setTimeout(() => waitForVisibleRows(attempt + 1), 16);
              }
            });
          };
          waitForVisibleRows(0);
        }
      };
      ws.onclose = () => {
        terminalPaintedRef.current = false;
        setTerminalPainted(false);
        setConnected(false);
        wsRef.current = null;
        const l = LESSONS[lessonIdxRef.current];
        if (
          phaseRef.current === "playing" &&
          l?.check.type === "disconnect" &&
          statusRef.current === "active"
        ) {
          passLesson(lessonIdxRef.current);
        } else {
          write("\r\n\x1b[90m[disconnected — press Reconnect above]\x1b[0m\r\n");
        }
      };
    },
    [write, passLesson]
  );

  const handleReady = useCallback(
    (wt: WTerm) => {
      wtRef.current = wt;
      connectWs(wt);
    },
    [connectWs]
  );

  const reconnect = useCallback(() => {
    if (wsRef.current || !wtRef.current) return;
    connectWs(wtRef.current);
  }, [connectWs]);

  const handleData = useCallback(
    (data: string) => {
      if (stagingRef.current || stagingErrorRef.current) return;
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(data);
      }
      // rolling input buffer for key-checked lessons
      inputBufRef.current = (inputBufRef.current + data).slice(-2000);
      const l = LESSONS[lessonIdxRef.current];
      if (phaseRef.current !== "playing" || statusRef.current !== "active" || !l) return;
      const c = l.check;
      const hit =
        (c.type === "keyseq" && c.seqs.some((s) => inputBufRef.current.includes(s))) ||
        ((c.type === "keychain" || c.type === "inputchain") &&
          matchesChain(inputBufRef.current, c.chain));
      if (hit) passLesson(lessonIdxRef.current);
    },
    [passLesson]
  );

  const handleResize = useCallback((cols: number, rows: number) => {
    dimsRef.current = { cols, rows };
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(`\x1b[RESIZE:${cols};${rows}]`);
    }
  }, []);

  // ── screens ──────────────────────────────────────────────────────────────
  if (phase === "landing") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-[#0b0e14] px-6 font-mono text-[#c9d1d9]">
        <Image
          src="/herdr-logo.svg"
          alt="Herdr"
          width={144}
          height={144}
          priority
          className="rounded-3xl shadow-2xl shadow-black/40"
        />
        <div className="text-center">
          <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl">
            learn-<span className="text-emerald-300">herdr</span>
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-[#8b949e]">
            {LANDING.tagline}
          </p>
        </div>
        <button
          onClick={boot}
          className="rounded-lg bg-emerald-400 px-8 py-3 text-lg font-bold text-black transition hover:bg-emerald-300"
        >
          {LANDING.cta}
        </button>
        <p className="text-center text-xs text-[#59616b]">
          {LESSONS.length} guided exercises · {LANDING.bootNote}
        </p>
        <a
          href="https://herdr.dev"
          className="text-xs text-emerald-300 underline underline-offset-4"
          target="_blank"
          rel="noreferrer"
        >
          herdr.dev →
        </a>
      </main>
    );
  }

  if (phase === "booting") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-8 bg-[#0b0e14] px-6 font-mono text-[#c9d1d9]">
        <Image
          src="/herdr-logo.svg"
          alt="Herdr"
          width={96}
          height={96}
          className="animate-pulse rounded-2xl"
        />
        {!bootError ? (
          <div className="flex flex-col gap-3">
            {BOOT_STEPS.map((s, i) => (
              <div key={s} className="flex items-center gap-3 text-sm">
                <span className={i < bootStep ? "text-emerald-300" : i === bootStep ? "animate-pulse text-yellow-300" : "text-[#3d444d]"}>
                  {i < bootStep ? "✓" : i === bootStep ? "◌" : "·"}
                </span>
                <span className={i <= bootStep ? "text-[#c9d1d9]" : "text-[#59616b]"}>{s}</span>
              </div>
            ))}
            <p className="mt-4 text-xs text-[#59616b]">{BOOTING.slowNote}</p>
          </div>
        ) : (
          <div className="flex max-w-lg flex-col items-center gap-4">
            <p className="text-center text-sm text-red-400">
              {BOOTING.failedPrefix} {bootError}
            </p>
            <button onClick={boot} className="rounded-lg bg-emerald-400 px-6 py-2 font-bold text-black hover:bg-emerald-300">
              {BOOTING.retry}
            </button>
          </div>
        )}
      </main>
    );
  }

  if (phase === "ended") {
    const passed = passedIds.size;
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-[#0b0e14] px-6 font-mono text-[#c9d1d9]">
        <Image
          src="/herdr-logo.svg"
          alt="Herdr"
          width={112}
          height={112}
          className="rounded-2xl"
        />
        <h1 className="text-4xl font-bold text-white">{ENDED.title}</h1>
        <p className="text-lg text-[#8b949e]">
          {passed}/{LESSONS.length} lessons · <span className="text-emerald-300">{xp} XP</span> of {TOTAL_XP}
        </p>
        <p className="max-w-lg text-center text-sm leading-relaxed text-[#8b949e]">{ENDED.blurb}</p>
        <code className="rounded-md bg-[#161b22] px-4 py-2 text-emerald-300">{ENDED.installCmd}</code>
        <div className="mt-2 flex gap-4">
          <button
            onClick={() => {
              setLessonIdx(0);
              setPassedIds(new Set());
              setXp(0);
              setStatus("active");
              setSandbox(null);
              boot();
            }}
            className="rounded-lg bg-emerald-400 px-6 py-2 font-bold text-black hover:bg-emerald-300"
          >
            {ENDED.playAgain}
          </button>
          <a
            href="https://herdr.dev"
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-[#30363d] px-6 py-2 font-bold text-[#c9d1d9] hover:border-emerald-300"
          >
            herdr.dev →
          </a>
        </div>
      </main>
    );
  }

  // ── playing ──────────────────────────────────────────────────────────────
  const chapterLessons = new Map<string, Lesson[]>();
  for (const l of LESSONS) {
    const arr = chapterLessons.get(l.chapter) ?? [];
    arr.push(l);
    chapterLessons.set(l.chapter, arr);
  }
  const terminalLocked = isTerminalLocked(staging, stagingError, terminalPainted);
  const terminalLoading = !stagingError && (staging || !terminalPainted);

  return (
    <main
      className="flex h-screen flex-col bg-[#0b0e14] font-mono text-[#c9d1d9]"
      data-sandbox-name={sandbox?.sandboxName}
    >
      {/* header */}
      <header className="flex items-center gap-4 border-b border-[#21262d] px-4 py-2">
        <span className="text-sm font-bold text-white">
          learn-<span className="text-emerald-300">herdr</span>
        </span>
        <span className="text-xs text-[#59616b]">🐑</span>
        <div className="ml-auto flex items-center gap-4">
          <span className="text-xs text-[#8b949e]">
            lesson {Math.min(lessonIdx + 1, LESSONS.length)}/{LESSONS.length}
          </span>
          <div className="h-2 w-40 overflow-hidden rounded-full bg-[#21262d]">
            <div
              className="h-full bg-emerald-400 transition-all duration-500"
              style={{ width: `${(xp / TOTAL_XP) * 100}%` }}
            />
          </div>
          <span className="text-xs font-bold text-emerald-300">{xp} XP</span>
          <span
            className={`rounded px-2 py-0.5 text-[10px] font-bold ${
              connected ? "bg-emerald-900/60 text-emerald-300" : "bg-red-900/60 text-red-300"
            }`}
          >
            {connected ? BADGES.live : BADGES.offline}
          </span>
          {!connected && (
            <button
              onClick={reconnect}
              className="rounded bg-emerald-400 px-2 py-0.5 text-[10px] font-bold text-black hover:bg-emerald-300"
            >
              {BADGES.reconnect}
            </button>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* lesson rail */}
        <aside className="hidden w-60 shrink-0 overflow-y-auto border-r border-[#21262d] px-3 py-3 lg:block">
          {[...chapterLessons.entries()].map(([chapter, ls]) => (
            <div key={chapter} className="mb-4">
              <div className="mb-1 text-[10px] font-bold uppercase tracking-widest text-[#59616b]">
                {chapter}
              </div>
              {ls.map((l) => {
                const idx = LESSONS.indexOf(l);
                const done = passedIds.has(l.id);
                const current = idx === lessonIdx;
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => jumpToLesson(idx)}
                    title={`Jump to “${l.title}”`}
                    className={`flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors ${
                      current
                        ? "bg-emerald-900/40 text-emerald-200"
                        : done
                          ? "text-[#8b949e] hover:bg-[#161b22] hover:text-emerald-200"
                          : "text-[#59616b] hover:bg-[#161b22] hover:text-[#c9d1d9]"
                    }`}
                  >
                    <span>{done ? "✓" : current ? "▸" : "·"}</span>
                    <span className="truncate">{l.title}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </aside>

        {/* main column */}
        <section className="flex min-w-0 flex-1 flex-col">
          {/* instruction card */}
          {lesson && (
            <div
              className={`border-b px-5 py-3 transition-colors ${
                status === "passed"
                  ? "border-emerald-700 bg-emerald-950/40"
                  : "border-[#21262d] bg-[#0d1117]"
              }`}
            >
              <div className="flex items-start gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-[#59616b]">
                      {lesson.chapter}
                    </span>
                    <h2 className="text-sm font-bold text-white">{lesson.title}</h2>
                    {staging && status === "active" && (
                      <span className="animate-pulse text-xs text-yellow-200">
                        🐑 setting the stage…
                      </span>
                    )}
                    {status === "passed" && (
                      <span className="text-sm font-bold text-emerald-300">✓ +{lesson.xp} XP</span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#8b949e]">{lesson.story}</p>
                  {stagingError && status === "active" && (
                    <div className="mt-2 flex items-center gap-3 rounded border border-red-800 bg-red-950/50 px-3 py-2 text-xs text-red-200">
                      <span>Could not prepare this lesson: {stagingError}</span>
                      <button
                        type="button"
                        onClick={() => {
                          startStaging();
                          setStageAttempt((attempt) => attempt + 1);
                        }}
                        className="ml-auto rounded bg-red-200 px-2 py-1 font-bold text-red-950 hover:bg-white"
                      >
                        Retry setup
                      </button>
                    </div>
                  )}
                  <p className="mt-2 text-sm leading-relaxed text-[#c9d1d9]">
                    <span className="font-bold text-yellow-300">▶ </span>
                    {lesson.task}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {lesson.keys.map((k, i) => (
                      <kbd
                        key={i}
                        className="rounded border border-[#30363d] bg-[#161b22] px-2 py-0.5 text-xs text-emerald-200"
                      >
                        {k}
                      </kbd>
                    ))}
                    {lesson.hint && (
                      <button
                        onClick={() => setShowHint((h) => !h)}
                        className="text-xs text-[#59616b] underline hover:text-[#8b949e]"
                      >
                        {showHint ? "hide hint" : "hint?"}
                      </button>
                    )}
                    <button
                      onClick={skipLesson}
                      className="ml-auto text-xs text-[#59616b] underline hover:text-[#8b949e]"
                    >
                      skip →
                    </button>
                  </div>
                  {showHint && lesson.hint && (
                    <p className="mt-2 text-xs italic text-yellow-200/80">💡 {lesson.hint}</p>
                  )}
                  {status === "passed" && lessonIdx < LESSONS.length - 1 && (
                    <div className="mt-3 flex items-center gap-3 rounded-md border border-emerald-700 bg-emerald-950/60 px-3 py-2">
                      <span className="text-sm text-emerald-200">
                        Nailed it! Press{" "}
                        <kbd className="rounded border border-emerald-600 bg-[#0b0e14] px-1.5 py-0.5 text-xs font-bold text-emerald-300">
                          Enter
                        </kbd>{" "}
                        for the next lesson
                      </span>
                      <button
                        onClick={advance}
                        className="ml-auto rounded bg-emerald-400 px-3 py-1 text-xs font-bold text-black hover:bg-emerald-300"
                      >
                        Next →
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* terminal */}
          <div
            className="relative min-h-0 flex-1 bg-black p-1"
            data-terminal-state={stagingError ? "error" : terminalLoading ? "loading" : "ready"}
            aria-busy={terminalLoading}
          >
            {terminalLocked && (
              <div
                className="absolute inset-1 z-20 flex items-center justify-center bg-[#080b10]/90 backdrop-blur-[2px]"
                role={stagingError ? "alert" : "status"}
                aria-live="polite"
              >
                <div className="flex max-w-md flex-col items-center gap-3 rounded-lg border border-[#30363d] bg-[#0d1117] px-8 py-6 text-center shadow-2xl">
                  {terminalLoading ? (
                    <>
                      <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#30363d] border-t-emerald-300" />
                      <div>
                        <p className="text-sm font-bold text-white">
                          {staging
                            ? `Preparing ${lesson?.title ?? "the next exercise"}…`
                            : "Opening the terminal…"}
                        </p>
                        <p className="mt-1 text-xs text-[#8b949e]">
                          Input stays paused until the terminal is visibly ready.
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="text-xl text-red-300">!</span>
                      <div>
                        <p className="text-sm font-bold text-red-200">Exercise setup paused</p>
                        <p className="mt-1 text-xs text-[#8b949e]">{stagingError}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          startStaging();
                          setStageAttempt((attempt) => attempt + 1);
                        }}
                        className="rounded bg-red-200 px-3 py-1.5 text-xs font-bold text-red-950 hover:bg-white"
                      >
                        Retry setup
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
            <div
              className={`h-full w-full transition duration-200 ${terminalLocked ? "opacity-35 grayscale" : "opacity-100"}`}
              inert={terminalLocked ? true : undefined}
              aria-hidden={terminalLocked}
            >
              <Terminal
                ref={ref}
                cols={100}
                rows={30}
                autoResize
                cursorBlink
                onReady={handleReady}
                onData={handleData}
                onResize={handleResize}
                className="h-full w-full"
                style={{ borderRadius: 0, boxShadow: "none", padding: 4, height: "100%" }}
              />
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
