import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { clearHash } from './browser.js';
import { openLink } from './link.js';
import { newSession } from './session.js';
import { browserStore, loadSession } from './storage.js';
import './style.css';

const store = browserStore();
const saved = loadSession(store);
const opened = openLink(window.location.hash, saved.session ?? newSession(), (question) =>
  window.confirm(question),
);
clearHash();

const notice =
  opened.notice ??
  (saved.unreadable ? 'Your saved game could not be read, so this is a new one.' : null);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App initial={opened.session} initialNotice={notice} store={store} />
  </StrictMode>,
);
