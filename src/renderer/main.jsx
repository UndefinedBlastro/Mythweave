import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './ui/App.jsx';
import './ui/tokens.css';
import './ui/styles.css';
import './ui/modules.css';
import './ui/narrative.css';
import './ui/writing.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
