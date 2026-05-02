import { useState, useRef, useEffect, useCallback } from 'react';
import { Song, api } from '../lib/api';
import { Button } from './ui/button';

interface SearchResult {
  youtubeId: string;
  title: string;
  thumbnail: string;
  channel: string;
  duration: string;
}

interface Props {
  queue: Song[];
  currentSongId: string | null;
  onPlay: (songId: string) => void;
  onDelete: (songId: string) => void;
  onReorder: (songs: Song[]) => void;
  onAddSong: () => void;
  onUpvote: (songId: string) => Promise<{ votes: number | null; alreadyVoted?: boolean } | null>;
  onAutoAdd: () => Promise<void>;
  isAutoAdding: boolean;
  groupId: string;
  userName: string;
  onUpvoteWebSocket?: (msg: any) => void;
  onAddFromSearch: (song: { youtubeId: string; title: string; thumbnail: string; duration: string; addedBy: string }) => Promise<void>;
}

function getVoterToken(): string {
  const key = 'groove_voter_token';
  let token = localStorage.getItem(key);
  if (!token) {
    token = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    localStorage.setItem(key, token);
  }
  return token;
}

function getVotedSet(groupId: string): Set<string> {
  try {
    const raw = localStorage.getItem(`groove_voted_${groupId}`);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch { return new Set(); }
}
function saveVotedSet(groupId: string, set: Set<string>) {
  localStorage.setItem(`groove_voted_${groupId}`, JSON.stringify([...set]));
}

export function Queue({ queue, currentSongId, onPlay, onDelete, onReorder, onAddSong, onAutoAdd, isAutoAdding, onUpvote, groupId, userName, onUpvoteWebSocket, onAddFromSearch }: Props) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const dragItemRef = useRef<number | null>(null);
  const actualGroupId = groupId || (queue[0]?.groupId ?? '');

  // ── Voting state ──
  const [voted, setVoted] = useState<Set<string>>(new Set());
  const [optimisticVotes, setOptimisticVotes] = useState<Record<string, number>>({});
  const [serverVotes, setServerVotes] = useState<Record<string, number>>({});
  const lastPollRef = useRef<number>(0);

  useEffect(() => {
    if (actualGroupId) setVoted(getVotedSet(actualGroupId));
  }, [actualGroupId]);

  useEffect(() => {
    if (!actualGroupId) return;
    const poll = setInterval(async () => {
      try {
        const updatedSongs = await api.getVotesSince(actualGroupId, lastPollRef.current);
        if (updatedSongs.length > 0) {
          lastPollRef.current = Date.now();
          const newServerVotes: Record<string, number> = { ...serverVotes };
          for (const song of updatedSongs) newServerVotes[song.id] = song.votes ?? 0;
          setServerVotes(newServerVotes);
        }
      } catch {}
    }, 500);
    return () => clearInterval(poll);
  }, [actualGroupId]);

  // ── Search state ──
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [addingIds, setAddingIds] = useState<Set<string>>(new Set()); // track which songs are being added
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  // Debounced search
  useEffect(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    if (!searchQuery.trim()) {
      setSearchResults([]);
      setShowResults(false);
      return;
    }
    searchDebounceRef.current = setTimeout(async () => {
      setIsSearching(true);
      setShowResults(true);
      try {
        const results = await api.searchYoutube(searchQuery);
        setSearchResults(results);
      } catch {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 500);
    return () => { if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current); };
  }, [searchQuery]);

  // Close results on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setShowResults(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleAddFromSearch = useCallback(async (result: SearchResult) => {
    if (addingIds.has(result.youtubeId)) return;
    setAddingIds(prev => new Set(prev).add(result.youtubeId));
    setShowResults(false);
    setSearchQuery('');
    setSearchResults([]);
    try {
      await onAddFromSearch({
        youtubeId: result.youtubeId,
        title: result.title,
        thumbnail: result.thumbnail,
        duration: result.duration,
        addedBy: userName,
      });
    } finally {
      setAddingIds(prev => { const s = new Set(prev); s.delete(result.youtubeId); return s; });
    }
  }, [addingIds, onAddFromSearch, userName]);

  // ── Drag ──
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

  // ── Upvote ──
  const handleUpvote = async (e: React.MouseEvent, song: Song) => {
    e.stopPropagation();
    if (voted.has(song.id)) return;
    const current = getVotes(song);
    setOptimisticVotes(prev => ({ ...prev, [song.id]: current + 1 }));
    const newVoted = new Set(voted).add(song.id);
    setVoted(newVoted);
    if (actualGroupId) saveVotedSet(actualGroupId, newVoted);
    const result = await onUpvote(song.id);
    if (result && !result.alreadyVoted && onUpvoteWebSocket) {
      onUpvoteWebSocket({ type: 'upvote', songId: song.id, votes: result.votes ?? (current + 1) });
    }
    if (result?.alreadyVoted) {
      setOptimisticVotes(prev => { const n = { ...prev }; delete n[song.id]; return n; });
    } else {
      setOptimisticVotes(prev => { const n = { ...prev }; delete n[song.id]; return n; });
    }
  };

  const getVotes = (song: Song) => {
    if (optimisticVotes[song.id] !== undefined) return optimisticVotes[song.id];
    if (serverVotes[song.id] !== undefined) return serverVotes[song.id];
    return song.votes ?? 0;
  };

  const currentSong = queue.find(s => s.id === currentSongId);
  const upcomingQueue = queue
    .filter(s => s.id !== currentSongId)
    .slice()
    .sort((a, b) => getVotes(b) - getVotes(a));

  const addingCount = addingIds.size + (isAutoAdding ? 1 : 0);

  return (
    <div className="flex flex-col h-full">
      {/* ── Header ── */}
      <div className="flex items-center justify-between mb-3 px-1">
        <div>
          <h3 className="text-white font-bold text-sm tracking-tight">Queue</h3>
          <p className="text-white/35 text-xs mt-0.5 font-medium">
            {queue.length} song{queue.length !== 1 ? 's' : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Auto Add */}
          <button
            onClick={onAutoAdd}
            disabled={isAutoAdding}
            title="Auto-add related song"
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer disabled:cursor-not-allowed ${
              isAutoAdding
                ? 'bg-[#1a1a1a] border-[#a3e635]/30 text-[#a3e635]/50'
                : 'bg-[#111] border-[#262626] text-white/50 hover:border-[#a3e635]/50 hover:text-[#a3e635] hover:bg-[#1a1a1a]'
            }`}
          >
            {isAutoAdding ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" className="animate-spin">
                <path d="M12 4V2A10 10 0 0 0 2 12h2a8 8 0 0 1 8-8z"/>
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 14.5v-9l6 4.5-6 4.5z"/>
              </svg>
            )}
            {isAutoAdding ? 'Finding...' : 'Auto'}
          </button>
          {/* Manual Add */}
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
      </div>

      {/* ── Search Bar ── */}
      <div className="relative mb-3 px-1" ref={searchBoxRef}>
        <div className="relative">
          <svg
            className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30 pointer-events-none"
            width="14" height="14" viewBox="0 0 24 24" fill="currentColor"
          >
            <path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/>
          </svg>
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            onFocus={() => searchResults.length > 0 && setShowResults(true)}
            placeholder="Search YouTube..."
            className="w-full bg-[#111] border border-[#262626] hover:border-[#383838] focus:border-[#a3e635]/50 focus:ring-1 focus:ring-[#a3e635]/10 rounded-xl pl-9 pr-9 py-2.5 text-white placeholder:text-white/20 text-sm font-medium outline-none transition-all"
          />
          {isSearching && (
            <svg className="absolute right-3 top-1/2 -translate-y-1/2 text-[#a3e635]/60 animate-spin" width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 4V2A10 10 0 0 0 2 12h2a8 8 0 0 1 8-8z"/>
            </svg>
          )}
          {searchQuery && !isSearching && (
            <button
              onClick={() => { setSearchQuery(''); setSearchResults([]); setShowResults(false); }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-white/25 hover:text-white/60 transition-colors cursor-pointer"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
              </svg>
            </button>
          )}
        </div>

        {/* ── Search Results Dropdown ── */}
        {showResults && (
          <div className="absolute top-full left-0 right-0 mt-1.5 bg-[#111] border border-[#262626] rounded-xl shadow-2xl z-50 overflow-hidden"
            style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.8)' }}
          >
            {isSearching ? (
              <div className="p-3 space-y-2">
                {[1,2,3].map(i => (
                  <div key={i} className="flex items-center gap-3 animate-pulse">
                    <div className="w-16 h-10 rounded-lg bg-white/8 shrink-0" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-2.5 bg-white/10 rounded-full w-4/5" />
                      <div className="h-2 bg-white/6 rounded-full w-2/5" />
                    </div>
                  </div>
                ))}
              </div>
            ) : searchResults.length === 0 ? (
              <div className="p-4 text-center text-white/30 text-sm font-medium">No results found</div>
            ) : (
              <div className="max-h-80 overflow-y-auto">
                {searchResults.map((result) => {
                  const isAdding = addingIds.has(result.youtubeId);
                  return (
                    <button
                      key={result.youtubeId}
                      onClick={() => handleAddFromSearch(result)}
                      disabled={isAdding}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 transition-all text-left border-b border-[#1a1a1a] last:border-0 cursor-pointer disabled:cursor-not-allowed group ${
                        isAdding ? 'bg-[#a3e635]/5' : 'hover:bg-white/4'
                      }`}
                    >
                      <div className="relative w-16 h-10 rounded-lg overflow-hidden shrink-0 bg-white/5">
                        <img
                          src={result.thumbnail}
                          alt={result.title}
                          className="w-full h-full object-cover"
                          onError={e => (e.currentTarget.src = `https://img.youtube.com/vi/${result.youtubeId}/hqdefault.jpg`)}
                        />
                        {!isAdding && (
                          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="white" style={{ marginLeft: 2 }}>
                              <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/>
                            </svg>
                          </div>
                        )}
                        {isAdding && (
                          <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="#a3e635" className="animate-spin">
                              <path d="M12 4V2A10 10 0 0 0 2 12h2a8 8 0 0 1 8-8z"/>
                            </svg>
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className={`text-xs font-semibold truncate leading-tight ${isAdding ? 'text-[#a3e635]/70' : 'text-white/90 group-hover:text-white'}`}>
                          {result.title}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <p className="text-white/30 text-xs truncate">{result.channel}</p>
                          {result.duration && (
                            <span className="text-white/20 text-xs shrink-0">{result.duration}</span>
                          )}
                        </div>
                      </div>
                      {isAdding ? (
                        <span className="text-[#a3e635]/60 text-xs font-medium shrink-0">Adding...</span>
                      ) : (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" className="text-white/20 group-hover:text-[#a3e635] transition-colors shrink-0">
                          <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/>
                        </svg>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Queue List ── */}
      <div className="flex-1 overflow-y-auto space-y-2 pr-1">
        {queue.length === 0 && addingCount === 0 ? (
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

            {(upcomingQueue.length > 0 || addingCount > 0) && (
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
                {/* Skeletons for every in-progress add */}
                {Array.from({ length: addingCount }).map((_, i) => (
                  <QueueSkeleton key={`skeleton-${i}`} />
                ))}
              </>
            )}

            {/* Edge: queue only has current song + something is being added */}
            {!upcomingQueue.length && addingCount > 0 && !currentSong && (
              Array.from({ length: addingCount }).map((_, i) => (
                <QueueSkeleton key={`skeleton-empty-${i}`} />
              ))
            )}
          </>
        )}
      </div>
    </div>
  );
}

function QueueSkeleton() {
  return (
    <div className="flex items-center gap-3 px-3 py-3 rounded-xl bg-[#111] border border-[#a3e635]/10 animate-pulse">
      <div className="flex flex-col gap-0.5 shrink-0 opacity-20">
        <div className="w-3 h-0.5 bg-white/40 rounded" />
        <div className="w-3 h-0.5 bg-white/40 rounded" />
        <div className="w-3 h-0.5 bg-white/40 rounded" />
      </div>
      <div className="w-20 h-14 rounded-lg bg-white/8 shrink-0 relative overflow-hidden">
        <div className="absolute inset-0 flex items-center justify-center">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="#a3e635" className="opacity-25 animate-spin" style={{ animationDuration: '2s' }}>
            <path d="M12 4V2A10 10 0 0 0 2 12h2a8 8 0 0 1 8-8z"/>
          </svg>
        </div>
      </div>
      <div className="flex-1 space-y-2">
        <div className="h-3 bg-white/10 rounded-full w-3/4" />
        <div className="h-2.5 bg-white/6 rounded-full w-1/2" />
      </div>
      <div className="w-12 h-14 rounded-xl bg-white/5 shrink-0" />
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
      {!isPlaying && (
        <div className="flex flex-col gap-0.5 opacity-0 group-hover:opacity-40 transition-opacity cursor-grab active:cursor-grabbing shrink-0">
          <div className="w-3 h-0.5 bg-white/40 rounded" />
          <div className="w-3 h-0.5 bg-white/40 rounded" />
          <div className="w-3 h-0.5 bg-white/40 rounded" />
        </div>
      )}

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

      <div className="flex-1 min-w-0">
        <p className={`text-sm font-semibold truncate leading-tight ${isPlaying ? 'text-[#a3e635]' : 'text-white'}`}>
          {song.title}
        </p>
        <p className="text-white/35 truncate mt-1 text-xs font-medium">
          Added by {song.addedBy}
        </p>
      </div>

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
