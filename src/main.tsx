import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './assets/aveylo-fonts/fonts.css';
import './index.css';
import { applyTypographyCssVars, loadTypographySettings } from './utils/typographySettings';
import App from './App';

applyTypographyCssVars(loadTypographySettings());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
