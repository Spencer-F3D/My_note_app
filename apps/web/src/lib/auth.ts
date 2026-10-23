import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'noteapp.token';

function readInitial(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

let token: string | null = readInitial();
const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of listeners) fn();
}

export function subscribeToken(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getToken(): string | null {
  return token;
}

export function setToken(next: string | null): void {
  token = next;
  try {
    if (next) localStorage.setItem(STORAGE_KEY, next);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* 私密模式或儲存被拒：僅保留記憶體 */
  }
  emit();
}

export function useAuthToken(): string | null {
  return useSyncExternalStore(subscribeToken, getToken, getToken);
}
