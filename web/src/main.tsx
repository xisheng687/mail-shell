import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/theme.css';
import { MailShellApp } from './MailShellApp';

export { MailShellApp };
export * from './ui';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <MailShellApp />
    </StrictMode>,
  );
}
