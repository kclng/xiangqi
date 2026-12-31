import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Analyst } from './analysis.js';
import { App } from './App.js';
import { BotPlayer } from './bot-player.js';
import { openAddress } from './browser.js';
import { Controller } from './controller.js';
import { browserStore } from './storage.js';
import { workerBots } from './worker-bots.js';
// Inside the page's own script rather than in a file, which could be gone from the server
// after an update by the time it is needed.
import BotWorker from './worker.js?worker&inline';
import './style.css';

const controller = new Controller(browserStore());
openAddress(controller);
const chooseMove = workerBots(() => new BotWorker());
const bots = new BotPlayer(controller, chooseMove);
const analyst = new Analyst(controller, chooseMove);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App controller={controller} bots={bots} analyst={analyst} />
  </StrictMode>,
);
