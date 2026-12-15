export function estimatePagesFromBytes(bytes, mime) {
  if (!bytes) return 1;
  // rough heuristic for pricing preview before full PDF parse
  if (mime && mime.includes('pdf')) {
    return Math.max(1, Math.round(bytes / 45000));
  }
  return 1;
}

export function clampPages(n, maxPages) {
  const x = Math.max(1, Math.floor(Number(n) || 1));
  return Math.min(x, maxPages || 2000);
}
