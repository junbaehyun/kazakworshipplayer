/// <reference types="vite/client" />

declare module 'virtual:catalog' {
  export const catalogRoot: string;
  export const firstSongs: import('./types').Song[];
  export const bakhytKaynarSongs: (import('./data/bakhytKaynarSongs').KaynarSong & { sectionCount: number })[];
  export const BAKHYT_KAYNAR_AUDIO_MAP: Record<string, string>;
}
