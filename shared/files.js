export const AUTOCAD_EXTENSIONS = ['dwg', 'dxf', 'dwt', 'dws', 'dwf'];

const FILE_TYPES_BY_EXTENSION = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  dwg: 'application/acad',
  dxf: 'application/dxf',
  dwt: 'application/dwt',
  dws: 'application/dws',
  dwf: 'application/dwf',
};

const MIME_ALIASES = {
  'image/jpg': 'image/jpeg',
  'application/dwg': 'application/acad',
  'application/x-acad': 'application/acad',
  'application/x-dwg': 'application/acad',
  'image/vnd.dwg': 'application/acad',
  'application/x-dxf': 'application/dxf',
  'image/vnd.dxf': 'application/dxf',
  'application/x-dwt': 'application/dwt',
  'application/x-dws': 'application/dws',
  'application/x-dwf': 'application/dwf',
};

export const ALLOWED_FILE_TYPES = [...new Set(Object.values(FILE_TYPES_BY_EXTENSION))];

export function normalizeFileType(name, mime = '') {
  const extension = String(name).toLowerCase().split('.').pop();
  const normalizedMime = String(mime || '').toLowerCase();
  if (!normalizedMime || ['application/octet-stream', 'binary/octet-stream'].includes(normalizedMime)) {
    return FILE_TYPES_BY_EXTENSION[extension] || 'application/octet-stream';
  }
  return MIME_ALIASES[normalizedMime] || normalizedMime;
}

export function isAutoCadFile(name) {
  const extension = String(name).toLowerCase().split('.').pop();
  return AUTOCAD_EXTENSIONS.includes(extension);
}

export function isAllowedFile(name, mime) {
  const extension = String(name).toLowerCase().split('.').pop();
  if (!Object.hasOwn(FILE_TYPES_BY_EXTENSION, extension)) return false;
  return ALLOWED_FILE_TYPES.includes(normalizeFileType(name, mime));
}

export function safeFileName(name) {
  const cleaned = String(name || 'document.pdf')
    .normalize('NFKC')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/^\.+/, '')
    .slice(-180);
  return cleaned || 'document.pdf';
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toFixed(index === 0 || value >= 10 ? 0 : 1)} ${units[index]}`;
}
