import React from 'react';
import { createRoot } from 'react-dom/client';
import { VaultProvider } from './core/store/vaultStore.tsx';
import { App } from './App.tsx';
import './index.css';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element #root not found');

createRoot(rootEl).render(
  <React.StrictMode>
    <VaultProvider>
      <App />
    </VaultProvider>
  </React.StrictMode>,
);
