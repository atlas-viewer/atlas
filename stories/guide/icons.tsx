import React from 'react';
const paths = {
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  pointer: 'M5 3l15 10-7 1-4 7z',
  hand: 'M7 12V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-7a1.5 1.5 0 0 1 3 0v8-5a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7c-3 0-5-2-6-4l-3-6a1.5 1.5 0 0 1 2-2l2 2',
  polygon: 'M6 5h3v3H6z M16 3h3v3h-3z M4 16h3v3H4z M17 17h3v3h-3z M9 6l7-1M7 8l-2 8m2 2 10 1m1-13 1 11',
  rect: 'M3 5h18v14H3z',
  oblique: 'M3 11l14-8 5 9-14 8z',
  line: 'M4 16h4v4H4z M16 4h4v4h-4z M8 16l8-8',
  triangle: 'M12 3l10 17H2z',
  hexagon: 'M12 2l9 5v10l-9 5-9-5V7z',
  circle: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
  undo: 'M9 5l-6 6 6 6 M3 11h11a6 6 0 0 1 6 6v2',
  redo: 'M15 5l6 6-6 6m6-6H10a6 6 0 0 0-6 6v2',
  restore: 'M3 11a9 9 0 1 1 2 7 M3 5v6h6 M12 7v5l3 2',

  note: 'M3 4h18v13H9l-6 4z M7 9h10 M7 13h6',
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15 M15 6v15',
  route: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6 M9 6h8a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6h8',
  panels: 'M2 4h5v16H2z M10 4h4v16h-4z M17 4h5v16h-5z',
  pen: 'M4 16L16 4l4 4L8 20l-5 1z M13 7l4 4',
  image: 'M3 4h18v16H3z M3 16l5-5 5 5 3-3 5 5 M15.5 8a1 1 0 1 0 .01 0',
  tiles: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  rotate: 'M3 10a9 9 0 1 1 2 8 M3 4v6h6',
  focus: 'M3 9V4h5 M16 4h5v5 M21 15v5h-5 M8 20H3v-5 M9 9h6v6H9z',
  split: 'M12 2v20 M8 5H3v14h5 M16 5h5v14h-5',
  layers: 'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
  code: 'M7 6l-6 6 6 6 M17 6l6 6-6 6 M14 3l-4 18',
  grid: 'M3 3h18v18H3z M3 9h18 M3 15h18 M9 3v18 M15 3v18',
  minus: 'M5 12h14',
  plus: 'M5 12h14 M12 5v14',
  fit: 'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5',
  expand: 'M14 3h7v7 M21 3l-7 7 M10 21H3v-7 M3 21l7-7',
  collapse: 'M21 10h-7V3 M14 10l7-7 M3 14h7v7 M10 14l-7 7',
  close: 'M5 5l14 14M5 19L19 5',
  menu: 'M3 6h18 M3 12h18 M3 18h18',
  link: 'M6 18L18 6 M7 6h11v11',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6',
  book: 'M12 6c-3-2-6-2-10-2v14q6 0 10 2 4-2 10-2V4q-6 0-10 2v14',
  copy: 'M8 8h12v13H8z M4 16V3h12',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
};
export type SymbolName = keyof typeof paths;
export function Icon({ name, size = 18 }: { name: SymbolName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.65"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
