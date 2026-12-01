import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { seed } from './db';

seed().finally(() => {
  // sync loads after the first screen is up; the app works without it
  setTimeout(() => import('./lib/sync').then((m) => m.initSync()).catch(() => { /* stays local-only */ }), 300);
  ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
});
