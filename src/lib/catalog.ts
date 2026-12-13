import { catalogRoot, firstSongs } from 'virtual:catalog';
import type { Song } from '../types';

const START_KEY = 'kwp_start_v1';

export function readStart() {
  try {
    const saved = JSON.parse(localStorage.getItem(START_KEY) ?? 'null');
    if (Array.isArray(saved?.songs) && Array.isArray(saved.ids)) {
      return saved as { songs: Song[]; ids: string[] };
    }
  } catch { /* Storage is optional. */ }
  return { songs: firstSongs, ids: [] as string[] };
}

export function saveStart(songs: Song[], favorites: string[], ids: string[]) {
  const byId = new Map(songs.map(s => [s.id, s]));
  const order = new Set([...favorites, ...ids, ...songs.slice(0, 30).map(s => s.id)]);
  const rows: Song[] = [];
  for (const id of order) {
    const song = byId.get(id);
    if (song?.is_active && song.status === 'published') {
      rows.push({ ...song, lyrics: song.lyrics === null ? null : undefined });
    }
  }
  try {
    localStorage.setItem(START_KEY, JSON.stringify({ songs: rows, ids }));
  } catch { /* Keep the previous snapshot if storage is full. */ }
}

export async function readAsset<T>(path: string): Promise<T> {
  const url = catalogRoot + path + '.json';
  // Catalog URLs are content-versioned. Cache even before the first service worker takes control.
  const cache = typeof caches === 'undefined' ? null : await caches.open('kwp-shell-v1').catch(() => null);
  const cached = await cache?.match(url).catch(() => undefined);
  if (cached) return cached.json();
  const response = await fetch(url);
  if (!response.ok) throw new Error('Unavailable catalog asset: ' + path);
  if (cache && response.headers.get('content-type')?.includes('application/json')) {
    void cache.put(url, response.clone()).catch(() => {});
  }
  return response.json();
}
