import './styles/global.css';
import './layouts/AppShell.js';
import { applyTheme, getInitialTheme } from './services/themeService.js';

applyTheme(getInitialTheme());

const rootMount = document.querySelector('my-app');
if (rootMount) {
  const layout = document.createElement('app-layout');
  rootMount.replaceChildren(layout);
}
