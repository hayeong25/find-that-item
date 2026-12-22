import type { ReactNode } from 'react';

const paths = {
  brand: <><circle cx="14" cy="10" r="4" /><path d="m17 13 4 4M3 6h4M3 11h3M3 16h8" /></>,
  search: <><circle cx="10" cy="10" r="6" /><path d="m14.5 14.5 6 6" /></>,
  emptySearch: <><path d="M5 10a6 6 0 1 1 11 3.3l5 5" /><circle cx="7" cy="17" r="4" /><path d="m5.7 15.7 2.6 2.6m0-2.6-2.6 2.6" /></>,
  heart: <path d="M20.8 5.7a5.1 5.1 0 0 0-7.2 0L12 7.3l-1.6-1.6a5.1 5.1 0 0 0-7.2 7.2L12 21l8.8-8.1a5.1 5.1 0 0 0 0-7.2Z" />,
  noImage: <><path d="M3 3l18 18M6 6v13h13M9 4h10a1 1 0 0 1 1 1v10m-14 1 4-4 6 6" /></>,
  left: <path d="m11 5-7 7 7 7M4 12h16" />,
  right: <path d="m13 5 7 7-7 7M20 12H4" />,
  previous: <path d="m14 7-5 5 5 5" />,
  next: <path d="m10 7 5 5-5 5" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
} satisfies Record<string, ReactNode>;

export default function Icon({ name }: { name: keyof typeof paths }) {
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
