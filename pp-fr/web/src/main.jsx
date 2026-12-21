import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AppProvider } from './lib/app.jsx';
import { createFirebaseBackend, setBackend } from './lib/backend.js';
import './styles.css';

createFirebaseBackend().then((b) => {
  setBackend(b);
  createRoot(document.getElementById('root')).render(<StrictMode><BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}><AppProvider><App /></AppProvider></BrowserRouter></StrictMode>);
  if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {});
}).catch((e) => { document.getElementById('root').innerHTML = `<pre style="padding:20px">Cannot start: ${e.message}\nCheck web/.env (see .env.example)</pre>`; });
