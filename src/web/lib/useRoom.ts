import { useState, useEffect, useRef, useCallback } from 'react';
import { api, RoomData, Song, PlaybackState } from './api';

const POLL_INTERVAL = 2500; // 2.5 seconds polling for sync

// Stable voter token — persisted across refreshes in localStorage
function getVoterToken(): string {
  const key = 'groove_voter_token';
  let token = localStorage.getItem(key);
  if (!token) {
    token = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    localStorage.setItem(key, token);
  }
  return token;
}

export function useRoom(groupId: string | null, userName: string | null) {
  const [roomData, setRoomData] = useState<RoomData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [memberCount, setMemberCount] = useState(1);
  const [members, setMembers] = useState<{ key: string; name: string }[]>([]);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastUpdatedRef = useRef<number>(0);

  // Track this user in localStorage-based presence
  useEffect(() => {
    if (!groupId || !userName) return;

    const presenceKey = `groove_presence_${groupId}`;
    const allPresence = JSON.parse(localStorage.getItem(presenceKey) || '{}');
    allPresence[userName + '_' + Math.random().toString(36).slice(2)] = Date.now();
    localStorage.setItem(presenceKey, JSON.stringify(allPresence));

    // Count active members (seen in last 10 seconds)
    const countMembers = () => {
      const presence = JSON.parse(localStorage.getItem(presenceKey) || '{}');
      const now = Date.now();
      const active: Record<string, number> = {};
      const memberList: { key: string; name: string }[] = [];
      for (const [k, v] of Object.entries(presence)) {
        if (now - (v as number) < 10000) {
          active[k] = v as number;
          // key format: "username_randomid"
          const name = k.substring(0, k.lastIndexOf('_'));
          memberList.push({ key: k, name });
        }
      }
      localStorage.setItem(presenceKey, JSON.stringify(active));
      setMemberCount(Math.max(1, memberList.length));
      setMembers(memberList);
    };

    const heartbeat = setInterval(() => {
      const p = JSON.parse(localStorage.getItem(presenceKey) || '{}');
      const myKey = Object.keys(p).find(k => k.startsWith(userName + '_'));
      if (myKey) {
        p[myKey] = Date.now();
        localStorage.setItem(presenceKey, JSON.stringify(p));
      }
      countMembers();
    }, 3000);

    countMembers();
    return () => clearInterval(heartbeat);
  }, [groupId, userName]);

  const fetchRoom = useCallback(async () => {
    if (!groupId) return;
    try {
      const data = await api.getRoom(groupId);
      setRoomData(data);
      lastUpdatedRef.current = data.playback?.updatedAt || 0;
      setError(null);
    } catch (e) {
      setError('Room not found');
    } finally {
      setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    if (!groupId) return;
    fetchRoom();
    pollRef.current = setInterval(fetchRoom, POLL_INTERVAL);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [groupId, fetchRoom]);

  const updatePlayback = useCallback(async (state: {
    currentSongId?: string | null;
    isPlaying?: boolean;
    currentTime?: number;
  }) => {
    if (!groupId) return;
    const updated = await api.updatePlayback(groupId, state);
    setRoomData(prev => prev ? { ...prev, playback: updated } : prev);
  }, [groupId]);

  const addSong = useCallback(async (song: {
    youtubeId: string; title: string; thumbnail: string; duration: string; addedBy: string;
  }) => {
    if (!groupId) return null;
    const newSong = await api.addSong(groupId, song);
    await fetchRoom();
    return newSong;
  }, [groupId, fetchRoom]);

  const deleteSong = useCallback(async (songId: string) => {
    if (!groupId) return;
    await api.deleteSong(groupId, songId);
    await fetchRoom();
  }, [groupId, fetchRoom]);

  const reorderQueue = useCallback(async (songs: Song[]) => {
    if (!groupId) return;
    const order = songs.map(s => s.id);
    // Optimistic update
    setRoomData(prev => prev ? { ...prev, queue: songs } : prev);
    await api.reorderQueue(groupId, order);
  }, [groupId]);

  const nextSong = useCallback(async () => {
    if (!groupId) return;
    await api.nextSong(groupId);
    await fetchRoom();
  }, [groupId, fetchRoom]);

  const prevSong = useCallback(async () => {
    if (!groupId) return;
    await api.prevSong(groupId);
    await fetchRoom();
  }, [groupId, fetchRoom]);

  const removeMember = useCallback((memberKey: string) => {
    if (!groupId) return;
    const presenceKey = `groove_presence_${groupId}`;
    const presence = JSON.parse(localStorage.getItem(presenceKey) || '{}');
    delete presence[memberKey];
    localStorage.setItem(presenceKey, JSON.stringify(presence));
    // Also write a "banned" list so the member can't rejoin this session
    const bannedKey = `groove_banned_${groupId}`;
    const banned = JSON.parse(localStorage.getItem(bannedKey) || '[]');
    const name = memberKey.substring(0, memberKey.lastIndexOf('_'));
    if (!banned.includes(name)) banned.push(name);
    localStorage.setItem(bannedKey, JSON.stringify(banned));
    // Refresh member list
    const now = Date.now();
    const active: Record<string, number> = {};
    const memberList: { key: string; name: string }[] = [];
    for (const [k, v] of Object.entries(presence)) {
      if (now - (v as number) < 10000) {
        active[k] = v as number;
        const n = k.substring(0, k.lastIndexOf('_'));
        memberList.push({ key: k, name: n });
      }
    }
    setMemberCount(Math.max(1, memberList.length));
    setMembers(memberList);
  }, [groupId]);

  const playSpecific = useCallback(async (songId: string) => {
    if (!groupId) return;
    await api.updatePlayback(groupId, { currentSongId: songId, isPlaying: true, currentTime: 0 });
    await fetchRoom();
  }, [groupId, fetchRoom]);

  const upvoteSong = useCallback(async (songId: string) => {
    if (!groupId) return null;
    const voterToken = getVoterToken();
    const result = await api.upvoteSong(groupId, songId, voterToken);
    if (result.error === 'already_voted') return { alreadyVoted: true, votes: null };
    await fetchRoom();
    return result;
  }, [groupId, fetchRoom]);

  return {
    roomData,
    loading,
    error,
    memberCount,
    members,
    removeMember,
    updatePlayback,
    addSong,
    deleteSong,
    reorderQueue,
    nextSong,
    prevSong,
    playSpecific,
    upvoteSong,
    refresh: fetchRoom,
  };
}
