import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { getSupabase } from './lib/supabase';
import './styles/base.css';

const root = document.getElementById('root');
if (!root) {
  throw new Error('Root element #root not found');
}

createRoot(root).render(
  <StrictMode>
    <App client={getSupabase()} persistCache />
  </StrictMode>,
);
