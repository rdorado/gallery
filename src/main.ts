import './index.css';
import { AppStatus } from './types';

function renderApp() {
  const root = document.getElementById('root');
  if (!root) return;

  root.innerHTML = `
    <div class="app-container">
      <!-- Desktop Window Title Bar -->
      <header class="title-bar">
        <div class="title-left">
          <span class="title-indicator"></span>
          <span class="title-text">Electron App (Vanilla TS)</span>
        </div>
        <div class="title-right">
          TypeScript • Vite • HTML5
        </div>
      </header>

      <!-- Main Container -->
      <main class="main-content">
        <div class="card">
          <div class="icon-wrapper">
            <svg style="width: 28px; height: 28px;" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </div>

          <h1 class="title">Hello, World!</h1>

          <p class="description">
            Welcome to your pure Vanilla TypeScript & HTML desktop application template powered by Vite and Electron.
          </p>

          <div>
            <div id="status-badge" class="status-badge">
              <span class="pulse-dot"></span>
              <span>Checking backend...</span>
            </div>
          </div>

          <div>
            <button id="counter-btn" class="counter-button">
              Clicked: <span id="count-value">0</span> times
            </button>
          </div>
        </div>
      </main>

      <!-- Footer -->
      <footer class="footer">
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
          <span class="pulse-dot"></span>
          <span>${data.status === 'ok' ? 'Backend Connected' : 'Backend Connected'}</span>
        `;
      }
    })
    .catch(() => {
      const badge = document.getElementById('status-badge');
      if (badge) {
        badge.innerHTML = `
          <span class="pulse-dot" style="background-color: #ef4444; animation: none;"></span>
          <span>Backend Unavailable</span>
        `;
      }
    });
}

document.addEventListener('DOMContentLoaded', renderApp);
