import React, { useEffect, useState } from "react";
import { motion } from "motion/react";
import { AppStatus } from "./types";

export default function App() {
  const [status, setStatus] = useState<AppStatus | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((res) => res.json())
      .then((data) => setStatus(data))
      .catch(() => setStatus(null));
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans antialiased selection:bg-indigo-500 selection:text-white">
      {/* Desktop Window Title Bar */}
      <header className="h-10 bg-slate-900/90 border-b border-slate-800/80 px-4 flex items-center justify-between text-xs text-slate-400 select-none">
        <div className="flex items-center gap-2 font-medium">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80 inline-block"></span>
          <span className="text-slate-300 font-semibold tracking-wide">Electron App</span>
        </div>
        <div className="text-slate-500 text-[11px] font-mono">
          TypeScript • Vite • React
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 flex items-center justify-center p-8">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="max-w-md w-full bg-slate-900/60 border border-slate-800/80 rounded-2xl p-10 text-center shadow-2xl backdrop-blur-sm"
        >
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 mb-6">
            <svg
              className="w-7 h-7"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.75"
                d="M13 10V3L4 14h7v7l9-11h-7z"
              />
            </svg>
          </div>

          <h1 className="text-4xl font-bold tracking-tight text-white mb-3">
            Hello, World!
          </h1>

          <p className="text-slate-400 text-sm leading-relaxed mb-8">
            Welcome to your desktop application powered by Electron, React, and TypeScript.
          </p>

          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-800/60 border border-slate-700/50 text-xs text-slate-300 font-mono">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            <span>{status?.status === "ok" ? "Backend Connected" : "Initializing..."}</span>
          </div>
        </motion.div>
      </main>

      {/* Footer */}
      <footer className="py-4 text-center text-xs text-slate-600 border-t border-slate-900 select-none">
        Electron & Express TypeScript Starter
      </footer>
    </div>
  );
}
