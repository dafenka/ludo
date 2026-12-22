/// <reference types="vite/client" />
import './style.css';
import { App } from './app';

const root = document.getElementById('app');
if (root) new App(root);

// Playing without a connection: sw.js is written by the build (scripts/sw.mjs), so there is none in dev.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => undefined));
}
