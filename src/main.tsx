import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { clearDevServiceWorkersAndCaches } from './lib/lazyWithRetry';

if (import.meta.env.DEV) {
  void clearDevServiceWorkersAndCaches();
}

createRoot(document.getElementById('root')!).render(<App />);
