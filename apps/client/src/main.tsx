import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initWakeLock } from './device/wakeLock';
import { connection } from './store/deck';
import './styles.css';

// Open the socket before React mounts: the snapshot is often back before first paint.
connection.start();
initWakeLock();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
