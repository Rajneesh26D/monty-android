import './polyfills';
import '@fontsource-variable/inter';
import '@fontsource-variable/noto-sans-devanagari';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import App from './Monty';
import './styles.css';
import './responsive.css';
import './computer-exam.css';
import './workspace.css';
import './themes.css';
import './navigation.css';
import './study-design.css';
import './tokens.css';
import './mobile-design.css';
import './material.css';
import './app-features.css';
import './vocab-flashcards.css';
import { initializeAppearance } from './services/appearance';
document.documentElement.classList.add(
  Capacitor.isNativePlatform() ? 'platform-native' : 'platform-web',
);
initializeAppearance();
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: boolean }> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <div className="loading">
        <h1>Something went wrong</h1>
        <p>Your saved data remains on this device.</p>
        <button className="primary" onClick={() => location.reload()}>
          Reopen app
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
