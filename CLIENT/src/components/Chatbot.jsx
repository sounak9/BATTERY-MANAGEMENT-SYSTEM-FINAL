import React, { useState, useEffect, useRef, useCallback } from "react";

const API_BASE = (process.env.REACT_APP_API_URL || "http://localhost:8000").replace(/\/api$/, "");

const FAULT_LABELS = {
  over_voltage: "Over Voltage",
  under_voltage: "Under Voltage",
  over_temperature: "Over Temperature",
  over_current: "Over Current",
};

// Size constraints
const MIN_W = 320;
const MIN_H = 360;
const MAX_W = 800;
const MAX_H = 900;
const DEFAULT_W = 384;  // w-96
const DEFAULT_H = 520;

function buildFaultPrompt(fault) {
  return (
    `A fault was detected on Battery ${fault.battery_id}.\n` +
    `Fault type: ${FAULT_LABELS[fault.fault_type] || fault.fault_type}\n` +
    `Confidence: ${Number(fault.confidence_pct).toFixed(1)}%\n` +
    `Anomaly score: ${fault.anomaly_score}\n` +
    `Readings — Voltage: ${fault.voltage}V, Current: ${fault.current}A, ` +
    `Temperature: ${fault.temperature}°C, SOC: ${fault.soc}%, Resistance: ${fault.resistance}Ω\n\n` +
    `Please explain what this fault means, why it's dangerous, and what action should be taken.`
  );
}

export default function Chatbot({ faultContext, onFaultHandled }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);   // waiting for first byte
  const [streaming, setStreaming] = useState(false); // chunks arriving
  const bottomRef = useRef(null);

  // ── Resizable state ──────────────────────────────────────────────────
  const [size, setSize] = useState({ w: DEFAULT_W, h: DEFAULT_H });
  const resizing = useRef(null);  // which edge/corner is being dragged

  const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

  const onMouseDown = useCallback((edge) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    resizing.current = {
      edge,
      startX: e.clientX,
      startY: e.clientY,
      startW: size.w,
      startH: size.h,
    };

    const onMouseMove = (ev) => {
      if (!resizing.current) return;
      const { edge: ed, startX, startY, startW, startH } = resizing.current;
      const dx = startX - ev.clientX;  // positive = drag left = wider
      const dy = startY - ev.clientY;  // positive = drag up   = taller

      let newW = startW;
      let newH = startH;

      if (ed.includes("left"))  newW = clamp(startW + dx, MIN_W, MAX_W);
      if (ed.includes("top"))   newH = clamp(startH + dy, MIN_H, MAX_H);

      setSize({ w: newW, h: newH });
    };

    const onMouseUp = () => {
      resizing.current = null;
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, [size]);

  /* Auto-open and send fault prompt when a fault arrives */
  useEffect(() => {
    if (!faultContext) return;
    setOpen(true);
    sendMessage(buildFaultPrompt(faultContext), true);
    if (onFaultHandled) onFaultHandled();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faultContext]);

  /* Scroll to bottom on new messages */
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function sendMessage(text, isAuto = false) {
    const userMsg = { role: "user", content: text, auto: isAuto };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    let streamStarted = false;

    try {
      const res = await fetch(`${API_BASE}/api/chat/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({ message: text, stream: true }),
      });

      if (!res.ok) throw new Error(`Server error ${res.status}`);

      // First byte arrived — swap bouncing dots for an empty text bubble
      setLoading(false);
      setStreaming(true);
      setMessages((prev) => [...prev, { role: "assistant", content: "" }]);
      streamStarted = true;

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let accumulated = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        accumulated += decoder.decode(value, { stream: true });
        const snapshot = accumulated;
        setMessages((prev) => [
          ...prev.slice(0, -1),
          { role: "assistant", content: snapshot },
        ]);
      }

      if (!accumulated.trim()) {
        setMessages((prev) => [
          ...prev.slice(0, -1),
          { role: "assistant", content: "No response." },
        ]);
      }
    } catch (err) {
      const errContent = `Error: ${err.message}`;
      if (streamStarted) {
        setMessages((prev) => [
          ...prev.slice(0, -1),
          {
            role: "assistant",
            content: (prev[prev.length - 1]?.content || "") + "\n\n" + errContent,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: errContent },
        ]);
      }
    } finally {
      setLoading(false);
      setStreaming(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!input.trim() || loading || streaming) return;
    sendMessage(input.trim());
  }

  // Common handle style
  const handleBase = "absolute z-50";

  return (
    <>
      {/* Floating toggle button */}
      <button
        onClick={() => setOpen((o) => !o)}
        className="fixed bottom-5 right-5 z-40 flex h-14 w-14 items-center justify-center
                   rounded-full bg-cyan-500 text-white shadow-lg shadow-cyan-900/40
                   hover:bg-cyan-400 transition"
        aria-label="Toggle chatbot"
      >
        {open ? (
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        ) : (
          <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M21 12c0 4.418-4.03 8-9 8a9.77 9.77 0 01-4-.844L3 20l1.09-3.272C3.4 15.634 3 13.866 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
          </svg>
        )}
      </button>

      {/* Chat window */}
      {open && (
        <div
          className="fixed bottom-24 right-5 z-40 flex flex-col rounded-2xl
                        border border-white/10 bg-slate-900 shadow-2xl overflow-hidden"
          style={{ width: size.w, height: size.h }}
        >
          {/* ── Resize handles ───────────────────────────────────────── */}
          {/* Top edge */}
          <div
            onMouseDown={onMouseDown("top")}
            className={`${handleBase} top-0 left-3 right-3 h-1.5 cursor-n-resize`}
          />
          {/* Left edge */}
          <div
            onMouseDown={onMouseDown("left")}
            className={`${handleBase} top-3 left-0 bottom-3 w-1.5 cursor-w-resize`}
          />
          {/* Top-left corner */}
          <div
            onMouseDown={onMouseDown("top-left")}
            className={`${handleBase} top-0 left-0 h-4 w-4 cursor-nw-resize`}
          />

          {/* Header */}
          <div className="flex items-center justify-between bg-slate-800 px-4 py-3 select-none">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-cyan-400 animate-pulse" />
              <span className="text-sm font-semibold text-white">
                BMS Assistant
              </span>
            </div>
            <div className="flex items-center gap-3">
              {/* Size indicator */}
              <span className="text-[10px] text-slate-500 tabular-nums hidden sm:inline">
                {size.w}x{size.h}
              </span>
              {/* Reset size */}
              <button
                onClick={() => setSize({ w: DEFAULT_W, h: DEFAULT_H })}
                className="text-xs text-slate-400 hover:text-white transition"
                title="Reset size"
              >
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5v-4m0 4h-4m4 0l-5-5" />
                </svg>
              </button>
              <button
                onClick={() => setMessages([])}
                className="text-xs text-slate-400 hover:text-white transition"
              >
                Clear
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
            {messages.length === 0 && (
              <p className="text-center text-sm text-slate-500 mt-8">
                Ask me anything about your battery system.
              </p>
            )}
            {messages.map((msg, i) => {
              const isLast = i === messages.length - 1;
              const isStreamingMsg = isLast && streaming && msg.role === "assistant";
              return (
                <div
                  key={i}
                  className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap
                      ${
                        msg.role === "user"
                          ? "bg-cyan-600 text-white rounded-br-sm"
                          : "bg-slate-700 text-slate-100 rounded-bl-sm"
                      }`}
                  >
                    {msg.auto ? "Analyzing detected fault..." : msg.content}
                    {isStreamingMsg && (
                      <span className="inline-block w-1.5 h-4 ml-0.5 -mb-0.5 bg-cyan-400 rounded-sm animate-pulse" />
                    )}
                  </div>
                </div>
              );
            })}
            {loading && (
              <div className="flex justify-start">
                <div className="bg-slate-700 rounded-2xl rounded-bl-sm px-4 py-3">
                  <span className="flex gap-1">
                    {[0, 1, 2].map((i) => (
                      <span
                        key={i}
                        className="h-2 w-2 rounded-full bg-slate-400 animate-bounce"
                        style={{ animationDelay: `${i * 0.15}s` }}
                      />
                    ))}
                  </span>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Input */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 border-t border-white/10 bg-slate-800 px-3 py-2.5"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Type a message..."
              className="flex-1 rounded-xl bg-slate-700 px-3 py-2 text-sm text-white
                         placeholder-slate-400 outline-none focus:ring-1 focus:ring-cyan-500"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading || streaming}
              className="rounded-xl bg-cyan-500 px-3 py-2 text-white hover:bg-cyan-400
                         disabled:opacity-40 transition"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
            </button>
          </form>
        </div>
      )}
    </>
  );
}
