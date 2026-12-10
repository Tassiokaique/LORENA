import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import FeedbackHost from './components/shared/FeedbackHost.jsx';
import './index.css';
import { registerSW } from 'virtual:pwa-register';

// Registra o Service Worker do PWA para transformar em aplicativo instalável
registerSW({ immediate: true });

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
    <FeedbackHost />
  </React.StrictMode>
);
