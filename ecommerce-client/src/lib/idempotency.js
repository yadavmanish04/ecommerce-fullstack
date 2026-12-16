function newKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Address ka "fingerprint": key tabhi reuse hoti hai jab request wahi ho
export const fingerprintOf = (address) =>
  JSON.stringify(Object.keys(address).sort().map((k) => [k, address[k]]));

// Ek checkout attempt = ek key.
//  - Same address ka retry (network error, double-click): same key, server purana order lauta deta hai
//  - Address badla: nayi key
//  - Order ban gaya: reset(), agla checkout nayi key se
export function createKeyKeeper(generate = newKey) {
  let current = null;

  return {
    keyFor(fingerprint) {
      if (!current || current.fingerprint !== fingerprint) {
        current = { key: generate(), fingerprint };
      }
      return current.key;
    },
    reset() {
      current = null;
    },
  };
}