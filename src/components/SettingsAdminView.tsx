import { useEffect, useState, type FormEvent } from 'react';
import { BookOpen, Check, ChevronRight, CloudUpload, Code2, Download, HardDrive, LogOut, Mail, Music2, Play, RefreshCw, RotateCcw, ShieldCheck, Smartphone, Trash2, Trophy } from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import type { TranslationStrings } from '../i18n/translations';
import {
  adminApproveSong,
  adminDeleteSong,
  adminFetchReports,
  adminResolveReport,
  signInAdmin,
  signInWithGoogle,
  signOutAdmin,
} from '../lib/supabase';
import { useSongText } from '../hooks/useSongText';
import { getWeeklyChartInfo } from '../lib/localDb';
import type { Song, SongReport } from '../types';

interface SettingsAdminViewProps {
  t: TranslationStrings;
  session: Session | null;
  isAdmin: boolean;
  localUserEmail: string | null;
  offlineCount: number;
  offlineBytes: number;
  songs: Song[];
  showKaynarTab: boolean;
  onToggleKaynarTab: (next: boolean) => void;
  showKeyFilter: boolean;
  onToggleKeyFilter: (next: boolean) => void;
  onClearOffline: () => Promise<void>;
  onSessionChange: (session: Session | null) => void;
  onLocalSignOut: () => void;
  onRefreshSongs: () => Promise<void>;
  onOpenNotice: () => void;
  onNavigateTab: (tab: 'chart' | 'offline' | 'upload') => void;
  onOpenFlipMode: () => void;
  onResetWeeklyChart: () => void;
  likedCount: number;
  onResetLikedSongs: () => void;
  onPreviewSong?: (song: Song) => void;
}

export function SettingsAdminView({
  t,
  session,
  isAdmin,
  localUserEmail,
  offlineCount,
  offlineBytes,
  songs,
  showKaynarTab,
  onToggleKaynarTab,
  showKeyFilter,
  onToggleKeyFilter,
  onClearOffline,
  onSessionChange,
  onLocalSignOut,
  onRefreshSongs,
  onOpenNotice,
  onNavigateTab,
  onOpenFlipMode,
  onResetWeeklyChart,
  likedCount,
  onResetLikedSongs,
  onPreviewSong,
}: SettingsAdminViewProps) {
  const [email, setEmail] = useState('junbaehyun.kz@gmail.com');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [reports, setReports] = useState<SongReport[]>([]);
  const [dombraTapCount, setDombraTapCount] = useState(0);
  const [confirmResetLiked, setConfirmResetLiked] = useState(false);
  const [adminActionError, setAdminActionError] = useState<string | null>(null);
  const [isRefreshingAdmin, setIsRefreshingAdmin] = useState(false);
  const [devSettingsOpen, setDevSettingsOpen] = useState(
    () => sessionStorage.getItem('kwp_dev_mode') === 'true'
  );

  const setDevOpen = (next: boolean) => {
    setDevSettingsOpen(next);
    sessionStorage.setItem('kwp_dev_mode', String(next));
  };

  const handleDombraTap = () => {
    const next = dombraTapCount + 1;
    if (next >= 5) {
      setDevOpen(!devSettingsOpen);
      setDombraTapCount(0);
    } else {
      setDombraTapCount(next);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      void adminFetchReports().then(setReports);
    }
  }, [isAdmin]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true);
    setAuthError(null);
    const { session: newSession, error } = await signInAdmin(email.trim(), password);
    setIsLoggingIn(false);
    if (error) {
      setAuthError(error);
    } else {
      onSessionChange(newSession);
      setPassword('');
    }
  };

  const handleLogout = async () => {
    await signOutAdmin();
    onSessionChange(null);
    onLocalSignOut();
    setReports([]);
  };

  const pendingSongs = songs.filter((s) => s.status === 'pending');
  const publishedUploadedSongs = songs.filter(
    (s) =>
      s.status === 'published' &&
      (s.uploaded_by !== 'developer' ||
        /^[0-9a-f-]{36}$/i.test(s.id) ||
        s.id.startsWith('local-'))
  );
  const sizeMb = (offlineBytes / (1024 * 1024)).toFixed(1);
  const { nextResetAt } = getWeeklyChartInfo();
  const nextResetLabel = new Date(nextResetAt).toLocaleDateString();

  return (
    <div className="space-y-4">
      {/* Navigation Shortcuts (Chart, Offline Library, Upload) */}
      <div className="bg-[#F5F5F7] rounded-2xl divide-y divide-black/[0.06] overflow-hidden">
        <button
          type="button"
          onClick={() => onNavigateTab('chart')}
          className="w-full px-4 py-3 flex items-center justify-between text-left active:bg-black/5 transition"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#FA243C]/12 text-[#FA243C] flex items-center justify-center shrink-0">
              <Trophy className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1D1D1F]">{t.tabChart}</p>
              <p className="text-[11px] text-[#86868B] truncate">7d reset · {nextResetLabel}</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#86868B] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('offline')}
          className="w-full px-4 py-3 flex items-center justify-between text-left active:bg-black/5 transition"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#34C759]/12 text-[#34C759] flex items-center justify-center shrink-0">
              <Download className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1D1D1F]">{t.tabOffline}</p>
              <p className="text-[11px] text-[#86868B]">{offlineCount} MP3 · {sizeMb} MB</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#86868B] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('upload')}
          className="w-full px-4 py-3 flex items-center justify-between text-left active:bg-black/5 transition"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
              <CloudUpload className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1D1D1F]">{t.tabUpload}</p>
              <p className="text-[11px] text-[#86868B] truncate">{t.uploadSubtitle}</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#86868B] shrink-0" />
        </button>

        <button
          type="button"
          onClick={onOpenFlipMode}
          className="w-full px-4 py-3 flex items-center justify-between text-left active:bg-black/5 transition"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#AF52DE]/12 text-[#AF52DE] flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1D1D1F]">Galaxy Z Flip Cover Mode</p>
              <p className="text-[11px] text-[#86868B]">Beta · Cover screen layout & Wake Lock</p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#86868B] shrink-0" />
        </button>

        <div className="w-full px-4 py-3 flex items-center justify-between text-left">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#FA243C]/12 text-[#FA243C] flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1D1D1F] truncate">{t.tabKaynar} (바컷 카이나르)</p>
              <p className="text-[11px] text-[#86868B] truncate">Show on bottom navigation bar</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={showKaynarTab}
            onClick={() => onToggleKaynarTab(!showKaynarTab)}
            className={`w-11 h-6 rounded-full p-0.5 transition shrink-0 ${
              showKaynarTab ? 'bg-[#34C759]' : 'bg-black/15'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                showKaynarTab ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="w-full px-4 py-3 flex items-center justify-between text-left">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-[#FF9500]/12 text-[#FF9500] flex items-center justify-center shrink-0">
              <Music2 className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1D1D1F] truncate">Guitar Key Filter (코드 키 필터)</p>
              <p className="text-[11px] text-[#86868B] truncate">Show key filter bar on song list</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={showKeyFilter}
            onClick={() => onToggleKeyFilter(!showKeyFilter)}
            className={`w-11 h-6 rounded-full p-0.5 transition shrink-0 ${
              showKeyFilter ? 'bg-[#34C759]' : 'bg-black/15'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                showKeyFilter ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Weekly Chart Reset Control */}
      <div className="bg-[#F5F5F7] rounded-2xl p-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold text-[#1D1D1F]">{t.tabChart} (7d)</p>
          <p className="text-[11px] text-[#86868B]">Next auto-refresh: {nextResetLabel}</p>
        </div>
        <button
          type="button"
          onClick={onResetWeeklyChart}
          className="px-3 py-1.5 rounded-xl bg-white border border-black/[0.06] text-xs font-semibold text-[#FA243C] flex items-center gap-1.5 shrink-0 active:bg-black/5"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset</span>
        </button>
      </div>

      {/* Liked Songs / My Playlist Reset Control */}
      <div className="bg-[#F5F5F7] rounded-2xl p-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold text-[#1D1D1F] truncate">♥ {t.myPlaylistTitle}</p>
          <p className="text-[11px] text-[#86868B]">{likedCount} songs</p>
        </div>
        <button
          type="button"
          disabled={likedCount === 0}
          onClick={() => {
            if (!confirmResetLiked) {
              setConfirmResetLiked(true);
              window.setTimeout(() => setConfirmResetLiked(false), 3000);
              return;
            }
            onResetLikedSongs();
            setConfirmResetLiked(false);
          }}
          className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 transition disabled:opacity-40 ${
            confirmResetLiked
              ? 'bg-[#FA243C] text-white border border-[#FA243C]'
              : 'bg-white border border-black/[0.06] text-[#FA243C] active:bg-black/5'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{confirmResetLiked ? 'Confirm?' : 'Reset'}</span>
        </button>
      </div>

      {/* About Us Card with Kazakh Dombra Icon (Tap 5x for Dev Settings) */}
      <div className="bg-[#FAF7F2] border border-[#E5DEC9] rounded-2xl p-4 flex items-center gap-3.5">
        <button
          type="button"
          onClick={handleDombraTap}
          aria-label="About Us — Kazakh Dombra"
          className="w-12 h-12 rounded-2xl bg-white border border-[#E5DEC9] flex items-center justify-center shrink-0 shadow-xs active:scale-95 transition"
        >
          <svg viewBox="0 0 64 64" className="w-8 h-8" fill="none">
            {/* Dombra Neck & Crossbar */}
            <path d="M32 6 V34" stroke="#1D1D1F" strokeWidth="2.6" strokeLinecap="round" />
            <path d="M26 12 H38" stroke="#FA243C" strokeWidth="2.2" strokeLinecap="round" />
            {/* Dombra Pear Body */}
            <path
              d="M32 24 C42 24 47 33 46 43 C45 53 39 58 32 58 C25 58 19 53 18 43 C17 33 22 24 32 24 Z"
              fill="#FA243C"
              fillOpacity="0.12"
              stroke="#FA243C"
              strokeWidth="2.4"
            />
            {/* Soundhole */}
            <circle cx="32" cy="41" r="5" fill="#FFFFFF" stroke="#D99B26" strokeWidth="2" />
            <circle cx="32" cy="41" r="1.6" fill="#FA243C" />
            {/* Two Dombra Strings */}
            <path d="M30.8 8 V52 M33.2 8 V52" stroke="#1D1D1F" strokeWidth="0.8" strokeOpacity="0.4" />
          </svg>
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold text-[#1D1D1F]">About Us · {t.brand}</p>
          <p className="text-[11px] text-[#515154] leading-relaxed mt-0.5">
            Қазақ тіліндегі мадақтау әндері · Kazakh Worship Player v1.0
          </p>
        </div>
      </div>

      {/* Hidden Dev Settings (Revealed by tapping Dombra icon 5 times) */}
      {devSettingsOpen && (
        <div className="bg-[#1D1D1F] text-white rounded-2xl p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold flex items-center gap-1.5">
              <Code2 className="w-4 h-4 text-[#FA243C]" />
              <span>Dev Settings</span>
            </h3>
            <button
              type="button"
              onClick={() => setDevOpen(false)}
              className="text-[11px] text-white/60 hover:text-white"
            >
              Hide
            </button>
          </div>
        </div>
      )}

      {/* Copyright & Contact Card */}
      <div className="bg-[#FFF8F6] border border-[#FA243C]/15 rounded-2xl p-4 space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold text-[#FA243C]">{t.bannerTitle}</h3>
          <button
            type="button"
            onClick={onOpenNotice}
            className="text-xs font-bold text-[#FA243C] underline"
          >
            {t.reportSubmitBtn}
          </button>
        </div>
        <p className="text-xs text-[#515154] leading-relaxed">{t.noticeModalBody}</p>
        <p className="text-xs font-semibold text-[#1D1D1F] flex items-center gap-1.5 pt-1">
          <Mail className="w-3.5 h-3.5 text-[#FA243C]" />
          <span>{t.contactEmailLabel}</span>
          <a href="mailto:junbaehyun.kz@gmail.com" className="text-[#FA243C] underline">
            junbaehyun.kz@gmail.com
          </a>
        </p>
      </div>

      {/* Offline Storage Card */}
      <div className="bg-[#F5F5F7] rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[#34C759]" />
            <span className="text-xs font-bold text-[#1D1D1F]">{t.storageCardTitle}</span>
          </div>
          <span className="text-xs font-mono text-[#86868B]">
            {offlineCount} MP3 · {sizeMb} MB
          </span>
        </div>

        {offlineCount > 0 && (
          <button
            type="button"
            onClick={() => void onClearOffline()}
            className="w-full py-2 rounded-xl bg-white border border-black/[0.06] text-xs font-semibold text-[#FA243C] active:bg-black/5"
          >
            {t.storageClearBtn}
          </button>
        )}
      </div>

      {/* Account & Admin Approval Panel */}
      <div className="bg-[#F5F5F7] rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold text-[#1D1D1F] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#FA243C]" />
            <span>{isAdmin ? t.adminSectionTitle : session || localUserEmail ? t.authAccountTitle : t.adminSectionTitle}</span>
          </h3>
          {(session || localUserEmail) && (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="text-xs font-semibold text-[#FA243C] flex items-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t.adminLogoutBtn}</span>
            </button>
          )}
        </div>

        {!session && !localUserEmail ? (
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={isLoggingIn}
              onClick={async () => {
                setAuthError(null);
                setIsLoggingIn(true);
                try {
                  const { error } = await signInWithGoogle();
                  if (error) setAuthError(error);
                } finally {
                  setIsLoggingIn(false);
                }
              }}
              className="w-full py-2.5 px-3 rounded-xl bg-white text-[#1D1D1F] text-xs font-bold border border-black/[0.08] flex items-center justify-center gap-2 active:opacity-80 transition disabled:opacity-60"
            >
              <span>{t.authGoogleBtn}</span>
            </button>

            <form onSubmit={handleLogin} className="space-y-2">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t.adminEmailPlaceholder}
                className="w-full bg-white rounded-xl px-3.5 py-2.5 text-xs border border-black/[0.06] focus:outline-none"
              />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t.adminPasswordPlaceholder}
                className="w-full bg-white rounded-xl px-3.5 py-2.5 text-xs border border-black/[0.06] focus:outline-none"
              />
              {authError && <p className="text-xs text-[#FA243C] font-medium">{authError}</p>}
              <button
                type="submit"
                disabled={isLoggingIn}
                className="w-full py-2.5 rounded-xl bg-[#1D1D1F] text-white text-xs font-bold active:opacity-85 transition"
              >
                {isLoggingIn ? '...' : t.adminLoginBtn}
              </button>
            </form>
          </div>
        ) : !isAdmin ? (
          <div className="space-y-2">
            <p className="text-xs text-[#34C759] font-semibold">
              ✓ {t.adminLoggedInAs} {session?.user.email ?? localUserEmail}
            </p>
            <button
              type="button"
              onClick={() => onNavigateTab('upload')}
              className="w-full py-2 rounded-xl bg-white border border-black/[0.06] text-xs font-bold text-[#1D1D1F] flex items-center justify-center gap-1.5 active:bg-black/5"
            >
              <CloudUpload className="w-3.5 h-3.5 text-[#007AFF]" />
              <span>{t.tabUpload}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-[#34C759] font-semibold truncate">
                ✓ {t.adminLoggedInAs} {session?.user.email}
              </p>
              <button
                type="button"
                disabled={isRefreshingAdmin}
                onClick={async () => {
                  setIsRefreshingAdmin(true);
                  setAdminActionError(null);
                  try {
                    await onRefreshSongs();
                  } finally {
                    setIsRefreshingAdmin(false);
                  }
                }}
                aria-label="Refresh pending queue"
                className="p-1.5 rounded-lg bg-white border border-black/[0.06] text-[#1D1D1F] active:scale-95 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingAdmin ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {adminActionError && (
              <div className="rounded-xl bg-[#FA243C]/10 text-[#FA243C] px-3 py-2 text-[11px] font-semibold">
                {adminActionError}
              </div>
            )}

            {/* Pending Approval Queue */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-[#1D1D1F]">{t.adminPendingTitle}</h4>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#FA243C]/12 text-[#FA243C]">
                  {pendingSongs.length}
                </span>
              </div>

              {pendingSongs.length === 0 ? (
                <p className="text-[11px] text-[#86868B] bg-white rounded-xl px-3 py-2.5 border border-black/[0.04]">
                  No pending songs waiting for approval.
                </p>
              ) : (
                pendingSongs.map((s) => (
                  <div key={s.id} className="bg-white rounded-xl p-3 space-y-2 border border-black/[0.05]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-[#1D1D1F] truncate">{s.title}</span>
                          {s.lang && (
                            <span className="px-1.5 py-0.5 rounded bg-[#F5F5F7] text-[9px] font-extrabold uppercase text-[#515154]">
                              {s.lang}
                            </span>
                          )}
                          {s.song_key && (
                            <span className="px-1.5 py-0.5 rounded bg-[#F5F5F7] text-[9px] font-bold text-[#1D1D1F]">
                              {s.song_key}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#86868B] truncate">
                          {s.is_unknown_author ? t.unknownAuthor : s.artist} ·{' '}
                          {s.audio_url ? 'Audio' : 'Lyrics only'} · {s.uploaded_by}
                        </p>
                      </div>
                    </div>

                    <PendingLyrics song={s} />

                    <div className="flex items-center gap-1.5">
                      {s.audio_url && onPreviewSong && (
                        <button
                          type="button"
                          onClick={() => onPreviewSong(s)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#F5F5F7] text-[#1D1D1F] text-[11px] font-bold flex items-center gap-1 active:scale-95"
                        >
                          <Play className="w-3 h-3 fill-[#1D1D1F]" />
                          <span>Preview</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          setAdminActionError(null);
                          try {
                            await adminApproveSong(s.id);
                            await onRefreshSongs();
                          } catch (err) {
                            setAdminActionError(
                              err instanceof Error ? err.message : 'Approve failed'
                            );
                          }
                        }}
                        className="flex-1 py-1.5 rounded-lg bg-[#34C759] text-white text-[11px] font-bold active:opacity-85"
                      >
                        ✓ {t.adminApproveBtn}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setAdminActionError(null);
                          try {
                            await adminDeleteSong(s.id, s.storage_path);
                            await onRefreshSongs();
                          } catch (err) {
                            setAdminActionError(
                              err instanceof Error ? err.message : 'Delete failed'
                            );
                          }
                        }}
                        aria-label={t.adminDeleteBtn}
                        className="px-2.5 py-1.5 rounded-lg bg-[#FA243C]/10 text-[#FA243C] active:scale-95"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Community / Cloud Published Songs Quick Delete */}
            {publishedUploadedSongs.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="text-xs font-bold text-[#1D1D1F]">
                  Community / Cloud ({publishedUploadedSongs.length})
                </h4>
                <div className="max-h-40 overflow-y-auto space-y-1.5">
                  {publishedUploadedSongs.map((s) => (
                    <div key={s.id} className="bg-white rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                      <span className="text-xs font-medium truncate">{s.title}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          setAdminActionError(null);
                          try {
                            await adminDeleteSong(s.id, s.storage_path);
                            await onRefreshSongs();
                          } catch (err) {
                            setAdminActionError(
                              err instanceof Error ? err.message : 'Delete failed'
                            );
                          }
                        }}
                        className="text-xs text-[#FA243C] font-semibold flex items-center gap-1 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t.adminDeleteBtn}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Reports & Messages Inbox */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[#1D1D1F]">
                {t.adminInboxTitle} ({reports.length})
              </h4>
              {reports.length === 0 ? (
                <p className="text-xs text-[#86868B]">—</p>
              ) : (
                <div className="space-y-2">
                  {reports.map((rep) => (
                    <div key={rep.id} className="bg-white rounded-xl p-3 space-y-1.5 border border-black/[0.04]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#FA243C] truncate">{rep.song_title}</span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-[#F5F5F7] text-[#86868B]">
                          {rep.status}
                        </span>
                      </div>
                      <p className="text-xs text-[#1D1D1F]">{rep.message}</p>
                      <div className="flex items-center justify-between text-xs text-[#86868B]">
                        <span>{rep.reporter_contact}</span>
                        {rep.status !== 'resolved' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await adminResolveReport(rep.id);
                              setReports(await adminFetchReports());
                            }}
                            className="text-[#34C759] font-bold flex items-center gap-0.5"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{t.adminResolveBtn}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function PendingLyrics({ song }: { song: Song }) {
  const text = useSongText(song.id, undefined, song.lyrics);
  return text?.lyrics ? (
    <p className="text-[11px] text-[#515154] line-clamp-2 bg-[#F5F5F7] rounded-lg px-2.5 py-1.5">
      {text.lyrics}
    </p>
  ) : null;
}
