import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Keep the lyric corpus on the server. Clients only need the matching song IDs.
let index;
export function searchLyrics(query) {
  const text = query.trim().toLowerCase();
  if (!text || text.length > 500) return [];
  if (!index) {
    const base = readFileSync(join(process.cwd(), 'src/data/defaultSongs.json'), 'utf8');
    const extra = readFileSync(join(process.cwd(), 'src/data/ruExtraSongs.json'), 'utf8');
    index = [...JSON.parse(base), ...JSON.parse(extra)].map(({ id, lyrics }) =>
      [id, (lyrics ?? '').replace(/\[[^\]]+\]/g, '').toLowerCase()]);
  }
  return index.filter(([, body]) => body.includes(text)).map(([id]) => id);
}

export default function handler(req, res) {
  const query = new URL(req.url, 'http://localhost').searchParams.get('q') ?? '';
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(searchLyrics(query)));
}
