import { useSongText } from '../hooks/useSongText';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Heart,
  Loader2,
  Music2,
  Pause,
  Play,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { KaynarSong } from '../data/bakhytKaynarSongs';
import {
  hasInlineChords,
  parseChordedLine,
  shouldUseFlats,
  stripChords,
  transposeKey,
} from '../lib/chords';
import {
  getCachedRussianTranslation,
  getSavedRussianVocab,
  isRussianLyrics,
  lookupRussianWord,
  normalizeRussianWord,
  removeSavedRussianWord,
  speakRussianWord,
  tokenizeTextWithWordMap,
  toggleSavedRussianWord,
  translateRussianLinesToKorean,
  transliterateRussianToKorean,
  type RussianWordInfo,
  type StudyWordLang,
} from '../lib/russianKorean';
import type { Language } from '../types';

interface Stanza {
  tag: string | null;
  lines: string[];
}

interface LyricsViewProps {
  songId?: string;
  songLang?: Language;
  lyrics?: string | null;
  songKey?: string | null;
  capo?: number | null;
  kaynarSong?: KaynarSong | null;
  lang: Language;
  defaultVersion?: 'standard' | 'kaynar';
  standardLabel: string;
  kaynarLabel: string;
  title: string;
  author: string;
  gradient: string;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  lyricsLabel: string;
  onSeek: (time: number) => void;
  onClose: () => void;
  // Optional Standalone / Setlist Reader controls
  hasAudio?: boolean;
  isSongAudioPlaying?: boolean;
  onToggleSongAudio?: () => void;
  isInPlaylist?: boolean;
  onTogglePlaylist?: () => void;
  onPrevSong?: () => void;
  onNextSong?: () => void;
  songPositionLabel?: string;
}

const FONT_SIZE_CLASSES = [
  'text-[15px] leading-[1.6]',
  'text-[18px] leading-[1.65]',
  'text-[21px] leading-[1.7]',
  'text-[24px] leading-[1.75]',
] as const;

const AUTO_SCROLL_SPEEDS = [0, 1, 1.5, 2] as const;
type AutoScrollSpeed = (typeof AUTO_SCROLL_SPEEDS)[number];

function parseStanzas(raw: string): Stanza[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  return trimmed
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) return null;

      const tagMatch = lines[0].match(/^\[([^\]]+)\]$/);
      if (tagMatch) {
        return {
          tag: tagMatch[1],
          lines: lines.slice(1),
        };
      }
      return { tag: null, lines };
    })
    .filter((s): s is Stanza => s !== null && s.lines.length > 0);
}

function formatSectionTag(tag: string, lang: Language): { label: string; isChorus: boolean } {
  const lower = tag.toLowerCase();
  if (lower.startsWith('припев')) {
    return {
      label: lang === 'ko' ? '후렴 (Припев)' : 'Припев',
      isChorus: true,
    };
  }
  if (lower.startsWith('предприпев') && lang === 'ko') {
    return { label: '프리코러스', isChorus: false };
  }
  if (lower.startsWith('бридж') && lang === 'ko') {
    return { label: '브릿지', isChorus: false };
  }
  const isChorus =
    lower.startsWith('қр') ||
    lower === 'chorus' ||
    lower === '후렴';
  if (isChorus) {
    return {
      label: lang === 'ko' ? '후렴 (Қр.)' : 'Қр.',
      isChorus: true,
    };
  }
  if (/^\d+$/.test(tag) && lang === 'ko') {
    return { label: `${tag}절`, isChorus: false };
  }
  return { label: tag, isChorus: false };
}

export function LyricsView({
  songId,
  songLang,
  lyrics: inline,
  songKey = null,
  capo = null,
  kaynarSong = null,
  lang,
  defaultVersion = 'standard',
  standardLabel,
  kaynarLabel,
  title,
  author,
  gradient,
  currentTime,
  duration,
  isPlaying,
  lyricsLabel,
  onSeek,
  onClose,
  hasAudio = true,
  isSongAudioPlaying = false,
  onToggleSongAudio,
  isInPlaylist = false,
  onTogglePlaylist,
  onPrevSong,
  onNextSong,
  songPositionLabel,
}: LyricsViewProps) {
  const [fontStep, setFontStep] = useState<0 | 1 | 2 | 3>(1);
  const [copied, setCopied] = useState(false);
  const [translationChords, setTranslationChords] = useState(true);
  const [compactChords, setCompactChords] = useState(false);
  const [manualSize, setManualSize] = useState<number | null>(null);
  const [transpose, setTranspose] = useState(0);
  const [autoScrollSpeed, setAutoScrollSpeed] = useState<AutoScrollSpeed>(0);
  const [version, setVersion] = useState<'standard' | 'kaynar'>(
    kaynarSong ? defaultVersion : 'standard'
  );
  const [showKoReading, setShowKoReading] = useState(true);
  const [showKoTranslation, setShowKoTranslation] = useState(true);
  const [ruTranslations, setRuTranslations] = useState<Record<string, string>>({});
  const [isTranslatingRu, setIsTranslatingRu] = useState(false);
  const [translationError, setTranslationError] = useState(false);
  const [studyMode, setStudyMode] = useState(true);
  const [selectedWord, setSelectedWord] = useState<{
    word: string;
    normalized: string;
    sourceLang: StudyWordLang;
    contextLine: string;
  } | null>(null);
  const [wordInfo, setWordInfo] = useState<RussianWordInfo | null>(null);
  const [isLookingUpWord, setIsLookingUpWord] = useState(false);
  const [wordLookupError, setWordLookupError] = useState(false);
  const [savedVocab, setSavedVocab] = useState<RussianWordInfo[]>(() => getSavedRussianVocab());
  const [showVocabDrawer, setShowVocabDrawer] = useState(false);
  const wordReqIdRef = useRef(0);
  const lastManualScrollRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const stanzaRefs = useRef<(HTMLElement | null)[]>([]);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setManualSize(null);
    setVersion(kaynarSong ? defaultVersion : 'standard');
    setTranspose(0);
    setSelectedWord(null);
    setWordInfo(null);
    setWordLookupError(false);
    setIsLookingUpWord(false);
    wordReqIdRef.current += 1;
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [kaynarSong, defaultVersion, title, songId]);

  const activeVersion = kaynarSong ? version : 'standard';

  const text = useSongText(songId, activeVersion === 'kaynar' ? kaynarSong?.id : undefined, inline);
  const lyrics = text?.lyrics ?? '';
  const stanzas = useMemo(() => parseStanzas(lyrics), [lyrics]);
  const kaynarSections = useMemo(() => text?.sections ?? [], [text?.sections]);
  const isRussian = useMemo(
    () => isRussianLyrics(songLang, songId, lyrics),
    [songLang, songId, lyrics]
  );
  const studyLang: StudyWordLang = isRussian && activeVersion === 'standard' ? 'ru' : 'kk';
  const hasStudyCyrillic = useMemo(() => {
    const cyrillicRe = /[А-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/;
    if (activeVersion === 'kaynar' && kaynarSong) {
      return kaynarSections.some((sec) => sec.lines.some((l) => cyrillicRe.test(l.kk)));
    }
    return cyrillicRe.test(lyrics);
  }, [activeVersion, kaynarSections, kaynarSong, lyrics]);
  const showRussianKoTools = lang === 'ko' && isRussian && activeVersion === 'standard';
  const showWordStudyTools = lang === 'ko' && hasStudyCyrillic;
  const compact = activeVersion === 'standard' && !(showRussianKoTools && (showKoReading || showKoTranslation));
  const showChords = compact ? compactChords : translationChords;
  const setShowChords = compact ? setCompactChords : setTranslationChords;
  const cacheKey = songId || title;

  // Measure the rendered lines, including wrapping and transposed chords. Keep long songs scrollable.
  useLayoutEffect(() => {
    const pane = scrollContainerRef.current;
    if (!pane || !compact || !stanzas.length) return;
    const fit = () => {
      if (!pane.clientHeight) return;
      if (manualSize !== null) {
        pane.style.fontSize = manualSize + 'px';
        return;
      }
      // Search in half-pixel steps between 14 and 24 px.
      let low = 28;
      let high = 48;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        pane.style.fontSize = mid / 2 + 'px';
        if (pane.scrollHeight <= pane.clientHeight && pane.scrollWidth <= pane.clientWidth) low = mid;
        else high = mid - 1;
      }
      pane.style.fontSize = low / 2 + 'px';
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(pane);
    return () => {
      observer.disconnect();
      pane.style.removeProperty('font-size');
    };
  }, [compact, manualSize, stanzas, showChords, transpose, songKey, kaynarSong, lang, studyMode]);

  const changeFont = (direction: -1 | 1) => {
    if (compact) {
      const size = parseFloat(scrollContainerRef.current?.style.fontSize || '18');
      setManualSize(Math.max(13, Math.min(30, size + direction * 2)));
    } else {
      setFontStep(step => Math.max(0, Math.min(3, step + direction)) as 0 | 1 | 2 | 3);
    }
  };

  const savedVocabSet = useMemo(
    () => new Set(savedVocab.map((v) => `${v.sourceLang ?? 'ru'}:${v.normalized}`)),
    [savedVocab]
  );

  const handleTapStudyWord = (
    fullWord: string,
    contextLine: string,
    wordLang: StudyWordLang = studyLang
  ) => {
    const cleanWord = normalizeRussianWord(fullWord) ? fullWord.replace(/^[^А-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]+|[^А-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]+$/g, '') : fullWord;
    const normalized = normalizeRussianWord(cleanWord);
    if (!normalized) return;

    if (
      selectedWord &&
      selectedWord.normalized === normalized &&
      selectedWord.sourceLang === wordLang &&
      selectedWord.contextLine === contextLine
    ) {
      setSelectedWord(null);
      setWordInfo(null);
      return;
    }

    const reqId = ++wordReqIdRef.current;
    setSelectedWord({ word: cleanWord, normalized, sourceLang: wordLang, contextLine });
    setWordInfo({
      word: cleanWord,
      normalized,
      sourceLang: wordLang,
      readingKo: transliterateRussianToKorean(cleanWord),
      meaning: '',
    });
    setWordLookupError(false);
    setIsLookingUpWord(true);

    lookupRussianWord(cleanWord, wordLang)
      .then((info) => {
        if (wordReqIdRef.current === reqId) {
          setWordInfo(info);
        }
      })
      .catch(() => {
        if (wordReqIdRef.current === reqId) {
          setWordLookupError(true);
        }
      })
      .finally(() => {
        if (wordReqIdRef.current === reqId) {
          setIsLookingUpWord(false);
        }
      });
  };

  const uniquePlainLines = useMemo(
    () =>
      Array.from(
        new Set(
          stanzas
            .flatMap((st) => st.lines.map((l) => stripChords(l).trim()))
            .filter(Boolean)
        )
      ),
    [stanzas]
  );

  useEffect(() => {
    setTranslationError(false);
    if (!showRussianKoTools || !showKoTranslation || uniquePlainLines.length === 0) {
      return;
    }

    const cached = getCachedRussianTranslation(cacheKey);
    if (cached) {
      setRuTranslations(cached);
    } else {
      setRuTranslations({});
    }

    const hasMissing = uniquePlainLines.some((line) => !cached?.[line]);
    if (!hasMissing) {
      setIsTranslatingRu(false);
      return;
    }

    let cancelled = false;
    setIsTranslatingRu(true);
    translateRussianLinesToKorean(cacheKey, uniquePlainLines)
      .then((result) => {
        if (!cancelled) {
          setRuTranslations(result);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTranslationError(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsTranslatingRu(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, showRussianKoTools, showKoTranslation, uniquePlainLines]);
  const stanzasLengthOrTotalBlocks = activeVersion === 'kaynar' ? kaynarSections.length : stanzas.length;
  const totalBlocks = stanzasLengthOrTotalBlocks;

  const renderInteractiveWordPieces = (
    pieces: Array<{ text: string; fullWord?: string; normalized?: string }>,
    contextLine: string,
    wordLang: StudyWordLang
  ) =>
    pieces.map((piece, pIdx) => {
      if (!piece.fullWord || !piece.normalized) {
        return <span key={pIdx}>{piece.text}</span>;
      }
      const isSelected =
        selectedWord?.normalized === piece.normalized && selectedWord?.sourceLang === wordLang;
      const isSaved = savedVocabSet.has(`${wordLang}:${piece.normalized}`);
      return (
        <span
          key={pIdx}
          role="button"
          tabIndex={0}
          onClick={(e) => {
            e.stopPropagation();
            handleTapStudyWord(piece.fullWord!, contextLine, wordLang);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.stopPropagation();
              handleTapStudyWord(piece.fullWord!, contextLine, wordLang);
            }
          }}
          className={`cursor-pointer transition ${
            isSelected
              ? 'bg-emerald-500/20 text-emerald-900 rounded-sm underline decoration-emerald-600 decoration-2 underline-offset-4'
              : isSaved
              ? 'bg-amber-100/80 rounded-sm underline decoration-dotted decoration-amber-600/70 underline-offset-4'
              : 'underline decoration-dotted decoration-emerald-500/45 underline-offset-4 active:bg-emerald-500/15 rounded-sm'
          }`}
        >
          {piece.text}
        </span>
      );
    });

  const standardHasChords = useMemo(
    () => stanzas.some((s) => s.lines.some((l) => hasInlineChords(l))),
    [stanzas]
  );
  const kaynarHasChords = useMemo(
    () => kaynarSections.some((sec) => sec.lines.some((l) => Boolean(l.chords))),
    [kaynarSections]
  );
  const activeHasChords =
    activeVersion === 'kaynar' ? kaynarHasChords || standardHasChords : standardHasChords;
  const activeKey = songKey || kaynarSong?.songKey || null;
  const activeCapo = capo || kaynarSong?.capo || null;
  const preferFlats = shouldUseFlats(activeKey, transpose);

  const activeIndex = useMemo(() => {
    if (!isPlaying || totalBlocks <= 1 || duration <= 0) return -1;
    const progress = Math.min(0.999, Math.max(0, currentTime / duration));
    return Math.min(totalBlocks - 1, Math.floor(progress * totalBlocks));
  }, [isPlaying, totalBlocks, currentTime, duration]);

  // Audio-synced stanza scroll (only when hands-free autoScrollSpeed is 0)
  useEffect(() => {
    if (autoScrollSpeed > 0 || !isPlaying || activeIndex < 0 || totalBlocks <= 1) return;
    if (Date.now() - lastManualScrollRef.current < 3000) return;

    const pane = scrollContainerRef.current;
    if (compact && pane && pane.scrollHeight <= pane.clientHeight) return;
    const el = stanzaRefs.current[activeIndex];
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeIndex, autoScrollSpeed, isPlaying, totalBlocks, compact]);

  // Hands-free Teleprompter Auto-Scroll (for live worship / guitar playing without MP3)
  useEffect(() => {
    if (autoScrollSpeed === 0) return;
    const timer = window.setInterval(() => {
      const container = scrollContainerRef.current;
      if (!container) return;
      if (Date.now() - lastManualScrollRef.current < 1200) return;
      container.scrollTop += autoScrollSpeed * 0.9;
    }, 45);
    return () => window.clearInterval(timer);
  }, [autoScrollSpeed]);

  const cycleAutoScroll = () => {
    setAutoScrollSpeed((prev) => {
      const idx = AUTO_SCROLL_SPEEDS.indexOf(prev);
      return AUTO_SCROLL_SPEEDS[(idx + 1) % AUTO_SCROLL_SPEEDS.length];
    });
  };

  const copyableText = useMemo(() => {
    if (activeVersion === 'kaynar' && kaynarSong) {
      return kaynarSections
        .map((sec) => {
          const header = sec.label[lang === 'ko' ? 'ko' : 'kk'] || sec.label.kk || '';
          const body = sec.lines
            .map((l) => (showChords && l.chords ? l.chords : l.kk))
            .filter(Boolean)
            .join('\n');
          return header ? `[${header}]\n${body}` : body;
        })
        .join('\n\n')
        .trim();
    }
    return stanzas
      .map((st) => {
        const body = st.lines
          .map((l) => {
            const lineText = showChords ? l : stripChords(l);
            if (!lineText) return '';
            if (showRussianKoTools && showKoTranslation) {
              const plain = stripChords(l).trim();
              const tr = ruTranslations[plain];
              return tr ? `${lineText}\n${tr}` : lineText;
            }
            return lineText;
          })
          .filter(Boolean)
          .join('\n');
        return st.tag ? `[${st.tag}]\n${body}` : body;
      })
      .join('\n\n')
      .trim();
  }, [activeVersion, kaynarSong, kaynarSections, lang, ruTranslations, showChords, showKoTranslation, showRussianKoTools, stanzas]);

  const handleCopy = async () => {
    if (!copyableText) return;
    try {
      await navigator.clipboard.writeText(copyableText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors in restricted contexts
    }
  };

  const chordBtnLabel =
    lang === 'ko'
      ? '악보 코드'
      : lang === 'kk'
      ? 'Аккордтар'
      : lang === 'ru'
      ? 'Аккорды'
      : 'Chords';

  const autoScrollLabel =
    lang === 'ko'
      ? '자동 스크롤'
      : lang === 'kk'
      ? 'Авто'
      : lang === 'ru'
      ? 'Автоскролл'
      : 'Auto';

  return (
    <div
      className="flex-1 min-h-0 my-2 bg-white/95 backdrop-blur-xl rounded-3xl border border-black/[0.06] shadow-[0_12px_36px_rgba(0,0,0,0.06)] flex flex-col overflow-hidden"
      onTouchStart={(e) => {
        const t = e.touches[0];
        if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={(e) => {
        const start = touchStartRef.current;
        touchStartRef.current = null;
        const t = e.changedTouches[0];
        if (!start || !t) return;
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) {
          if (dx < 0 && onNextSong) onNextSong();
          else if (dx > 0 && onPrevSong) onPrevSong();
        }
      }}
    >
      {/* Compact Lyrics Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-black/[0.05] shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div
            className={`w-9 h-9 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center text-white shrink-0 shadow-sm`}
          >
            {hasAudio ? <Music2 className="w-4 h-4" /> : <BookOpen className="w-4 h-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-extrabold text-[#1D1D1F] truncate">{title}</p>
            <p className="text-[11px] font-medium text-[#86868B] truncate">{author}</p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onToggleSongAudio && hasAudio && (
            <button
              type="button"
              onClick={onToggleSongAudio}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition ${
                isSongAudioPlaying
                  ? 'bg-[#FA243C] text-white'
                  : 'bg-[#FA243C]/12 text-[#FA243C]'
              }`}
            >
              {isSongAudioPlaying ? (
                <Pause className="w-3 h-3 fill-current" />
              ) : (
                <Play className="w-3 h-3 fill-current" />
              )}
              <span>{lang === 'ko' ? '음원' : 'MP3'}</span>
            </button>
          )}
          {onTogglePlaylist && (
            <button
              type="button"
              onClick={onTogglePlaylist}
              aria-label="Toggle My Playlist"
              className={`p-1.5 rounded-lg transition ${
                isInPlaylist
                  ? 'bg-[#FA243C]/12 text-[#FA243C]'
                  : 'bg-[#F5F5F7] text-[#86868B]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isInPlaylist ? 'fill-[#FA243C]' : ''}`} />
            </button>
          )}
          <button
            type="button"
            onClick={() => changeFont(-1)}
            disabled={compact ? manualSize === 13 : fontStep === 0}
            aria-label="Decrease lyrics font size"
            className="px-2 py-1 rounded-lg bg-[#F5F5F7] text-[11px] font-bold text-[#1D1D1F] disabled:opacity-35 active:scale-95 transition"
          >
            A-
          </button>
          <button
            type="button"
            onClick={() => changeFont(1)}
            disabled={compact ? manualSize === 30 : fontStep === 3}
            aria-label="Increase lyrics font size"
            className="px-2 py-1 rounded-lg bg-[#F5F5F7] text-[11px] font-bold text-[#1D1D1F] disabled:opacity-35 active:scale-95 transition"
          >
            A+
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={!copyableText}
            aria-label="Copy lyrics"
            className="p-1.5 rounded-lg bg-[#F5F5F7] text-[#1D1D1F] disabled:opacity-35 active:scale-95 transition"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#34C759]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${lyricsLabel}`}
            className="p-1.5 rounded-lg bg-[#F5F5F7] text-[#86868B] hover:text-[#1D1D1F] active:scale-95 transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Setlist Prev / Next Song Navigation Bar (when opened as Songbook Reader) */}
      {(onPrevSong || onNextSong) && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-1.5 border-b border-black/[0.05] bg-[#F5F5F7]/80 shrink-0">
          <button
            type="button"
            onClick={onPrevSong}
            disabled={!onPrevSong}
            className="px-2.5 py-1 rounded-lg bg-white text-[11px] font-bold text-[#1D1D1F] border border-black/[0.06] flex items-center gap-1 disabled:opacity-35 active:scale-95"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>{lang === 'ko' ? '이전 곡' : lang === 'kk' ? 'Алдыңғы' : 'Prev'}</span>
          </button>
          <span className="text-[11px] font-extrabold text-[#86868B] tabular-nums">
            {songPositionLabel || ''}
          </span>
          <button
            type="button"
            onClick={onNextSong}
            disabled={!onNextSong}
            className="px-2.5 py-1 rounded-lg bg-white text-[11px] font-bold text-[#1D1D1F] border border-black/[0.06] flex items-center gap-1 disabled:opacity-35 active:scale-95"
          >
            <span>{lang === 'ko' ? '다음 곡' : lang === 'kk' ? 'Келесі' : 'Next'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 2-Version Lyrics Switcher (Standard vs Бақыт қайнар) */}
      {kaynarSong && (
        <div className="px-3.5 py-1.5 border-b border-black/[0.05] bg-[#F5F5F7]/60 shrink-0">
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-black/[0.05]">
            <button
              type="button"
              onClick={() => setVersion('standard')}
              className={`py-1.5 rounded-lg text-[11px] font-bold transition ${
                activeVersion === 'standard'
                  ? 'bg-white text-[#1D1D1F] shadow-xs'
                  : 'text-[#86868B]'
              }`}
            >
              {standardLabel}
            </button>
            <button
              type="button"
              onClick={() => setVersion('kaynar')}
              className={`py-1.5 rounded-lg text-[11px] font-bold transition ${
                activeVersion === 'kaynar'
                  ? 'bg-white text-[#FA243C] shadow-xs'
                  : 'text-[#86868B]'
              }`}
            >
              {kaynarLabel}
            </button>
          </div>
        </div>
      )}

      {/* Worship Reader Basic Chords, Key, Transpose & Hands-Free Auto-Scroll Bar */}
      <div className="flex items-center justify-between gap-1.5 px-3.5 py-2 border-b border-[#FA243C]/15 bg-[#FFF8F6] shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          {compact && manualSize !== null && (
            <button type="button" onClick={() => setManualSize(null)}
              className="rounded-full bg-[#FA243C] text-white text-[11px] font-bold px-2.5 py-1">
              {{ kk: 'Сыйғызу', ko: '화면 맞춤', en: 'Fit', ru: 'Уместить' }[lang]}
            </button>
          )}
          {activeHasChords && (
            <button
              type="button"
              onClick={() => setShowChords((v) => !v)}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border transition ${
                showChords
                  ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                  : 'bg-white text-[#86868B] border-black/10'
              }`}
            >
              {chordBtnLabel}
            </button>
          )}
          {activeKey && (
            <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#1D1D1F] border border-black/[0.06] truncate">
              Key: {transposeKey(activeKey, transpose)}
              {activeCapo && transpose === 0 ? ` (Capo ${activeCapo})` : ''}
            </span>
          )}
          <button
            type="button"
            onClick={cycleAutoScroll}
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border transition ${
              autoScrollSpeed > 0
                ? 'bg-[#FA243C] text-white border-[#FA243C]'
                : 'bg-white text-[#515154] border-black/10'
            }`}
          >
            {autoScrollLabel} {autoScrollSpeed > 0 ? `${autoScrollSpeed}x` : ''}
          </button>
          {showRussianKoTools && (
            <>
              <button
                type="button"
                onClick={() => setShowKoReading((v) => !v)}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border transition ${
                  showKoReading
                    ? 'bg-sky-600 text-white border-sky-600'
                    : 'bg-white text-[#515154] border-black/10'
                }`}
              >
                발음
              </button>
              <button
                type="button"
                onClick={() => setShowKoTranslation((v) => !v)}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border inline-flex items-center gap-1 transition ${
                  showKoTranslation
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'bg-white text-[#515154] border-black/10'
                }`}
              >
                {isTranslatingRu && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>한국어 번역</span>
              </button>
            </>
          )}
          {showWordStudyTools && (
            <>
              <button
                type="button"
                onClick={() => {
                  setStudyMode((v) => {
                    if (v) {
                      setSelectedWord(null);
                      setWordInfo(null);
                    }
                    return !v;
                  });
                }}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border transition ${
                  studyMode
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-[#515154] border-black/10'
                }`}
              >
                단어 학습
              </button>
              {savedVocab.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowVocabDrawer((v) => !v)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border inline-flex items-center gap-1 transition ${
                    showVocabDrawer
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-amber-500/15 text-amber-800 border-amber-500/30'
                  }`}
                >
                  <Bookmark className="w-3 h-3" />
                  <span>단어장 ({savedVocab.length})</span>
                </button>
              )}
            </>
          )}
        </div>

        {activeHasChords && showChords && (
          <div className="inline-flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setTranspose((t) => Math.max(-6, t - 1))}
              className="w-6 h-6 rounded-lg bg-white border border-black/[0.08] text-xs font-bold text-[#1D1D1F] active:scale-95"
            >
              -
            </button>
            <button
              type="button"
              onClick={() => setTranspose(0)}
              className="px-1.5 h-6 rounded-lg bg-white border border-black/[0.08] text-[10px] font-bold text-[#515154]"
            >
              {transpose === 0 ? '0' : transpose > 0 ? `+${transpose}` : transpose}
            </button>
            <button
              type="button"
              onClick={() => setTranspose((t) => Math.min(6, t + 1))}
              className="w-6 h-6 rounded-lg bg-white border border-black/[0.08] text-xs font-bold text-[#1D1D1F] active:scale-95"
            >
              +
            </button>
          </div>
        )}
      </div>

      {/* Interactive Study Tip Banner */}
      {showWordStudyTools && studyMode && !selectedWord && !showVocabDrawer && (
        <div className="px-3.5 py-1.5 bg-emerald-50/90 border-b border-emerald-500/15 text-[11px] font-medium text-emerald-800 flex items-center justify-between gap-2 shrink-0">
          <span className="truncate">
            {studyLang === 'kk'
              ? '카자흐어 단어를 탭하면 뜻 · 발음을 바로 확인할 수 있어요'
              : '러시아어 단어를 탭하면 뜻 · 발음 · 음성을 바로 학습할 수 있어요'}
          </span>
        </div>
      )}

      {/* Saved Vocabulary Review Drawer */}
      {showWordStudyTools && showVocabDrawer && (
        <div className="bg-amber-50/75 border-b border-amber-500/20 px-3.5 py-2.5 max-h-48 overflow-y-auto space-y-1.5 shrink-0">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-amber-900">
              내 단어장 ({savedVocab.length})
            </span>
            <button
              type="button"
              onClick={() => setShowVocabDrawer(false)}
              className="text-[11px] font-bold text-[#86868B]"
            >
              닫기
            </button>
          </div>
          {savedVocab.map((item) => {
            const itemLang = item.sourceLang ?? 'ru';
            return (
              <div
                key={`${itemLang}:${item.normalized}`}
                className="bg-white rounded-xl px-2.5 py-1.5 border border-amber-500/15 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-[#F5F5F7] text-[#515154]">
                      {itemLang}
                    </span>
                    <span className="text-xs font-extrabold text-[#1D1D1F]">{item.word}</span>
                    <span className="text-[10px] font-semibold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded-md">
                      {item.readingKo}
                    </span>
                    {item.pos && (
                      <span className="text-[10px] font-medium text-[#86868B]">{item.pos}</span>
                    )}
                  </div>
                  <p className="text-[11px] font-semibold text-[#515154] truncate">
                    {item.meaning}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => speakRussianWord(item.word, itemLang)}
                    aria-label="Listen pronunciation"
                    className="w-7 h-7 rounded-lg bg-[#F5F5F7] text-[#1D1D1F] flex items-center justify-center active:scale-95"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSavedVocab(removeSavedRussianWord(item.normalized, itemLang))
                    }
                    aria-label="Remove saved word"
                    className="w-7 h-7 rounded-lg bg-[#FA243C]/10 text-[#FA243C] flex items-center justify-center active:scale-95"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Worship Reader Stanza Cards */}
      <div
        ref={scrollContainerRef}
        onWheel={() => {
          lastManualScrollRef.current = Date.now();
        }}
        onTouchMove={() => {
          lastManualScrollRef.current = Date.now();
        }}
        className={compact
          ? 'flex-1 min-h-0 overflow-y-auto px-2 py-2 space-y-2 leading-[1.24] [overflow-wrap:anywhere]'
          : 'flex-1 overflow-y-auto px-3.5 py-3.5 space-y-3'}
      >
        {!text ? <Loader2 className="mx-auto my-10 animate-spin text-[#FA243C]" /> :
          activeVersion === 'kaynar' && kaynarSong ? (
          kaynarSections.length === 0 ? (
            <p className="text-sm font-medium text-[#86868B] text-center py-10">—</p>
          ) : (
            kaynarSections.map((sec, idx) => {
              const isActive = idx === activeIndex;
              const targetTime = duration > 0 ? (idx / kaynarSections.length) * duration : 0;
              const rawTag =
                sec.label[lang === 'ko' ? 'ko' : 'kk'] || sec.label.kk || sec.label.ko;
              const isChorus = sec.kind === 'chorus';

              return (
                <div
                  key={`${sec.id}-${idx}`}
                  ref={(el) => {
                    stanzaRefs.current[idx] = el;
                  }}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (duration > 0) onSeek(targetTime);
                  }}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && duration > 0) {
                      onSeek(targetTime);
                    }
                  }}
                  className={`w-full text-left rounded-2xl border overflow-hidden transition-all duration-300 ${
                    isActive
                      ? 'border-[#FA243C]/35 bg-[#FFF8F6]/70 shadow-xs'
                      : 'border-black/[0.06] bg-white'
                  }`}
                >
                  {rawTag && (
                    <div className="bg-[#F5F5F7]/80 px-3.5 py-1.5 border-b border-black/[0.04] flex items-center justify-between">
                      <span
                        className={`inline-flex rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                          isChorus
                            ? 'bg-[#1D1D1F] text-white'
                            : 'bg-[#FA243C]/12 text-[#FA243C]'
                        }`}
                      >
                        {rawTag}
                      </span>
                    </div>
                  )}
                  <div className="divide-y divide-black/[0.04]">
                    {sec.lines.map((line, lineIdx) => {
                      const chordSegments =
                        showChords && line.chords
                          ? parseChordedLine(line.chords, transpose, preferFlats)
                          : null;
                      const interactiveKaynar = showWordStudyTools && studyMode;
                      const tokenizedChordSegments =
                        chordSegments && interactiveKaynar
                          ? tokenizeTextWithWordMap(chordSegments)
                          : null;
                      const tokenizedPlainPieces =
                        !chordSegments && interactiveKaynar
                          ? tokenizeTextWithWordMap([{ text: line.kk }])[0]?.pieces ?? []
                          : null;
                      return (
                        <div key={lineIdx} className="px-3.5 py-2.5 space-y-1">
                          {tokenizedChordSegments ? (
                            <div
                              className={`flex flex-wrap items-end leading-snug text-[#1D1D1F] ${FONT_SIZE_CLASSES[fontStep]}`}
                            >
                              {tokenizedChordSegments.map((seg, sIdx) => (
                                <span
                                  key={sIdx}
                                  className="inline-flex flex-col items-start whitespace-pre-wrap"
                                >
                                  <span className="text-[11px] font-extrabold font-mono text-[#FA243C] leading-none mb-1 min-h-[12px]">
                                    {seg.chord || '\u00A0'}
                                  </span>
                                  <span className="font-bold">
                                    {seg.pieces.length > 0
                                      ? renderInteractiveWordPieces(seg.pieces, line.kk, 'kk')
                                      : '\u00A0'}
                                  </span>
                                </span>
                              ))}
                            </div>
                          ) : chordSegments ? (
                            <div
                              className={`flex flex-wrap items-end leading-snug text-[#1D1D1F] ${FONT_SIZE_CLASSES[fontStep]}`}
                            >
                              {chordSegments.map((seg, sIdx) => (
                                <span
                                  key={sIdx}
                                  className="inline-flex flex-col items-start whitespace-pre-wrap"
                                >
                                  <span className="text-[11px] font-extrabold font-mono text-[#FA243C] leading-none mb-1 min-h-[12px]">
                                    {seg.chord || '\u00A0'}
                                  </span>
                                  <span className="font-bold">{seg.text || '\u00A0'}</span>
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p
                              className={`font-bold text-[#1D1D1F] ${FONT_SIZE_CLASSES[fontStep]}`}
                            >
                              {tokenizedPlainPieces
                                ? renderInteractiveWordPieces(tokenizedPlainPieces, line.kk, 'kk')
                                : line.kk}
                            </p>
                          )}
                          {lang === 'ko' && line.reading && (
                            <p className="text-xs font-medium text-sky-700">{line.reading}</p>
                          )}
                          {lang === 'ko' && line.meaning && (
                            <p className="text-xs text-[#6E6E73]">{line.meaning}</p>
                          )}
                          {lang === 'ko' && line.koHymn && (
                            <p className="text-xs font-semibold text-violet-700">
                              {line.koHymn}
                            </p>
                          )}
                          {lang === 'en' && line.en && (
                            <p className="text-xs font-medium italic text-emerald-700">
                              {line.en}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )
        ) : stanzas.length === 0 ? (
          <p className="text-sm font-medium text-[#86868B] text-center py-10">—</p>
        ) : (
          stanzas.map((stanza, idx) => {
            const isActive = idx === activeIndex;
            const targetTime = duration > 0 ? (idx / stanzas.length) * duration : 0;
            const tagInfo = stanza.tag ? formatSectionTag(stanza.tag, lang) : null;

            return (
              <div
                key={`${stanza.tag ?? 's'}-${idx}`}
                ref={(el) => {
                  stanzaRefs.current[idx] = el;
                }}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (duration > 0) onSeek(targetTime);
                }}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && duration > 0) {
                    onSeek(targetTime);
                  }
                }}
                className={compact
                  ? `relative border-l-2 pl-2 pr-0.5 transition-colors ${
                      isActive ? 'border-[#FA243C] bg-[#FFF3F5]' :
                      tagInfo?.isChorus ? 'border-[#FA243C]/50' : 'border-black/10'
                    }`
                  : `w-full text-left rounded-2xl border overflow-hidden transition-all duration-300 ${
                  isActive
                    ? 'border-[#FA243C]/35 bg-[#FFF8F6]/70 shadow-xs'
                    : 'border-black/[0.06] bg-white'
                }`}
              >
                {compact && tagInfo ? (
                  <span className={`block text-[10px] leading-[1.25] font-extrabold tracking-wide uppercase ${
                    tagInfo.isChorus || isActive ? 'text-[#D11E35]' : 'text-[#6E6E73]'
                  }`}>{tagInfo.label}</span>
                ) : tagInfo && (
                  <div className="bg-[#F5F5F7]/80 px-3.5 py-1.5 border-b border-black/[0.04] flex items-center justify-between">
                    <span
                      className={`inline-flex rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                        tagInfo.isChorus
                          ? 'bg-[#1D1D1F] text-white'
                          : 'bg-[#FA243C]/12 text-[#FA243C]'
                      }`}
                    >
                      {tagInfo.label}
                    </span>
                  </div>
                )}
                <div className={compact ? undefined : "divide-y divide-black/[0.04]"}>
                  {stanza.lines.map((line, lineIdx) => {
                    const lineHasChords = showChords && hasInlineChords(line);
                    const chordSegments = lineHasChords
                      ? parseChordedLine(line, transpose, preferFlats)
                      : null;
                    const plainLine = stripChords(line);
                    const interactiveWords = showWordStudyTools && studyMode;
                    const tokenizedChordSegments =
                      chordSegments && interactiveWords
                        ? tokenizeTextWithWordMap(chordSegments)
                        : null;
                    const tokenizedPlainPieces =
                      !chordSegments && interactiveWords
                        ? tokenizeTextWithWordMap([{ text: plainLine }])[0]?.pieces ?? []
                        : null;

                    return (
                      <div key={lineIdx} className={compact ? undefined : "px-3.5 py-2.5 space-y-1"}>
                        {tokenizedChordSegments ? (
                          <div
                            className={compact ? 'flex flex-wrap items-end [&>span]:max-w-full [&>span>span:first-child]:mb-0' :
                              `flex flex-wrap items-end leading-snug text-[#1D1D1F] ${FONT_SIZE_CLASSES[fontStep]}`}
                          >
                            {tokenizedChordSegments.map((seg, sIdx) => (
                              <span
                                key={sIdx}
                                className="inline-flex flex-col items-start whitespace-pre-wrap"
                              >
                                <span className="text-[11px] font-extrabold font-mono text-[#FA243C] leading-none mb-1 min-h-[12px]">
                                  {seg.chord || '\u00A0'}
                                </span>
                                <span className="font-bold">
                                  {seg.pieces.length > 0
                                    ? renderInteractiveWordPieces(seg.pieces, plainLine, studyLang)
                                    : '\u00A0'}
                                </span>
                              </span>
                            ))}
                          </div>
                        ) : chordSegments ? (
                          <div
                            className={compact ? 'flex flex-wrap items-end [&>span]:max-w-full [&>span>span:first-child]:mb-0' :
                              `flex flex-wrap items-end leading-snug text-[#1D1D1F] ${FONT_SIZE_CLASSES[fontStep]}`}
                          >
                            {chordSegments.map((seg, sIdx) => (
                              <span
                                key={sIdx}
                                className="inline-flex flex-col items-start whitespace-pre-wrap"
                              >
                                <span className="text-[11px] font-extrabold font-mono text-[#FA243C] leading-none mb-1 min-h-[12px]">
                                  {seg.chord || '\u00A0'}
                                </span>
                                <span className="font-bold">{seg.text || '\u00A0'}</span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p
                            className={compact
                              ? `tracking-[-0.01em] ${tagInfo?.isChorus ? 'font-bold' : 'font-semibold'}`
                              : `font-bold tracking-[-0.01em] text-[#1D1D1F] ${FONT_SIZE_CLASSES[fontStep]}`}
                          >
                            {tokenizedPlainPieces
                              ? renderInteractiveWordPieces(tokenizedPlainPieces, plainLine, studyLang)
                              : plainLine}
                          </p>
                        )}
                        {showRussianKoTools && showKoReading && plainLine.trim() && (
                          <p className="text-xs font-medium text-sky-700">
                            {transliterateRussianToKorean(plainLine)}
                          </p>
                        )}
                        {showRussianKoTools && showKoTranslation && plainLine.trim() && (
                          ruTranslations[plainLine.trim()] ? (
                            <p className="text-xs text-[#6E6E73]">
                              {ruTranslations[plainLine.trim()]}
                            </p>
                          ) : isTranslatingRu ? (
                            <p className="text-[11px] text-[#86868B] animate-pulse">
                              번역 불러오는 중...
                            </p>
                          ) : translationError && idx === 0 && lineIdx === 0 ? (
                            <p className="text-[11px] text-[#86868B]">
                              번역을 불러오지 못했습니다
                            </p>
                          ) : null
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Pinned Word Study Card (Kazakh & Russian) */}
      {showWordStudyTools && selectedWord && (
        <div
          className="shrink-0 border-t border-black/[0.08] bg-white/95 backdrop-blur-xl shadow-[0_-10px_28px_rgba(0,0,0,0.08)] px-4 py-3.5 space-y-2.5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-[#F5F5F7] text-[#515154]">
                  {selectedWord.sourceLang}
                </span>
                <span className="text-lg font-extrabold text-[#1D1D1F] leading-tight">
                  {wordInfo?.word || selectedWord.word}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 text-[11px] font-bold">
                  {wordInfo?.readingKo || transliterateRussianToKorean(selectedWord.word)}
                </span>
                {wordInfo?.pos && (
                  <span className="px-2 py-0.5 rounded-md bg-[#F5F5F7] text-[#515154] text-[10px] font-bold">
                    {wordInfo.pos}
                  </span>
                )}
              </div>
              {wordInfo?.romanization && (
                <p className="text-[11px] font-mono text-[#86868B]">{wordInfo.romanization}</p>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() =>
                  speakRussianWord(wordInfo?.word || selectedWord.word, selectedWord.sourceLang)
                }
                aria-label="Pronounce word"
                className="w-8 h-8 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center active:scale-95 transition"
              >
                <Volume2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={!wordInfo || !wordInfo.meaning}
                onClick={() => {
                  if (!wordInfo || !wordInfo.meaning) return;
                  setSavedVocab(
                    toggleSavedRussianWord({ ...wordInfo, sourceLang: selectedWord.sourceLang })
                  );
                }}
                aria-label="Save word to vocabulary"
                className={`w-8 h-8 rounded-xl flex items-center justify-center active:scale-95 transition disabled:opacity-40 ${
                  savedVocabSet.has(`${selectedWord.sourceLang}:${selectedWord.normalized}`)
                    ? 'bg-amber-500 text-white'
                    : 'bg-[#F5F5F7] text-[#515154]'
                }`}
              >
                <Bookmark
                  className={`w-4 h-4 ${
                    savedVocabSet.has(`${selectedWord.sourceLang}:${selectedWord.normalized}`)
                      ? 'fill-white'
                      : ''
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedWord(null);
                  setWordInfo(null);
                }}
                aria-label="Close word study"
                className="w-8 h-8 rounded-xl bg-[#F5F5F7] text-[#86868B] flex items-center justify-center active:scale-95 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Primary Korean Meaning */}
          <div className="min-h-[22px] flex items-center">
            {isLookingUpWord && !wordInfo?.meaning ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#86868B]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                <span>뜻을 찾는 중...</span>
              </span>
            ) : wordLookupError && !wordInfo?.meaning ? (
              <span className="text-xs font-medium text-[#86868B]">
                단어 뜻을 불러오지 못했습니다
              </span>
            ) : (
              <p className="text-sm font-extrabold text-emerald-700">{wordInfo?.meaning}</p>
            )}
          </div>

          {wordInfo?.note && (
            <p className="text-[11px] font-medium text-[#515154] bg-emerald-50/70 border border-emerald-500/15 rounded-lg px-2.5 py-1">
              {wordInfo.note}
            </p>
          )}

          {wordInfo?.dictEntries && wordInfo.dictEntries.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {wordInfo.dictEntries.slice(0, 2).map((entry, eIdx) => (
                <span
                  key={eIdx}
                  className="text-[10px] font-medium text-[#515154] bg-[#F5F5F7] rounded-lg px-2 py-0.5"
                >
                  <strong className="text-[#1D1D1F]">{entry.pos}:</strong>{' '}
                  {entry.terms.join(', ')}
                </span>
              ))}
            </div>
          )}

          {/* Sentence Context */}
          <div className="bg-[#F5F5F7] rounded-xl px-3 py-2 space-y-0.5">
            <p className="text-xs font-bold text-[#1D1D1F]">{selectedWord.contextLine}</p>
            {ruTranslations[selectedWord.contextLine.trim()] && (
              <p className="text-[11px] text-[#6E6E73]">
                {ruTranslations[selectedWord.contextLine.trim()]}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
