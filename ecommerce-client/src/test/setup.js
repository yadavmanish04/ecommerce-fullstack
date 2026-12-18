import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
window.scrollTo = () => {};
import { afterEach, vi } from 'vitest';
import { tokenStore } from '../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  tokenStore.clear();
  localStorage.clear();
});