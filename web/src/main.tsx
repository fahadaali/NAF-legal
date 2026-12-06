import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
// ترتيب مقصود: الخط، ثم ثيم ناف (وفيه Tailwind والرموز)، ثم أنماط المنصة التي تستهلكها.
import './naf/naf-font.css';
import './naf/naf-theme.css';
import './naf/naf-app-shell.css';
import './naf/naf-platform-switch.css';
import './naf/currency/naf-currency.css';
import './naf/naf-safe-area.css';
import './styles.css';
import { finishSessionRenewal } from './lib/session';
import { DialogHost } from './naf/ui/dialogs';

// نافذةُ تجديد الجلسة تُخبر صاحبتَها وتُغلق نفسها، فلا تُرسم فيها الواجهة.
if (!finishSessionRenewal()) {
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
      {/* نوافذ التأكيد والسؤال من naf-dialogs — مضيفٌ واحد للتطبيق كلّه. */}
      <DialogHost />
    </React.StrictMode>
  );
}
