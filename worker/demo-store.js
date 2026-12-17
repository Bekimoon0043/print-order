export function getDemoState() {
  if (!globalThis.__printOrderDemo) {
    globalThis.__printOrderDemo = {
      orders: new Map(),
      files: new Map(),
      events: [],
      rateLimits: new Map(),
      eventId: 0,
    };
  }
  return globalThis.__printOrderDemo;
}

export function bytesToBase64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}
