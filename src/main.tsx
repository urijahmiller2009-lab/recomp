import { initSync } from './lib/sync';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { seed } from './db';

seed().finally(() => {
  initSync().catch(() => { /* stays local-only */ });
  ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
});
