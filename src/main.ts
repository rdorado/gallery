import './index.css';
import { AppStatus } from './types';

function renderApp() {
  const root = document.getElementById('root');
  if (!root) return;

  root.innerHTML = `
    <div class="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans antialiased selection:bg-indigo-500 selection:text-white">
      <!-- Desktop Window Title Bar -->
      <header class="h-10 bg-slate-900/90 border-b border-slate-800/80 px-4 flex items-center justify-between text-xs text-slate-400 select-none">
        <div class="flex items-center gap-2 font-medium">
          <span class="w-2.5 h-2.5 rounded-full bg-emerald-500/80 inline-block"></span>
          <span class="text-slate-300 font-semibold tracking-wide">Electron App (Vanilla TS)</span>
        </div>
        <div class="text-slate-500 text-[11px] font-mono">
          TypeScript • Vite • HTML5
        </div>
      </header>

      <!-- Main Container -->
      <main class="flex-1 flex items-center justify-center p-8">
        <div className="max-w-md w-full bg-slate-900/60 border border-slate-800/80 rounded-2xl p-10 text-center shadow-2xl backdrop-blur-sm transition-all duration-300">
          <div class="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 mb-6">
            <svg class="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </div>

          <h1 class="text-4xl font-bold tracking-tight text-white mb-3">
            Hello, World!
          </h1>

          <p class="text-slate-400 text-sm leading-relaxed mb-6">
            Welcome to your pure Vanilla TypeScript & HTML desktop application template powered by Vite and Electron.
          </p>

          <div class="flex flex-col items-center gap-4 mb-6">
            <div id="status-badge" class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-800/60 border border-slate-700/50 text-xs text-slate-300 font-mono">
              <span class="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
              <span>Checking backend...</span>
            </div>

            <div class="flex items-center gap-3">
              <button id="counter-btn" class="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-md transition-colors cursor-pointer">
                Clicked: <span id="count-value">0</span> times
              </button>
            </div>
          </div>
        </div>
      </main>

      <!-- Footer -->
      <footer class="py-4 text-center text-xs text-slate-600 border-t border-slate-900 select-none">
        Electron & Express Pure TypeScript Starter
      </footer>
    </div>
  `;

  // Attach event listeners
  let count = 0;
  const counterBtn = document.getElementById('counter-btn');
  const countValue = document.getElementById('count-value');

  if (counterBtn && countValue) {
    counterBtn.addEventListener('click', () => {
      count++;
      countValue.textContent = count.toString();
    });
  }

  // Fetch backend status
  fetch('/api/health')
    .then((res) => res.json())
    .then((data: AppStatus) => {
      const badge = document.getElementById('status-badge');
      if (badge) {
        badge.innerHTML = `
          <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
          <span>${data.status === 'ok' ? 'Backend Connected' : 'Backend Connected'}</span>
        `;
      }
    })
    .catch(() => {
      const badge = document.getElementById('status-badge');
      if (badge) {
        badge.innerHTML = `
          <span class="w-2 h-2 rounded-full bg-rose-500"></span>
          <span>Backend Unavailable</span>
        `;
      }
    });
}

document.addEventListener('DOMContentLoaded', renderApp);
