import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import { openAddress } from './browser.js';
import { Controller } from './controller.js';
import { browserStore } from './storage.js';
import './style.css';

const controller = new Controller(browserStore());
openAddress(controller);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App controller={controller} />
  </StrictMode>,
);
