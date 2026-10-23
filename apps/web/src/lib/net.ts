const NETWORK_ERROR_EVENT = 'noteapp:network-error';
const NETWORK_OK_EVENT = 'noteapp:network-ok';

export function reportNetworkError(): void {
  window.dispatchEvent(new Event(NETWORK_ERROR_EVENT));
}

export function reportNetworkOk(): void {
  window.dispatchEvent(new Event(NETWORK_OK_EVENT));
}

export function onNetworkError(handler: () => void): () => void {
  window.addEventListener(NETWORK_ERROR_EVENT, handler);
  return () => window.removeEventListener(NETWORK_ERROR_EVENT, handler);
}

export function onNetworkOk(handler: () => void): () => void {
  window.addEventListener(NETWORK_OK_EVENT, handler);
  return () => window.removeEventListener(NETWORK_OK_EVENT, handler);
}
