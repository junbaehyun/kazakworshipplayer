import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { bakhytKaynarSongs, BAKHYT_KAYNAR_AUDIO_MAP } from './src/data/bakhytKaynarSongs';
import type { Song } from './src/types';

// The source catalogs stay unchanged. Serve the same split files in development and production.
export function catalogPlugin(): Plugin {
  const sources = ['defaultSongs', 'ruExtraSongs'].map(name =>
    readFileSync(new URL(`./src/data/${name}.json`, import.meta.url), 'utf8'));
  const version = createHash('sha256').update(sources.join('')).update(JSON.stringify(bakhytKaynarSongs))
    .digest('hex').slice(0, 12);
  const root = `catalog/${version}/`;
  const assets = new Map<string, string>();
  const save = (name: string, data: unknown) => assets.set(root + name + '.json', JSON.stringify(data));
  const catalogs = sources.map((source, i) => {
    const songs = (JSON.parse(source) as Song[]).map(({ lyrics, ...song }) => {
      if (lyrics) {
        save('lyrics/' + song.id, lyrics);
      }
      return { ...song, lyrics: lyrics ? undefined : null };
    });
    save('songs-' + i, songs);
    return songs;
  });
  const kaynar = bakhytKaynarSongs.map(({ sections, ...song }) => {
    save('kaynar/' + song.id, sections);
    return { ...song, sections: [], sectionCount: sections.length };
  });
  const bootstrap = {
    catalogRoot: '/' + root,
    firstSongs: catalogs[0].slice(0, 30),
    bakhytKaynarSongs: kaynar,
    BAKHYT_KAYNAR_AUDIO_MAP,
  };
  return {
    name: 'worship-catalog',
    resolveId(id) { if (id === 'virtual:catalog') return '\0' + id; },
    load(id) {
      if (id === '\0virtual:catalog') {
        return Object.entries(bootstrap).map(([k, v]) => `export const ${k}=${JSON.stringify(v)};`).join('\n');
      }
    },
    generateBundle() {
      for (const [fileName, source] of assets) this.emitFile({ type: 'asset', fileName, source });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const data = assets.get((req.url ?? '').split('?')[0].slice(1));
        if (data === undefined) return next();
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(data);
      });
    },
  };
}
