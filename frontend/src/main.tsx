import React from 'react';
import ReactDOM from 'react-dom/client';
import './i18n/config';
import './index.css';
import App from './App';
import { applyThemeClass } from './hooks/useTheme';
import { installKeyboardFocus } from './lib/keyboardFocus';

// Apply a theme before the first paint: the window itself is transparent, so
// an unstyled moment would render the panel invisible.
applyThemeClass('cyberwords');
installKeyboardFocus();

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
