import { useEffect, useState, useCallback } from 'react';
import { useParams, useLocation } from 'wouter';
import { useRoom } from '../lib/useRoom';
import { useWebSocket } from '../lib/useWebSocket';
import { api } from '../lib/api';
import { NowPlaying } from '../components/NowPlaying';
import { Queue } from '../components/Queue';
import { AddSongModal } from '../components/AddSongModal';
import { Toaster, toast } from 'sonner';
import { ListenersPanel } from '../components/ListenersPanel';
import { JoinRequestsPanel } from '../components/JoinRequestsPanel';
import { WaitingRoom } from '../components/WaitingRoom';
import { Button } from '../components/ui/button';

function genToken(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function getOrCreateUserId(groupId: string): string {
  const key = `groove_user_id_${groupId}`;
  let userId = sessionStorage.getItem(key);
  if (!userId) {
    userId = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
    sessionStorage.setItem(key, userId);
  }
  return userId;
}

export default function Room() {
  const params = useParams<{ id: string }>();
  const groupId = params?.id ?? null;
  const [, setLocation] = useLocation();

  const [userId, setUserId] = useState<string>('');
  const [userName, setUserName] = useState<string>('');
  const [nameInput, setNameInput] = useState('');
  const [showAddSong, setShowAddSong] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mobileTab, setMobileTab] = useState<'player' | 'queue'>('player');
  const [showListeners, setShowListeners] = useState(false);
  const [wsListenerCount, setWsListenerCount] = useState<number | null>(null);
  const [isAutoAdding, setIsAutoAdding] = useState(false);

  // Approval flow
  const [requiresApproval, setRequiresApproval] = useState<boolean | null>(null);
  const [requestToken, setRequestToken] = useState<string | null>(null);
  const [approvalStatus, setApprovalStatus] = useState<'idle' | 'waiting' | 'approved' | 'declined'>('idle');
  const [groupNameCache, setGroupNameCache] = useState('');

  const creatorToken = groupId ? sessionStorage.getItem(`groove_creator_${groupId}`) : null;
  const isCreator = !!creatorToken;

  const {
    roomData, loading, error, memberCount, members, removeMember,
    updatePlayback, addSong, deleteSong, reorderQueue,
    nextSong, prevSong, playSpecific, upvoteSong, refresh,
  } = useRoom(groupId, userName || null);

  // Initialize userId and retrieve stored userName
  useEffect(() => {
    if (!groupId) return;
    const id = getOrCreateUserId(groupId);
    setUserId(id);
    const stored = sessionStorage.getItem(`groove_user_${groupId}`);
    if (stored) setUserName(stored);
  }, [groupId]);

  // Connect to WebSocket to listen for real-time listener count
  const handleWebSocketMessage = useCallback((msg: any) => {
    if (msg.type === 'listener-count') {
      setWsListenerCount(msg.count);
    } else if (msg.type === 'listener-joined' || msg.type === 'listener-left') {
      if (msg.totalListeners != null) setWsListenerCount(msg.totalListeners);
    }
  }, []);

  const { send: wsSend } = useWebSocket(
    groupId || '',
    userId,
    userName,
    handleWebSocketMessage,
    () => console.log('[Room] WebSocket connected'),
    () => console.log('[Room] WebSocket disconnected')
  );

  // Only connect if we have all required data
  useEffect(() => {
    if (!groupId || !userId || !userName) return;
    // WebSocket will auto-connect via useWebSocket hook
  }, [groupId, userId, userName]);

  useEffect(() => {
    if (!groupId || isCreator) { setRequiresApproval(false); return; }
    api.getApprovalSettings(groupId)
      .then(s => setRequiresApproval(s.requireApproval))
      .catch(() => setRequiresApproval(false));
  }, [groupId, isCreator]);

  useEffect(() => {
    if (roomData?.group?.name) setGroupNameCache(roomData.group.name);
  }, [roomData?.group?.name]);

  const currentSong = roomData?.queue.find(s => s.id === roomData?.playback?.currentSongId) ?? null;

  const handlePlayPause = useCallback(async (playing: boolean) => {
    await updatePlayback({ isPlaying: playing });
  }, [updatePlayback]);

  const handleTimeUpdate = useCallback(async (time: number) => {
    await updatePlayback({ currentTime: time });
  }, [updatePlayback]);

  const handleEnded = useCallback(async () => {
    if (!groupId) return;
    const currentSongId = roomData?.playback?.currentSongId;
    if (!currentSongId) return;
    await api.songEnded(groupId, currentSongId);
    await refresh();
  }, [groupId, roomData?.playback?.currentSongId, refresh]);

  const handleAddSong = useCallback(async (song: {
    youtubeId: string; title: string; thumbnail: string; duration: string; addedBy: string;
  }) => {
    const result = await addSong(song);
    if (result) {
      toast.success(`"${song.title}" added to queue`, {
        style: { background: '#111', border: '1px solid #262626', color: '#fafafa' }
      });
      setMobileTab('queue');
    }
  }, [addSong]);

  const handleDelete = useCallback(async (songId: string) => {
    await deleteSong(songId);
    toast('Song removed', {
      style: { background: '#111', border: '1px solid #262626', color: '#737373' }
    });
  }, [deleteSong]);

  const handleAutoAdd = useCallback(async () => {
    if (!groupId || isAutoAdding) return;
    setIsAutoAdding(true);
    try {
      const currentSong = roomData?.queue.find(s => s.id === roomData?.playback?.currentSongId) ?? null;
      const fallbackSong = !currentSong && roomData?.queue.length ? roomData.queue[0] : null;
      const titleHint = currentSong?.title ?? fallbackSong?.title ?? null;
      await api.autoAdd(groupId, titleHint, userName);
      toast.success('Song auto-added to queue!', {
        style: { background: '#111', border: '1px solid #262626', color: '#fafafa' }
      });
    } catch (err: any) {
      toast.error(err?.message || 'Auto-add failed', {
        style: { background: '#111', border: '1px solid #262626', color: '#ef4444' }
      });
    } finally {
      setIsAutoAdding(false);
    }
  }, [groupId, isAutoAdding, roomData, userName]);

  const handleCopyLink = () => {
    navigator.clipboard.writeText(window.location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      toast.success('Room link copied!', {
        style: { background: '#111', border: '1px solid #262626', color: '#fafafa' }
      });
    });
  };

  // ── Waiting for approval ──
  if (approvalStatus === 'waiting' && requestToken) {
    return (
      <WaitingRoom
        groupId={groupId!}
        groupName={groupNameCache}
        userName={nameInput || userName}
        requestToken={requestToken}
        onApproved={() => {
          sessionStorage.setItem(`groove_user_${groupId}`, nameInput.trim() || userName);
          setUserName(nameInput.trim() || userName);
          setApprovalStatus('approved');
        }}
        onDeclined={() => setApprovalStatus('declined')}
      />
    );
  }

  if (approvalStatus === 'declined') {
    return (
      <div className="wood-bg min-h-screen flex items-center justify-center p-4">
        <div className="bg-[#111] border border-[#262626] rounded-2xl p-8 w-full max-w-sm shadow-2xl text-center">
          <div className="w-14 h-14 rounded-full bg-[#ef4444]/10 border border-[#ef4444]/20 flex items-center justify-center mx-auto mb-5">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="#ef4444"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
          </div>
          <h2 className="text-white text-xl font-bold mb-2 tracking-tight">Request Declined</h2>
          <p className="text-white/40 text-sm mb-6 font-medium">The host didn't let you in.</p>
          <Button
            onClick={() => { setApprovalStatus('idle'); setRequestToken(null); setNameInput(''); }}
            className="bg-[#a3e635] hover:bg-[#bef264] text-black font-bold rounded-xl cursor-pointer"
          >
            Try Again
          </Button>
        </div>
      </div>
    );
  }

  // ── Name prompt ──
  if (!userName) {
    const handleEnterRoom = async () => {
      if (!nameInput.trim() || !groupId) return;
      if (requiresApproval && !isCreator) {
        const token = genToken();
        setRequestToken(token);
        setApprovalStatus('waiting');
        await api.submitJoinRequest(groupId, nameInput.trim(), token);
        return;
      }
      sessionStorage.setItem(`groove_user_${groupId}`, nameInput.trim());
      setUserName(nameInput.trim());
    };

    return (
      <div className="wood-bg min-h-screen flex items-center justify-center p-4">
        <div className="bg-[#111] border border-[#262626] rounded-2xl p-8 w-full max-w-sm shadow-2xl"
          style={{ boxShadow: '0 30px 80px rgba(0,0,0,0.7)' }}>
          <h2 className="text-2xl font-bold text-white mb-1.5 tracking-tight">
            Join the Room
          </h2>
          <p className="text-white/40 text-sm mb-1 font-medium">
            {roomData?.group?.name || groupNameCache || 'Loading...'}
          </p>
          {requiresApproval && !isCreator && (
            <div className="flex items-center gap-1.5 mb-5 mt-2">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="#a3e635" className="opacity-60"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z"/></svg>
              <p className="text-white/35 text-xs font-medium">Host approval required</p>
            </div>
          )}
          <div className="space-y-4 mt-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-widest text-white/40 mb-2">
                Your Name
              </label>
              <input
                type="text"
                value={nameInput}
                onChange={e => setNameInput(e.target.value)}
                placeholder="Enter your name"
                className="w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-white/20 focus:outline-none focus:border-[#a3e635]/60 focus:ring-1 focus:ring-[#a3e635]/20 transition-all text-sm font-medium"
                onKeyDown={e => e.key === 'Enter' && handleEnterRoom()}
                autoFocus
              />
            </div>
            <Button
              onClick={handleEnterRoom}
              disabled={!nameInput.trim()}
              className="w-full bg-[#a3e635] hover:bg-[#bef264] disabled:opacity-40 text-black font-bold py-3 h-auto rounded-xl text-sm cursor-pointer"
            >
              {requiresApproval === null ? 'Loading...' : requiresApproval && !isCreator ? 'Request to Join →' : 'Enter Room →'}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (loading && !groupNameCache && !roomData) {
    return (
      <div className="wood-bg min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 rounded-full border-2 border-[#a3e635] border-t-transparent animate-spin mx-auto mb-4" />
          <p className="text-white/40 text-sm font-medium">Loading room...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="wood-bg min-h-screen flex items-center justify-center p-4">
        <div className="text-center">
          <p className="text-white text-xl font-bold mb-2 tracking-tight">Room not found</p>
          <p className="text-white/40 text-sm mb-6 font-medium">This room doesn't exist or has expired.</p>
          <Button
            onClick={() => setLocation('/')}
            className="bg-[#a3e635] text-black font-bold rounded-xl hover:bg-[#bef264] cursor-pointer"
          >
            Back to Home
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="wood-bg min-h-screen flex flex-col">
      <Toaster position="top-right" />

      {/* ── Top Bar ── */}
      <header className="border-b border-[#262626] bg-[#0a0a0a]/95 backdrop-blur-sm sticky top-0 z-30">
        <div className="flex items-center gap-3 px-4 py-3">
          <button
            onClick={() => setLocation('/')}
            className="text-white/30 hover:text-white/80 transition-colors mr-1 shrink-0 cursor-pointer p-1 rounded-lg hover:bg-white/5"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>
          </button>

          <div className="flex-1 min-w-0">
            <h1 className="text-white font-bold truncate text-base leading-tight tracking-tight">
              {roomData?.group?.name}
            </h1>
            <p className="text-white/25 text-xs font-medium">
              {roomData?.group?.id}
            </p>
          </div>

          {/* Member count — use WebSocket count if available, fall back to useRoom */}
          <div className="relative shrink-0">
            <button
              onClick={() => setShowListeners(v => !v)}
              className={`flex items-center gap-1.5 border rounded-full px-3 py-1.5 transition-all cursor-pointer text-xs font-semibold ${
                showListeners
                  ? 'bg-[#a3e635]/10 border-[#a3e635]/50 text-[#a3e635]'
                  : 'bg-[#111] border-[#262626] hover:border-[#a3e635]/40 text-white'
              }`}
            >
              <div className="w-1.5 h-1.5 rounded-full bg-[#a3e635] animate-pulse" />
              <span>{wsListenerCount !== null ? wsListenerCount : memberCount}</span>
              <span className={showListeners ? 'text-[#a3e635]/70' : 'text-white/40'}>
                {(wsListenerCount !== null ? wsListenerCount : memberCount) === 1 ? 'listener' : 'listeners'}
              </span>
              <svg
                width="10" height="10" viewBox="0 0 24 24"
                fill="currentColor"
                className={`text-white/30 transition-transform ${showListeners ? 'rotate-180' : ''}`}
              >
                <path d="M7 10l5 5 5-5z"/>
              </svg>
            </button>

            {showListeners && (
              <ListenersPanel
                members={members}
                currentUserName={userName}
                onRemove={(key, name) => {
                  removeMember(key);
                  toast(`${name} removed`, {
                    style: { background: '#111', border: '1px solid #262626', color: '#ef4444' }
                  });
                }}
                onClose={() => setShowListeners(false)}
              />
            )}
          </div>

          {/* Share */}
          <button
            onClick={handleCopyLink}
            className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border transition-all shrink-0 cursor-pointer ${
              copied
                ? 'bg-[#a3e635]/15 border-[#a3e635] text-[#a3e635]'
                : 'border-[#262626] text-white/40 hover:border-[#a3e635]/50 hover:text-[#a3e635]'
            }`}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
              <path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92c0-1.61-1.31-2.92-2.92-2.92z"/>
            </svg>
            {copied ? 'Copied!' : 'Share'}
          </button>
        </div>

        {/* Mobile tabs */}
        <div className="flex md:hidden border-t border-[#262626]">
          <button
            onClick={() => setMobileTab('player')}
            className={`flex-1 py-2 text-xs font-semibold uppercase tracking-widest transition-colors cursor-pointer ${
              mobileTab === 'player' ? 'text-[#a3e635] border-b-2 border-[#a3e635]' : 'text-white/30'
            }`}
          >
            Player
          </button>
          <button
            onClick={() => setMobileTab('queue')}
            className={`flex-1 py-2 text-xs font-semibold uppercase tracking-widest transition-colors cursor-pointer ${
              mobileTab === 'queue' ? 'text-[#a3e635] border-b-2 border-[#a3e635]' : 'text-white/30'
            }`}
          >
            Queue ({roomData?.queue?.length ?? 0})
          </button>
        </div>
      </header>

      {/* ── Main ── */}
      <div className="flex-1 flex overflow-hidden">
        {/* Player panel */}
        <div className={`${mobileTab === 'player' ? 'flex' : 'hidden'} md:flex flex-col w-full md:w-[400px] lg:w-[440px] shrink-0 border-r border-[#262626] bg-[#0a0a0a]/60 p-6 overflow-y-auto`}>
          <NowPlaying
            currentSong={currentSong}
            playback={roomData?.playback ?? null}
            onPlayPause={handlePlayPause}
            onNext={nextSong}
            onPrev={prevSong}
            onTimeUpdate={handleTimeUpdate}
            onEnded={handleEnded}
          />
          <div className="mt-auto pt-6 flex items-center justify-center gap-2">
            <div className="w-2 h-2 rounded-full bg-[#a3e635]" />
            <span className="text-white/35 text-xs font-medium">
              Listening as <span className="text-white">{userName}</span>
            </span>
          </div>
        </div>

        {/* Queue panel */}
        <div className={`${mobileTab === 'queue' ? 'flex' : 'hidden'} md:flex flex-col flex-1 p-4 md:p-6 overflow-hidden`}>
          {roomData && (
            <Queue
              groupId={groupId!}
              queue={roomData.queue}
              currentSongId={roomData.playback?.currentSongId ?? null}
              onPlay={playSpecific}
              onDelete={handleDelete}
              onReorder={reorderQueue}
              onAddSong={() => setShowAddSong(true)}
              onUpvote={upvoteSong}
              onAutoAdd={handleAutoAdd}
              isAutoAdding={isAutoAdding}
              onUpvoteWebSocket={wsSend}
              userName={userName}
              onAddFromSearch={handleAddSong}
            />
          )}
        </div>
      </div>

      {showAddSong && (
        <AddSongModal
          userName={userName}
          onAdd={handleAddSong}
          onClose={() => setShowAddSong(false)}
        />
      )}

      {isCreator && creatorToken && (
        <JoinRequestsPanel groupId={groupId!} creatorToken={creatorToken} />
      )}
    </div>
  );
}
