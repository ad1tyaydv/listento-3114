import { useEffect, useRef, useState, useCallback } from 'react';
import { Song, PlaybackState } from '../lib/api';

declare global {
  interface Window {
    YT: any;
    onYouTubeIframeAPIReady: () => void;
  }
}

interface Props {
  currentSong: Song | null;
  playback: PlaybackState | null;
  onPlayPause: (isPlaying: boolean) => void;
  onNext: () => void;
  onPrev: () => void;
  onTimeUpdate: (time: number) => void;
  onEnded: () => void;
  isNewJoin?: boolean;
}

let ytApiLoaded = false;

function loadYTApi(): Promise<void> {
  if (ytApiLoaded || window.YT) return Promise.resolve();
  return new Promise((resolve) => {
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
    window.onYouTubeIframeAPIReady = () => {
      ytApiLoaded = true;
      resolve();
    };
  });
}

export function NowPlaying({ currentSong, playback, onPlayPause, onNext, onPrev, onTimeUpdate, onEnded }: Props) {
  const playerRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [playerReady, setPlayerReady] = useState(false);
  const [localTime, setLocalTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(80);
  const [isSeeking, setIsSeeking] = useState(false);
  const timeIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastSyncRef = useRef<number>(0);
  const lastSeekRef = useRef<number>(0);
  const playbackRef = useRef(playback);
  const isPlaying = (playback?.isPlaying ?? 0) === 1;

  useEffect(() => { playbackRef.current = playback; }, [playback]);

  const destroyPlayer = useCallback(() => {
    if (playerRef.current) {
      try { playerRef.current.destroy(); } catch {}
      playerRef.current = null;
      setPlayerReady(false);
    }
  }, []);

  const createPlayer = useCallback(async (videoId: string) => {
    destroyPlayer();
    await loadYTApi();
    let attempts = 0;
    while (!window.YT?.Player && attempts < 50) {
      await new Promise(r => setTimeout(r, 100));
      attempts++;
    }
    if (!window.YT?.Player) return;

    const containerId = 'yt-player-hidden';
    let el = document.getElementById(containerId);
    if (!el) {
      el = document.createElement('div');
      el.id = containerId;
      document.body.appendChild(el);
    }

    playerRef.current = new window.YT.Player(containerId, {
      videoId,
      playerVars: {
        autoplay: 0,
        controls: 0,
        disablekb: 1,
        fs: 0,
        modestbranding: 1,
        origin: window.location.origin,
      },
      events: {
        onReady: (e: any) => {
          e.target.setVolume(volume);
          const dur = e.target.getDuration?.() || 0;
          if (dur) setDuration(dur);

          const pb = playbackRef.current;
          if (pb && pb.currentTime > 0) {
            const elapsedSec = pb.isPlaying === 1
              ? (Date.now() - pb.updatedAt) / 1000
              : 0;
            const seekTo = Math.min(pb.currentTime + elapsedSec, dur || 99999);
            e.target.seekTo(seekTo, true);
            setLocalTime(seekTo);
          }

          setPlayerReady(true);
        },
        onStateChange: (e: any) => {
          if (e.data === window.YT.PlayerState.ENDED) {
            onEnded();
          }
          if (e.data === window.YT.PlayerState.PLAYING) {
            const dur = playerRef.current?.getDuration?.() || 0;
            if (dur) setDuration(dur);
          }
        },
      },
    });
  }, [volume, onEnded, destroyPlayer]);

  useEffect(() => {
    if (!currentSong) { destroyPlayer(); return; }
    createPlayer(currentSong.youtubeId);
    setLocalTime(0);
    lastSyncRef.current = 0;
  }, [currentSong?.youtubeId]);

  useEffect(() => {
    if (!playerReady || !playerRef.current || !playback) return;
    const now = Date.now();
    if (now - lastSyncRef.current < 800) return;
    if (now - lastSeekRef.current < 2000) return;

    const elapsedSec = playback.isPlaying === 1
      ? (now - playback.updatedAt) / 1000
      : 0;
    const expectedTime = playback.currentTime + elapsedSec;
    const localCurrent = playerRef.current.getCurrentTime?.() || 0;
    const drift = Math.abs(localCurrent - expectedTime);

    if (drift > 3 && !isSeeking) {
      playerRef.current.seekTo?.(expectedTime, true);
    }

    if (isPlaying) {
      playerRef.current.playVideo?.();
    } else {
      playerRef.current.pauseVideo?.();
    }
  }, [isPlaying, playerReady, playback, isSeeking]);

  useEffect(() => {
    if (playerRef.current && playerReady) {
      playerRef.current.setVolume?.(volume);
    }
  }, [volume, playerReady]);

  const lastServerSyncRef = useRef<number>(0);
  useEffect(() => {
    if (timeIntervalRef.current) clearInterval(timeIntervalRef.current);
    timeIntervalRef.current = setInterval(() => {
      if (playerRef.current && playerReady) {
        const dur = playerRef.current.getDuration?.() || 0;
        if (dur) setDuration(dur);
        if (!isSeeking) {
          const t = playerRef.current.getCurrentTime?.() || 0;
          setLocalTime(t);
          if (isPlaying && t > 0 && Date.now() - lastServerSyncRef.current > 3000) {
            lastServerSyncRef.current = Date.now();
            onTimeUpdate(Math.floor(t));
          }
        }
      }
    }, 500);
    return () => { if (timeIntervalRef.current) clearInterval(timeIntervalRef.current); };
  }, [playerReady, isPlaying, isSeeking, onTimeUpdate]);

  const handlePlayPause = () => {
    lastSyncRef.current = Date.now();
    if (isPlaying) {
      playerRef.current?.pauseVideo?.();
    } else {
      playerRef.current?.playVideo?.();
    }
    onPlayPause(!isPlaying);
  };

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLocalTime(parseFloat(e.target.value));
  };

  const handleSeekCommit = (e: React.ChangeEvent<HTMLInputElement> | React.MouseEvent<HTMLInputElement> | React.TouchEvent<HTMLInputElement>) => {
    const t = parseFloat((e.target as HTMLInputElement).value);
    setIsSeeking(false);
    lastSyncRef.current = Date.now();
    lastSeekRef.current = Date.now();
    playerRef.current?.seekTo?.(t, true);
    onTimeUpdate(t);
  };

  const formatTime = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  const progress = duration > 0 ? (localTime / duration) * 100 : 0;

  return (
    <div className="flex flex-col items-center" ref={containerRef}>
      {/* Hidden YouTube player */}
      <div style={{ position: 'fixed', top: -9999, left: -9999, width: 1, height: 1, overflow: 'hidden' }}>
        <div id="yt-player-hidden" />
      </div>

      {currentSong ? (
        <>
          {/* Vinyl disc */}
          <div className="relative mb-6">
            <div
              className={`w-56 h-56 md:w-64 md:h-64 rounded-full overflow-hidden border-8 border-[#1a1a1a] shadow-2xl ${
                isPlaying ? 'vinyl-spin' : 'vinyl-spin-paused'
              }`}
              style={{
                boxShadow: isPlaying
                  ? '0 0 50px rgba(163,230,53,0.2), 0 20px 60px rgba(0,0,0,0.6)'
                  : '0 20px 60px rgba(0,0,0,0.5)',
              }}
            >
              <img
                src={currentSong.thumbnail}
                alt={currentSong.title}
                className="w-full h-full object-cover"
                onError={e => (e.currentTarget.src = `https://img.youtube.com/vi/${currentSong.youtubeId}/hqdefault.jpg`)}
              />
            </div>
            {/* Center hole */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="w-8 h-8 rounded-full bg-[#0a0a0a] border-2 border-[#262626]" />
            </div>
            {isPlaying && (
              <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 flex items-end gap-0.5 h-6">
                {[1,2,3,4,5].map(i => <div key={i} className="wave-bar" />)}
              </div>
            )}
          </div>

          {/* Title */}
          <div className="text-center mb-6 px-4 max-w-xs">
            <h2 className="text-lg font-bold text-white line-clamp-2 leading-tight mb-1 tracking-tight">
              {currentSong.title}
            </h2>
            <p className="text-white/35 text-xs font-medium">
              Added by {currentSong.addedBy}
            </p>
          </div>

          {/* Progress */}
          <div className="w-full max-w-xs mb-2">
            <input
              type="range"
              className="progress-slider"
              min={0}
              max={duration || 100}
              step={0.5}
              value={localTime}
              onChange={handleSeekChange}
              onMouseDown={() => setIsSeeking(true)}
              onTouchStart={() => setIsSeeking(true)}
              onMouseUp={handleSeekCommit}
              onTouchEnd={handleSeekCommit}
              style={{
                background: `linear-gradient(to right, #a3e635 ${progress}%, #262626 ${progress}%)`,
              }}
            />
            <div className="flex justify-between mt-1">
              <span className="text-white/30 text-xs font-medium">{formatTime(localTime)}</span>
              <span className="text-white/30 text-xs font-medium">{duration ? formatTime(duration) : '--:--'}</span>
            </div>
          </div>

          {/* Controls */}
          <div className="flex items-center gap-6 mb-6">
            <button
              onClick={onPrev}
              className="text-white/30 hover:text-white transition-colors cursor-pointer"
              title="Previous"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M6 6h2v12H6zm3.5 6 8.5 6V6z"/>
              </svg>
            </button>
            <button
              onClick={handlePlayPause}
              className="w-14 h-14 rounded-full bg-[#a3e635] hover:bg-[#bef264] text-black flex items-center justify-center transition-all shadow-lg hover:scale-105 cursor-pointer"
              style={{ boxShadow: '0 4px 20px rgba(163,230,53,0.25)' }}
            >
              {isPlaying ? (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>
                </svg>
              ) : (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" style={{ marginLeft: 2 }}>
                  <path d="M8 5v14l11-7z"/>
                </svg>
              )}
            </button>
            <button
              onClick={onNext}
              className="text-white/30 hover:text-white transition-colors cursor-pointer"
              title="Next"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M6 18l8.5-6L6 6v12zm2-8.14 5.43 3.89-5.43 3.89V9.86zM16 6h2v12h-2z"/>
              </svg>
            </button>
          </div>

          {/* Volume */}
          <div className="flex items-center gap-3 w-full max-w-xs">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" className="text-white/25 shrink-0">
              <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/>
            </svg>
            <input
              type="range"
              className="progress-slider flex-1"
              min={0} max={100} step={1}
              value={volume}
              onChange={e => setVolume(parseInt(e.target.value))}
              style={{ background: `linear-gradient(to right, #737373 ${volume}%, #262626 ${volume}%)` }}
            />
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" className="text-white/25 shrink-0">
              <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>
            </svg>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center w-full py-16 text-center">
          <div className="w-36 h-36 rounded-full border-2 border-dashed border-[#262626] flex items-center justify-center mb-6">
            <svg width="52" height="52" viewBox="0 0 24 24" fill="#404040">
              <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/>
            </svg>
          </div>
          <p className="text-white/30 text-base font-semibold">No song playing</p>
          <p className="text-white/20 text-sm mt-1 font-medium">Add songs to the queue to get started</p>
        </div>
      )}
    </div>
  );
}
