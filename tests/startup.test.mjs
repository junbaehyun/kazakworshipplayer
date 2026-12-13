import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { searchLyrics } from '../api/search-lyrics.js';

beforeEach(() => {
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
  } });
});

// Run with node --test tests/startup.test.mjs after npm run build.
test('cold start, background catalog, on-demand text and warm start', async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true }, mode: 'test',
    define: { 'import.meta.env.VITE_SUPABASE_URL': '""' } });
  t.after(() => server.close());
  const requests = [];
  const read = url => readFileSync('dist' + url, 'utf8');
  globalThis.fetch = async url => {
    requests.push(url);
    return new Response(read(url));
  };
  const { App } = await server.ssrLoadModule('/src/App.tsx');
  const { readStart, saveStart } = await server.ssrLoadModule('/src/lib/catalog.ts');
  const { fetchSongs, loadLyrics } = await server.ssrLoadModule('/src/lib/supabase.ts');
  const render = () => renderToStaticMarkup(createElement(App));
  const rows = html => html.match(/text-sm font-semibold truncate /g)?.length;
  assert.equal(rows(render()), 30);
  assert.deepEqual(requests, []);
  const pages = [];
  const pending = fetchSongs(false, songs => pages.push(songs));
  assert.equal(pages[0].length, 30);
  await pending;
  const all = pages.at(-1);
  const source = ['defaultSongs', 'ruExtraSongs'].flatMap(name =>
    JSON.parse(readFileSync('src/data/' + name + '.json', 'utf8')));
  assert.equal(all.length, source.length);
  assert.equal(new Set(all.map(s => s.id)).size, all.length);
  assert.ok(all.every(s => !s.lyrics));
  assert.equal(requests.length, 2);
  assert.ok(requests.every(url => url.includes('/songs-')));
  const favorite = source.findLast(s => s.lyrics?.length > 100);
  const offline = source[100];
  saveStart(all, [favorite.id], [offline.id]);
  localStorage.setItem('kwp_playlist_ids_v1', JSON.stringify([favorite.id]));
  assert.deepEqual(readStart().songs.slice(0, 2).map(s => s.id), [favorite.id, offline.id]);
  const warm = render();
  assert.equal(rows(warm), 30);
  assert.ok(warm.includes(favorite.title) && warm.includes(offline.title));
  assert.equal(requests.length, 2);
  for (const song of [source[0], favorite]) {
    assert.equal(await loadLyrics(song.id), song.lyrics);
    assert.equal(requests.at(-1).split('/').at(-1), song.id + '.json');
    const phrase = song.lyrics.replace(/\[[^\]]+\]/g, '').trim().slice(0, 20);
    assert.ok(searchLyrics(phrase).includes(song.id));
  }
});

test('slow cloud refresh keeps local rows and fetches a single cloud lyric on demand', async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true }, mode: 'test', define: {
      'import.meta.env.VITE_SUPABASE_URL': '"https://catalog.invalid"',
      'import.meta.env.VITE_SUPABASE_ANON_KEY': '"test-key"',
    } });
  t.after(() => server.close());
  const id = 'c52d827f-27f0-4e7d-aa5a-b64b4bfdb2da';
  const cloud = { id, title: 'Saved', status: 'published', is_active: true, audio_url: '', play_count: 0 };
  const columns = [];
  let unblock;
  const slow = new Promise(resolve => { unblock = resolve; });
  globalThis.fetch = async input => {
    const url = String(input);
    if (url.startsWith('/catalog/')) return new Response(readFileSync('dist' + url));
    const request = new URL(url);
    assert.equal(request.hostname, 'catalog.invalid');
    const select = request.searchParams.get('select');
    columns.push(select);
    await slow;
    if (select.includes('lyrics')) {
      assert.equal(request.searchParams.get('id'), 'eq.' + id);
      return Response.json({ ...cloud, lyrics: 'one song' });
    }
    return Response.json([{ ...cloud, title: 'Refreshed' }]);
  };
  const { fetchSongs, loadLyrics } = await server.ssrLoadModule('/src/lib/supabase.ts');
  const pages = [];
  const pending = fetchSongs(false, songs => pages.push(songs), [cloud]);
  assert.equal(pages[0][0].title, 'Saved');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(pages.at(-1).length > 7000);
  assert.equal(pages.at(-1)[0].title, 'Saved');
  unblock();
  await pending;
  assert.equal(pages.at(-1)[0].title, 'Refreshed');
  assert.equal(columns.length, 1);
  assert.ok(!columns[0].includes('lyrics') && columns[0] !== '*');
  assert.equal(await loadLyrics(id), 'one song');
  assert.equal(columns.length, 2);
});

test('cached catalog and lyrics work without a connection', async t => {
  const server = await createServer({ server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true }, mode: 'test', define: { 'import.meta.env.VITE_SUPABASE_URL': '""' } });
  t.after(() => server.close());
  const cached = new Map();
  globalThis.caches = { open: async () => ({
    match: async key => cached.get(key)?.clone(),
    put: async (key, response) => cached.set(key, response),
  }) };
  t.after(() => { delete globalThis.caches; });
  const { readAsset, readStart } = await server.ssrLoadModule('/src/lib/catalog.ts');
  const { fetchSongs, loadLyrics } = await server.ssrLoadModule('/src/lib/supabase.ts');
  globalThis.fetch = async url => new Response(readFileSync('dist' + url), {
    headers: { 'content-type': 'application/json' },
  });
  const id = readStart().songs[0].id;
  const first = await loadLyrics(id);
  const base = await readAsset('songs-0');
  const extra = await readAsset('songs-1');
  let requests = 0;
  globalThis.fetch = async () => { requests++; throw new Error('offline'); };
  const pages = [];
  await fetchSongs(false, songs => pages.push(songs));
  assert.equal(pages.at(-1).length, base.length + extra.length);
  assert.equal(await loadLyrics(id), first);
  assert.equal(requests, 0);
});
