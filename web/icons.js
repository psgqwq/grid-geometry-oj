const paths = {
  mark: '<path d="M4 18 10 4l10 14H4Zm0 0L17 7"/><g fill="white" stroke-width="2"><circle cx="4" cy="18" r="2.2"/><circle cx="10" cy="4" r="2.2"/><circle cx="20" cy="18" r="2.2"/></g>',
  cursor: '<path d="m4 3 16 10-7 1.4-3.5 6.2z"/>',
  line: '<path d="m3 21 2.6-2.6m2.8-2.8 7.2-7.2m2.8-2.8L21 3"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="7" r="2"/>',
  intersect: '<path d="m3 6 6.5 4.3m5 3.4L21 18M18 3l-4.3 6.5m-3.4 5L6 21"/><circle cx="12" cy="12" r="2.6"/>',
  segment: '<path d="M6 16 18 8"/><circle cx="4.5" cy="17" r="2"/><circle cx="19.5" cy="7" r="2"/>',
  ray: '<path d="M6 16 20 6M14 5.5l6 .5-1.4 6"/><circle cx="4.5" cy="17" r="2"/>',
  grid: '<path d="M4 4h16v16H4zM4 12h16M12 4v16"/>',
  free: '<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.8"/>',
  hidden: '<path d="m3 3 18 18M10 6c.6 0 1.3-.1 2-.1 6.5 0 10 6.1 10 6.1a15 15 0 0 1-3 3.2M6.1 7.8C3.4 9.5 2 12 2 12s3.5 6 10 6c1.3 0 2.5-.2 3.6-.7"/>',
  undo: '<path d="m8 5-5 5 5 5M3 10h12a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="m16 5 5 5-5 5m5-5H9a5 5 0 0 0 0 10h3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M9 4H4v5m11-5h5v5m0 6v5h-5M4 15v5h5"/><rect x="9" y="9" width="6" height="6" rx=".5"/>',
  history: '<path d="M3 12a9 9 0 1 1 2.8 6.5M3 16v-4h4m5-5v5l3 2"/>',
  point: '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
  circle: '<circle cx="12" cy="12" r="8"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  previous: '<path d="m14.5 6-6 6 6 6"/>',
  next: '<path d="m9.5 6 6 6-6 6"/>',
  close: '<path d="M5 5l14 14M19 5 5 19"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
};

export function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${paths[name] || ''}</svg>`;
}
