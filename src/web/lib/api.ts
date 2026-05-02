const BASE = '/api';

export interface Group {
  id: string;
  name: string;
  createdAt: number;
  requireApproval?: number;
  creatorToken?: string; // only returned on creation
}

export interface JoinRequest {
  id: string;
  groupId: string;
  userName: string;
  requestToken: string;
  status: 'pending' | 'approved' | 'declined';
  createdAt: number;
  updatedAt: number;
}

export interface Song {
  id: string;
  groupId: string;
  youtubeId: string;
  title: string;
  thumbnail: string;
  duration: string;
  addedBy: string;
  position: number;
  votes: number;
  createdAt: number;
}

export interface PlaybackState {
  groupId: string;
  currentSongId: string | null;
  isPlaying: number;
  currentTime: number;
  updatedAt: number;
}

export interface RoomData {
  group: Group;
  queue: Song[];
  playback: PlaybackState;
}

export const api = {
  createGroup: async (name: string, requireApproval?: boolean): Promise<Group> => {
    const res = await fetch(`${BASE}/groups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, requireApproval }),
    });
    if (!res.ok) throw new Error('Failed to create group');
    return res.json();
  },

  getApprovalSettings: async (groupId: string): Promise<{ requireApproval: boolean }> => {
    const res = await fetch(`${BASE}/groups/${groupId}/approval-settings`);
    if (!res.ok) throw new Error('Not found');
    return res.json();
  },

  submitJoinRequest: async (groupId: string, userName: string, requestToken: string): Promise<JoinRequest> => {
    const res = await fetch(`${BASE}/groups/${groupId}/join-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userName, requestToken }),
    });
    return res.json();
  },

  pollJoinRequest: async (groupId: string, token: string): Promise<JoinRequest> => {
    const res = await fetch(`${BASE}/groups/${groupId}/join-requests/${token}`);
    if (!res.ok) throw new Error('Not found');
    return res.json();
  },

  listPendingRequests: async (groupId: string, creatorToken: string): Promise<JoinRequest[]> => {
    const res = await fetch(`${BASE}/groups/${groupId}/join-requests`, {
      headers: { 'x-creator-token': creatorToken },
    });
    if (!res.ok) return [];
    return res.json();
  },

  respondToRequest: async (groupId: string, reqId: string, creatorToken: string, status: 'approved' | 'declined'): Promise<void> => {
    await fetch(`${BASE}/groups/${groupId}/join-requests/${reqId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-creator-token': creatorToken },
      body: JSON.stringify({ status }),
    });
  },

  getRoom: async (id: string): Promise<RoomData> => {
    const res = await fetch(`${BASE}/groups/${id}`);
    if (!res.ok) throw new Error('Room not found');
    return res.json();
  },

  addSong: async (groupId: string, song: {
    youtubeId: string; title: string; thumbnail: string; duration: string; addedBy: string;
  }): Promise<Song> => {
    const res = await fetch(`${BASE}/groups/${groupId}/songs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(song),
    });
    if (!res.ok) throw new Error('Failed to add song');
    return res.json();
  },

  deleteSong: async (groupId: string, songId: string): Promise<void> => {
    await fetch(`${BASE}/groups/${groupId}/songs/${songId}`, { method: 'DELETE' });
  },

  reorderQueue: async (groupId: string, order: string[]): Promise<void> => {
    await fetch(`${BASE}/groups/${groupId}/queue`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order }),
    });
  },

  updatePlayback: async (groupId: string, state: {
    currentSongId?: string | null; isPlaying?: boolean; currentTime?: number;
  }): Promise<PlaybackState> => {
    const res = await fetch(`${BASE}/groups/${groupId}/playback`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    });
    return res.json();
  },

  nextSong: async (groupId: string): Promise<{ currentSongId: string }> => {
    const res = await fetch(`${BASE}/groups/${groupId}/playback/next`, { method: 'POST' });
    return res.json();
  },

  songEnded: async (groupId: string, finishedSongId: string): Promise<{ currentSongId: string | null; deleted: string }> => {
    const res = await fetch(`${BASE}/groups/${groupId}/playback/ended`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ finishedSongId }),
    });
    return res.json();
  },

  prevSong: async (groupId: string): Promise<{ currentSongId: string }> => {
    const res = await fetch(`${BASE}/groups/${groupId}/playback/prev`, { method: 'POST' });
    return res.json();
  },

  upvoteSong: async (groupId: string, songId: string, voterToken: string): Promise<{ votes: number | null; error?: string }> => {
    const res = await fetch(`${BASE}/groups/${groupId}/songs/${songId}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voterToken }),
    });
    return res.json();
  },

  searchYoutube: async (query: string): Promise<{ youtubeId: string; title: string; thumbnail: string; channel: string; duration: string }[]> => {
    const res = await fetch(`${BASE}/search?q=${encodeURIComponent(query)}`);
    if (!res.ok) return [];
    const data = await res.json() as { results: any[] };
    return data.results ?? [];
  },

  autoAdd: async (groupId: string, currentTitle: string | null, addedBy: string): Promise<Song> => {
    const res = await fetch(`${BASE}/groups/${groupId}/auto-add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentTitle, addedBy }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({})) as any;
      throw new Error(err?.error || 'Auto-add failed');
    }
    return res.json();
  },

  getVotesSince: async (groupId: string, since?: number): Promise<Song[]> => {
    const query = since ? `?since=${since}` : '';
    const res = await fetch(`${BASE}/groups/${groupId}/votes-since${query}`);
    if (!res.ok) return [];
    return res.json();
  },
};
