import { useState, useRef, useEffect, useCallback } from 'react';
import { Song, api } from '../lib/api';
import { Button } from './ui/button';

interface Props {
  queue: Song[];
  currentSongId: string | null;
  onPlay: (songId: string) => void;
  onDelete: (songId: string) => void;
  onReorder: (songs: Song[]) => void;
  onAddSong: () => void;
  onUpvote: (songId: string) => Promise<{ votes: number | null; alreadyVoted?: boolean } | null>;
  groupId: string;
  onUpvoteWebSocket?: (msg: any) => void;
}

// Read the stable voter token from localStorage (same one useRoom uses)
function getVoterToken(): string {
  const key = 'groove_voter_token';
  let token = localStorage.getItem(key);
  if (!token) {
    token = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    localStorage.setItem(key, token);
  }
  return token;
}

// Per-room voted set persisted in localStorage: groove_voted_<groupId>
function getVotedSet(groupId: string): Set<string> {
  try {
    const raw = localStorage.getItem(`groove_voted_${groupId}`);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch { return new Set(); }
}
function saveVotedSet(groupId: string, set: Set<string>) {
  localStorage.setItem(`groove_voted_${groupId}`, JSON.stringify([...set]));
}

export function Queue({ queue, currentSongId, onPlay, onDelete, onReorder, onAddSong, onUpvote, groupId, onUpvoteWebSocket }: Props) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const dragItemRef = useRef<number | null>(null);

  // Extract groupId from first song (all songs share it)
  const actualGroupId = groupId || (queue[0]?.groupId ?? '');

  const [voted, setVoted] = useState<Set<string>>(new Set());
  const [optimisticVotes, setOptimisticVotes] = useState<Record<string, number>>({});
  // Track server votes separately for real-time updates
  const [serverVotes, setServerVotes] = useState<Record<string, number>>({});
  const lastPollRef = useRef<number>(0);

  // Load persisted voted set on mount / groupId change
  useEffect(() => {
    if (actualGroupId) setVoted(getVotedSet(actualGroupId));
  }, [actualGroupId]);

  // Poll for vote updates every 500ms
  useEffect(() => {
    if (!actualGroupId) return;
    
    const poll = setInterval(async () => {
      try {
        const updatedSongs = await api.getVotesSince(actualGroupId, lastPollRef.current);
        if (updatedSongs.length > 0) {
          lastPollRef.current = Date.now();
          // Update server votes cache
          const newServerVotes: Record<string, number> = { ...serverVotes };
          for (const song of updatedSongs) {
            newServerVotes[song.id] = song.votes ?? 0;
          }
          setServerVotes(newServerVotes);
        }
      } catch (err) {
        console.error('Failed to fetch vote updates:', err);
      }
    }, 500);

    return () => clearInterval(poll);
  }, [actualGroupId]);

  const handleDragStart = (e: React.DragEvent, idx: number) => {
    dragItemRef.current = idx;
    setDragIdx(idx);
    e.dataTransfer.effectAllowed = 'move';
  };
  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    setDragOverIdx(idx);
  };
  const handleDrop = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    const from = dragItemRef.current;
    if (from === null || from === idx) { resetDrag(); return; }
    const reordered = [...queue];
    const [moved] = reordered.splice(from, 1);
    reordered.splice(idx, 0, moved);
    onReorder(reordered);
    resetDrag();
  };
  const resetDrag = () => {
    setDragIdx(null);
    setDragOverIdx(null);
    dragItemRef.current = null;
  };

  const handleUpvote = async (e: React.MouseEvent, song: Song) => {
    e.stopPropagation();
    if (voted.has(song.id)) return;

    // Optimistic update
    const current = getVotes(song);
    setOptimisticVotes(prev => ({ ...prev, [song.id]: current + 1 }));
    const newVoted = new Set(voted).add(song.id);
    setVoted(newVoted);
    if (actualGroupId) saveVotedSet(actualGroupId, newVoted);

    const result = await onUpvote(song.id);

    // Broadcast upvote via WebSocket for real-time updates to other users
    if (result && !result.alreadyVoted && onUpvoteWebSocket) {
      const newVotes = result.votes ?? (current + 1);
      onUpvoteWebSocket({
        type: 'upvote',
        songId: song.id,
        votes: newVotes,
      });
    }

    // If server rejected (already voted from another tab), revert
    if (result?.alreadyVoted) {
      setOptimisticVotes(prev => { const n = { ...prev }; delete n[song.id]; return n; });
    } else {
      // Clear optimistic — real value comes from next poll
      setOptimisticVotes(prev => { const n = { ...prev }; delete n[song.id]; return n; });
    }
  };

  const getVotes = (song: Song) => {
    // Priority: optimistic > server cache > song's current votes
    if (optimisticVotes[song.id] !== undefined) return optimisticVotes[song.id];
    if (serverVotes[song.id] !== undefined) return serverVotes[song.id];
    return song.votes ?? 0;
  };

  const currentSong = queue.find(s => s.id === currentSongId);
  const upcomingQueue = queue
    .filter(s => s.id !== currentSongId)
    .slice()
    .sort((a, b) => getVotes(b) - getVotes(a));

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between mb-4 px-1">
        <div>
          <h3 className="text-white font-bold text-sm tracking-tight">Queue</h3>
          <p className="text-white/35 text-xs mt-0.5 font-medium">
            {queue.length} song{queue.length !== 1 ? 's' : ''}
          </p>
        </div>
        <Button
          size="sm"
          onClick={onAddSong}
          className="bg-[#a3e635] hover:bg-[#bef264] text-black font-bold rounded-lg cursor-pointer gap-1.5"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/>
          </svg>
          Add Song
        </Button>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto space-y-2 pr-1">
        {queue.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 text-center">
            <div className="w-12 h-12 rounded-full border-2 border-dashed border-[#262626] flex items-center justify-center mb-3">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="#404040">
                <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/>
              </svg>
            </div>
            <p className="text-white/20 text-xs font-medium">Queue is empty</p>
            <button
              onClick={onAddSong}
              className="mt-3 text-[#a3e635] hover:text-[#bef264] text-xs underline transition-colors cursor-pointer font-medium"
            >
              Add the first song
            </button>
          </div>
        ) : (
          <>
            {currentSong && (
              <div className="mb-3">
                <p className="text-xs font-semibold uppercase tracking-widest text-[#a3e635] mb-2 px-1">
                  ▶ Now Playing
                </p>
                <QueueItem
                  song={currentSong}
                  isPlaying={true}
                  isDragging={false}
                  isDragOver={false}
                  index={queue.indexOf(currentSong)}
                  votes={getVotes(currentSong)}
                  hasVoted={voted.has(currentSong.id)}
                  onPlay={onPlay}
                  onDelete={onDelete}
                  onUpvote={handleUpvote}
                  onDragStart={() => {}}
                  onDragOver={() => {}}
                  onDrop={() => {}}
                  onDragEnd={() => {}}
                />
              </div>
            )}

            {upcomingQueue.length > 0 && (
              <>
                <p className="text-xs font-semibold uppercase tracking-widest text-white/25 mb-2 px-1">
                  Up Next
                </p>
                {upcomingQueue.map(song => {
                  const realIdx = queue.indexOf(song);
                  return (
                    <QueueItem
                      key={song.id}
                      song={song}
                      isPlaying={false}
                      isDragging={dragIdx === realIdx}
                      isDragOver={dragOverIdx === realIdx}
                      index={realIdx}
                      votes={getVotes(song)}
                      hasVoted={voted.has(song.id)}
                      onPlay={onPlay}
                      onDelete={onDelete}
                      onUpvote={handleUpvote}
                      onDragStart={handleDragStart}
                      onDragOver={handleDragOver}
                      onDrop={handleDrop}
                      onDragEnd={resetDrag}
                    />
                  );
                })}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

interface QueueItemProps {
  song: Song;
  isPlaying: boolean;
  isDragging: boolean;
  isDragOver: boolean;
  index: number;
  votes: number;
  hasVoted: boolean;
  onPlay: (id: string) => void;
  onDelete: (id: string) => void;
  onUpvote: (e: React.MouseEvent, song: Song) => void;
  onDragStart: (e: React.DragEvent, idx: number) => void;
  onDragOver: (e: React.DragEvent, idx: number) => void;
  onDrop: (e: React.DragEvent, idx: number) => void;
  onDragEnd: () => void;
}

function QueueItem({ song, isPlaying, isDragging, isDragOver, index, votes, hasVoted, onPlay, onDelete, onUpvote, onDragStart, onDragOver, onDrop, onDragEnd }: QueueItemProps) {
  return (
    <div
      draggable={!isPlaying}
      onDragStart={e => !isPlaying && onDragStart(e, index)}
      onDragOver={e => !isPlaying && onDragOver(e, index)}
      onDrop={e => !isPlaying && onDrop(e, index)}
      onDragEnd={onDragEnd}
      className={`group flex items-center gap-3 px-3 py-3 rounded-xl transition-all cursor-pointer ${
        isPlaying
          ? 'bg-[#a3e635]/8 border border-[#a3e635]/20'
          : isDragOver
          ? 'bg-white/5 border border-[#a3e635]/40'
          : isDragging
          ? 'opacity-40'
          : 'bg-[#111] border border-transparent hover:bg-[#1a1a1a] hover:border-[#262626]'
      }`}
      onClick={() => !isPlaying && onPlay(song.id)}
    >
      {/* Drag handle */}
      {!isPlaying && (
        <div className="flex flex-col gap-0.5 opacity-0 group-hover:opacity-40 transition-opacity cursor-grab active:cursor-grabbing shrink-0">
          <div className="w-3 h-0.5 bg-white/40 rounded" />
          <div className="w-3 h-0.5 bg-white/40 rounded" />
          <div className="w-3 h-0.5 bg-white/40 rounded" />
        </div>
      )}

      {/* Thumbnail — bigger */}
      <div className="relative w-20 h-14 rounded-lg overflow-hidden shrink-0">
        <img
          src={song.thumbnail}
          alt={song.title}
          className="w-full h-full object-cover"
          onError={e => (e.currentTarget.src = `https://img.youtube.com/vi/${song.youtubeId}/hqdefault.jpg`)}
        />
        {!isPlaying && (
          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="white" style={{ marginLeft: 2 }}>
              <path d="M8 5v14l11-7z"/>
            </svg>
          </div>
        )}
        {isPlaying && (
          <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
            <div className="flex items-end gap-0.5 h-5">
              {[1, 2, 3].map(i => (
                <div
                  key={i}
                  className="w-1 bg-[#a3e635] rounded-sm"
                  style={{ height: '100%', animation: `wave-pulse 0.6s ease-in-out infinite`, animationDelay: `${i * 0.1}s` }}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <p className={`text-sm font-semibold truncate leading-tight ${isPlaying ? 'text-[#a3e635]' : 'text-white'}`}>
          {song.title}
        </p>
        <p className="text-white/35 truncate mt-1 text-xs font-medium">
          Added by {song.addedBy}
        </p>
      </div>

      {/* Upvote button — bigger */}
      <button
        onClick={e => onUpvote(e, song)}
        disabled={hasVoted}
        title={hasVoted ? 'Already voted' : 'Upvote'}
        className={`flex flex-col items-center justify-center gap-1 w-12 h-14 rounded-xl border transition-all shrink-0 cursor-pointer disabled:cursor-default ${
          hasVoted
            ? 'border-[#a3e635]/50 bg-[#a3e635]/10 text-[#a3e635]'
            : 'border-white/10 bg-transparent text-white/30 hover:border-[#a3e635]/60 hover:text-[#a3e635] hover:bg-[#a3e635]/6'
        }`}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <path d="M4 14h4v7h8v-7h4l-8-9z"/>
        </svg>
        <span className={`text-xs font-bold leading-none ${votes > 0 ? 'opacity-100' : 'opacity-0'}`}>
          {votes}
        </span>
      </button>

      {/* Delete */}
      {!isPlaying && (
        <button
          onClick={e => { e.stopPropagation(); onDelete(song.id); }}
          className="opacity-0 group-hover:opacity-100 text-white/25 hover:text-[#ef4444] transition-all p-1.5 rounded-lg cursor-pointer shrink-0"
          title="Remove"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
          </svg>
        </button>
      )}
    </div>
  );
}
