import { useEffect, useState } from 'react';
import type { KaynarSection } from '../data/bakhytKaynarSongs';
import { readAsset } from '../lib/catalog';
import { loadLyrics, supabase } from '../lib/supabase';

type TextResult = { id: string; lyrics?: string; sections?: KaynarSection[]; failed?: boolean };

export function useSongText(id?: string, kaynarId?: string, inline?: string | null): Partial<TextResult> | undefined {
  const [result, setResult] = useState<TextResult>();
  const key = kaynarId ? 'kaynar/' + kaynarId : id;
  useEffect(() => {
    if (!key || (!kaynarId && inline !== undefined)) return;
    let active = true;
    const request: Promise<TextResult> = kaynarId
      ? readAsset<KaynarSection[]>(key).then(sections => ({ id: key, sections }))
      : loadLyrics(key).then(lyrics => ({ id: key, lyrics }));
    request.then(value => {
      if (active) setResult(value);
    }).catch(() => {
      if (active) setResult({ id: key, failed: true });
    });
    return () => { active = false; };
  }, [key, kaynarId, inline]);
  if (!kaynarId && inline !== undefined) return { lyrics: inline ?? '' };
  return result?.id === key ? result : undefined;
}

// Title/artist matches render immediately. Debounce lyric searches and discard stale results.
export function useLyricSearch(search: string) {
  const query = search.trim().toLowerCase();
  const [result, setResult] = useState<{ query: string; ids: Set<string> }>();
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(() => {
      const ids = new Set<string>();
      const publish = (matches: string[]) => {
        if (signal.aborted) return;
        matches.forEach(id => ids.add(id));
        setResult({ query, ids: new Set(ids) });
      };
      void fetch('/api/search-lyrics?q=' + encodeURIComponent(query), { signal })
        .then(response => response.json()).then(publish).catch(() => {});
      if (supabase) {
        const escaped = query.replace(/[\\%_]/g, '\\$&');
        void supabase.from('kwp_songs').select('id').eq('status', 'published').eq('is_active', true)
          .ilike('lyrics', '%' + escaped + '%').abortSignal(signal)
          .then(({ data }) => publish((data ?? []).map(row => row.id)));
      }
    }, 400);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query]);
  return result?.query === query ? result.ids : undefined;
}
