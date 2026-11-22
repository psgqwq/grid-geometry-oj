const paths = {
  cursor: '<path d="m5 3 14 10-7 1-3 7z"/>',
  line: '<path d="M4 19 20 5"/><circle cx="7" cy="16.5" r="2.1"/><circle cx="17" cy="7.5" r="2.1"/>',
  intersect: '<path d="m4 4 16 16M20 4 4 20"/><circle cx="12" cy="12" r="2.4"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.8"/>',
  hidden: '<path d="m3 3 18 18M10 6c.6 0 1.3-.1 2-.1 6.5 0 10 6.1 10 6.1a15 15 0 0 1-3 3.2M6.1 7.8C3.4 9.5 2 12 2 12s3.5 6 10 6c1.3 0 2.5-.2 3.6-.7"/>',
  undo: '<path d="M4 11h10a5 5 0 0 1 0 10M9 6l-5 5 5 5"/>',
  redo: '<path d="M20 11H10a5 5 0 0 0 0 10m5-15 5 5-5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M9 4H4v5m11-5h5v5m0 6v5h-5M4 15v5h5"/><circle cx="12" cy="12" r="2"/>',
  history: '<path d="M3 12a9 9 0 1 1 2.8 6.5M3 16v-4h4m5-5v5l3 2"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".7"/>',
  send: '<path d="m3 11 18-8-8 18-2-8-8-2Zm8 2 5-5"/>',
  point: '<circle cx="12" cy="12" r="3.5"/>',
  circle: '<circle cx="12" cy="12" r="7"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
};

export function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${paths[name] || ''}</svg>`;
}
