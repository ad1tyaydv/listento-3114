import { Hono } from 'hono';
import { cors } from "hono/cors";
import { drizzle } from 'drizzle-orm/d1';
import { groups, songs, playbackState, joinRequests, songVoters } from './database/schema';
import { eq, asc, and, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { RoomHub } from './durable-objects/room-hub';

type Bindings = { DB: D1Database; ROOM_HUB: DurableObjectNamespace };
const app = new Hono<{ Bindings: Bindings }>().basePath('api');
app.use(cors({ origin: "*" }));

// ─── Groups ───────────────────────────────────────────────────────────────────

app.post('/groups', async (c) => {
  const db = drizzle(c.env.DB);
  const { name, requireApproval } = await c.req.json<{ name: string; requireApproval?: boolean }>();
  if (!name?.trim()) return c.json({ error: 'Name required' }, 400);

  const id = nanoid(10);
  const creatorToken = nanoid(24);
  const now = Date.now();

  await db.insert(groups).values({
    id, name: name.trim(), createdAt: now,
    requireApproval: requireApproval ? 1 : 0,
    creatorToken,
  });
  await db.insert(playbackState).values({
    groupId: id, currentSongId: null, isPlaying: 0, currentTime: 0, updatedAt: now,
  });

  return c.json({ id, name: name.trim(), createdAt: now, requireApproval: requireApproval ? 1 : 0, creatorToken });
});

app.get('/groups/:id', async (c) => {
  const db = drizzle(c.env.DB);
  const id = c.req.param('id');
  const group = await db.select().from(groups).where(eq(groups.id, id)).get();
  if (!group) return c.json({ error: 'Not found' }, 404);
  const queue = await db.select().from(songs).where(eq(songs.groupId, id)).orderBy(asc(songs.position));
  const state = await db.select().from(playbackState).where(eq(playbackState.groupId, id)).get();
  // Don't expose creatorToken in general GET
  const { creatorToken: _, ...safeGroup } = group;
  return c.json({ group: safeGroup, queue, playback: state });
});

// ─── Join Requests ────────────────────────────────────────────────────────────

// Check if room requires approval
app.get('/groups/:id/approval-settings', async (c) => {
  const db = drizzle(c.env.DB);
  const id = c.req.param('id');
  const group = await db.select().from(groups).where(eq(groups.id, id)).get();
  if (!group) return c.json({ error: 'Not found' }, 404);
  return c.json({ requireApproval: group.requireApproval === 1 });
});

// Submit a join request
app.post('/groups/:id/join-requests', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const { userName, requestToken } = await c.req.json<{ userName: string; requestToken: string }>();

  // Check for existing pending request with same token (idempotent)
  const existing = await db.select().from(joinRequests)
    .where(and(eq(joinRequests.groupId, groupId), eq(joinRequests.requestToken, requestToken))).get();
  if (existing) return c.json(existing);

  const id = nanoid(10);
  const now = Date.now();
  const req = { id, groupId, userName, requestToken, status: 'pending', createdAt: now, updatedAt: now };
  await db.insert(joinRequests).values(req);
  return c.json(req);
});

// Poll request status (called by the joiner)
app.get('/groups/:id/join-requests/:token', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const token = c.req.param('token');
  const req = await db.select().from(joinRequests)
    .where(and(eq(joinRequests.groupId, groupId), eq(joinRequests.requestToken, token))).get();
  if (!req) return c.json({ error: 'Not found' }, 404);
  return c.json(req);
});

// List pending requests (called by room creator)
app.get('/groups/:id/join-requests', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const creatorToken = c.req.header('x-creator-token');
  const group = await db.select().from(groups).where(eq(groups.id, groupId)).get();
  if (!group) return c.json({ error: 'Not found' }, 404);
  if (group.creatorToken !== creatorToken) return c.json({ error: 'Unauthorized' }, 403);
  const pending = await db.select().from(joinRequests)
    .where(and(eq(joinRequests.groupId, groupId), eq(joinRequests.status, 'pending')));
  return c.json(pending);
});

// Approve or decline a request
app.put('/groups/:id/join-requests/:reqId', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const reqId = c.req.param('reqId');
  const creatorToken = c.req.header('x-creator-token');
  const { status } = await c.req.json<{ status: 'approved' | 'declined' }>();

  const group = await db.select().from(groups).where(eq(groups.id, groupId)).get();
  if (!group) return c.json({ error: 'Not found' }, 404);
  if (group.creatorToken !== creatorToken) return c.json({ error: 'Unauthorized' }, 403);

  await db.update(joinRequests)
    .set({ status, updatedAt: Date.now() })
    .where(and(eq(joinRequests.id, reqId), eq(joinRequests.groupId, groupId)));

  return c.json({ success: true });
});

// ─── Songs ────────────────────────────────────────────────────────────────────

app.post('/groups/:id/songs', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const { youtubeId, title, thumbnail, duration, addedBy } = await c.req.json<{
    youtubeId: string; title: string; thumbnail: string; duration: string; addedBy: string;
  }>();
  const group = await db.select().from(groups).where(eq(groups.id, groupId)).get();
  if (!group) return c.json({ error: 'Group not found' }, 404);
  const existing = await db.select().from(songs).where(eq(songs.groupId, groupId)).orderBy(asc(songs.position));
  const maxPos = existing.length > 0 ? existing[existing.length - 1].position + 1 : 0;
  const songId = nanoid(10);
  const song = { id: songId, groupId, youtubeId, title, thumbnail, duration: duration || '', addedBy, position: maxPos, createdAt: Date.now() };
  await db.insert(songs).values(song);
  const state = await db.select().from(playbackState).where(eq(playbackState.groupId, groupId)).get();
  if (state && !state.currentSongId) {
    await db.update(playbackState).set({ currentSongId: songId, updatedAt: Date.now() }).where(eq(playbackState.groupId, groupId));
  }
  return c.json(song);
});

// Upvote a song
app.post('/groups/:id/songs/:songId/vote', async (c) => {
  const db = drizzle(c.env.DB);
  const songId = c.req.param('songId');
  const groupId = c.req.param('id');
  const { voterToken } = await c.req.json<{ voterToken: string }>();

  if (!voterToken) return c.json({ error: 'voterToken required' }, 400);

  // Check if this voter already voted on this song
  const voterId = `${songId}_${voterToken}`;
  const existing = await db.select().from(songVoters).where(eq(songVoters.id, voterId)).get();
  if (existing) return c.json({ error: 'already_voted', votes: null }, 409);

  // Record the vote
  await db.insert(songVoters).values({ id: voterId, songId, voterToken, createdAt: Date.now() });

  // Increment votes
  const song = await db.select().from(songs).where(eq(songs.id, songId)).get();
  if (!song) return c.json({ error: 'Not found' }, 404);
  const newVotes = (song.votes ?? 0) + 1;
  await db.update(songs).set({ votes: newVotes }).where(eq(songs.id, songId));

  // Re-sort upcoming queue by votes desc (skip currently-playing song)
  const state = await db.select().from(playbackState).where(eq(playbackState.groupId, groupId)).get();
  const allSongs = await db.select().from(songs).where(eq(songs.groupId, groupId)).orderBy(asc(songs.position));
  const nowPlaying = allSongs.find(s => s.id === state?.currentSongId);
  const upcoming = allSongs
    .filter(s => s.id !== state?.currentSongId)
    .sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0));
  const reordered = nowPlaying ? [nowPlaying, ...upcoming] : upcoming;
  for (let i = 0; i < reordered.length; i++) {
    await db.update(songs).set({ position: i }).where(eq(songs.id, reordered[i].id));
  }

  return c.json({ votes: newVotes });
});

app.delete('/groups/:id/songs/:songId', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const songId = c.req.param('songId');
  await db.delete(songs).where(eq(songs.id, songId));
  const state = await db.select().from(playbackState).where(eq(playbackState.groupId, groupId)).get();
  if (state?.currentSongId === songId) {
    const remaining = await db.select().from(songs).where(eq(songs.groupId, groupId)).orderBy(asc(songs.position));
    const next = remaining[0] ?? null;
    await db.update(playbackState).set({ currentSongId: next?.id ?? null, isPlaying: 0, currentTime: 0, updatedAt: Date.now() }).where(eq(playbackState.groupId, groupId));
  }
  return c.json({ success: true });
});

app.put('/groups/:id/queue', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const { order } = await c.req.json<{ order: string[] }>();
  for (let i = 0; i < order.length; i++) {
    await db.update(songs).set({ position: i }).where(eq(songs.id, order[i]));
  }
  return c.json({ success: true });
});

// ─── Playback ─────────────────────────────────────────────────────────────────

app.put('/groups/:id/playback', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const body = await c.req.json<{ currentSongId?: string | null; isPlaying?: boolean; currentTime?: number }>();
  const update: Partial<typeof playbackState.$inferInsert> = { updatedAt: Date.now() };
  if (body.currentSongId !== undefined) update.currentSongId = body.currentSongId;
  if (body.isPlaying !== undefined) update.isPlaying = body.isPlaying ? 1 : 0;
  if (body.currentTime !== undefined) update.currentTime = body.currentTime;
  await db.update(playbackState).set(update).where(eq(playbackState.groupId, groupId));
  const state = await db.select().from(playbackState).where(eq(playbackState.groupId, groupId)).get();
  return c.json(state);
});

app.post('/groups/:id/playback/next', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const state = await db.select().from(playbackState).where(eq(playbackState.groupId, groupId)).get();
  const queue = await db.select().from(songs).where(eq(songs.groupId, groupId)).orderBy(asc(songs.position));
  if (!queue.length) return c.json({ success: false });
  const currentIdx = queue.findIndex(s => s.id === state?.currentSongId);
  const nextSong = queue[currentIdx + 1] ?? queue[0];
  await db.update(playbackState).set({ currentSongId: nextSong.id, isPlaying: 1, currentTime: 0, updatedAt: Date.now() }).where(eq(playbackState.groupId, groupId));
  return c.json({ currentSongId: nextSong.id });
});

// When a song finishes naturally — delete it and advance to next
app.post('/groups/:id/playback/ended', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const { finishedSongId } = await c.req.json<{ finishedSongId: string }>();

  const queue = await db.select().from(songs).where(eq(songs.groupId, groupId)).orderBy(asc(songs.position));
  if (!queue.length) return c.json({ success: false });

  const finishedIdx = queue.findIndex(s => s.id === finishedSongId);
  if (finishedIdx === -1) return c.json({ success: false });

  // Determine next song before deleting
  const remaining = queue.filter(s => s.id !== finishedSongId);

  // Delete the finished song
  await db.delete(songs).where(and(eq(songs.groupId, groupId), eq(songs.id, finishedSongId)));

  if (remaining.length === 0) {
    // Queue empty — clear playback
    await db.update(playbackState)
      .set({ currentSongId: null, isPlaying: 0, currentTime: 0, updatedAt: Date.now() })
      .where(eq(playbackState.groupId, groupId));
    return c.json({ currentSongId: null, deleted: finishedSongId });
  }

  // Pick the next song (song that was after the finished one, or wrap to first)
  const nextIdx = finishedIdx < remaining.length ? finishedIdx : 0;
  const nextSong = remaining[nextIdx];

  await db.update(playbackState)
    .set({ currentSongId: nextSong.id, isPlaying: 1, currentTime: 0, updatedAt: Date.now() })
    .where(eq(playbackState.groupId, groupId));

  return c.json({ currentSongId: nextSong.id, deleted: finishedSongId });
});

app.post('/groups/:id/playback/prev', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const state = await db.select().from(playbackState).where(eq(playbackState.groupId, groupId)).get();
  const queue = await db.select().from(songs).where(eq(songs.groupId, groupId)).orderBy(asc(songs.position));
  if (!queue.length) return c.json({ success: false });
  const currentIdx = queue.findIndex(s => s.id === state?.currentSongId);
  const prevIdx = currentIdx <= 0 ? queue.length - 1 : currentIdx - 1;
  await db.update(playbackState).set({ currentSongId: queue[prevIdx].id, isPlaying: 1, currentTime: 0, updatedAt: Date.now() }).where(eq(playbackState.groupId, groupId));
  return c.json({ currentSongId: queue[prevIdx].id });
});


// Get vote updates since timestamp (for real-time upvotes)
app.get('/groups/:id/votes-since', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const sinceParam = c.req.query('since');
  const since = sinceParam ? parseInt(sinceParam) : Date.now() - 5000;

  const songs_list = await db.select()
    .from(songs)
    .where(and(eq(songs.groupId, groupId), sql`${songs.createdAt} > ${since}`));

  return c.json(songs_list);
});

// ─── WebSocket ────────────────────────────────────────────────────────────────

app.get('/groups/:id/ws', async (c) => {
  const groupId = c.req.param('id');
  const userId = c.req.query('userId') || '';
  const userName = c.req.query('userName') || 'Anonymous';

  try {
    // Get Durable Object for this room
    const id = c.env.ROOM_HUB.idFromName(groupId);
    const stub = c.env.ROOM_HUB.get(id);

    // Build request to Durable Object
    // Use an absolute URL (the scheme/host doesn't matter for local Durable Objects)
    const url = new URL('http://localhost/ws');
    url.searchParams.set('userId', userId);
    url.searchParams.set('userName', userName);
    
    // Copy relevant headers for WebSocket upgrade
    const headers = new Headers({
      'Upgrade': 'websocket',
      'Connection': 'Upgrade',
    });

    const response = await stub.fetch(url.toString(), { headers });
    return response;
  } catch (err) {
    console.error('WebSocket route error:', err);
    return c.json({ error: 'WebSocket connection failed' }, 500);
  }
});

// ─── Auto-Add: curated 100-song list, pick random ────────────────────────────

const SONG_CATALOG: { youtubeId: string; title: string }[] = [
  // ── Ed Sheeran ──
  { youtubeId: 'JGwWNGJdvx8', title: 'Ed Sheeran - Shape of You' },
  { youtubeId: 'lp-EO5I60KA', title: 'Ed Sheeran - Perfect' },
  { youtubeId: 'lp-EO5I60KA', title: 'Ed Sheeran - Thinking Out Loud' },
  { youtubeId: 'orJSJGHjBLI', title: 'Ed Sheeran - Bad Habits' },
  { youtubeId: 'nSDgHBxUbVQ', title: 'Ed Sheeran - Photograph' },
  { youtubeId: 'Il0S8BoucSA', title: 'Ed Sheeran - Shivers' },
  { youtubeId: 'K0ibBPhiaG0', title: 'Ed Sheeran - Castle On The Hill' },
  { youtubeId: '87gWaABqGYs', title: 'Ed Sheeran - Galway Girl' },
  { youtubeId: 'FOjdXSrtUxA', title: 'Ed Sheeran - Give Me Love' },
  { youtubeId: 'c4BLVznuWnU', title: 'Ed Sheeran - Lego House' },
  // ── Arijit Singh ──
  { youtubeId: 'Umqb9KENgmk', title: 'Arijit Singh - Tum Hi Ho' },
  { youtubeId: 'bzSTpdcs-EI', title: 'Arijit Singh - Channa Mereya' },
  { youtubeId: '6FURuLYrR_Q', title: 'Arijit Singh - Ae Dil Hai Mushkil' },
  { youtubeId: 'MXED3PMqcm8', title: 'Arijit Singh - Raabta' },
  { youtubeId: 'jQdDpRTVe9k', title: 'Arijit Singh - Phir Bhi Tumko Chaahunga' },
  { youtubeId: 'jHNNMj5bNQw', title: 'Arijit Singh - Kabira' },
  { youtubeId: 'hXh35CtnSyU', title: 'Arijit Singh - Bulleya' },
  { youtubeId: 'bJ-UNIO_LJk', title: 'Arijit Singh - Tere Sang Yaara' },
  { youtubeId: '6RdS6wLu7RY', title: 'Arijit Singh - Kesariya' },
  { youtubeId: 'MJyKN-8UncM', title: 'Arijit Singh - Shayad' },
  { youtubeId: 'EatzcaVJRMs', title: 'Arijit Singh - Tera Yaar Hoon Main' },
  // ── A.R. Rahman ──
  { youtubeId: 'Yc5OyXmHD0w', title: 'A.R. Rahman - Jai Ho' },
  { youtubeId: 'T94PHkuydcw', title: 'A.R. Rahman - Kun Faya Kun' },
  { youtubeId: 'AGsn2ycFRqI', title: 'A.R. Rahman - Tum Tak' },
  { youtubeId: 'FFpgYjL2aJo', title: 'A.R. Rahman - Luka Chuppi (Rang De Basanti)' },
  { youtubeId: 'jDn2bn7_YSM', title: 'A.R. Rahman - Vande Mataram' },
  // ── Diljit Dosanjh ──
  { youtubeId: 'mH_LFkWxpI0', title: 'Diljit Dosanjh - Lover' },
  { youtubeId: 'GVhmynWOPoM', title: 'Diljit Dosanjh - Proper Patola' },
  { youtubeId: 'P-DhwN87JDY', title: 'Diljit Dosanjh - Do You Know' },
  { youtubeId: 'ZbX_nlzv7uU', title: 'Diljit Dosanjh - Ikk Kudi' },
  { youtubeId: 'HgIW7P4dsXU', title: 'Diljit Dosanjh - Nachde Ne Saare' },
  // ── Badshah ──
  { youtubeId: 'bdesdebUFLE', title: 'Badshah - Paagal' },
  { youtubeId: 'SD4Z8dlZPd8', title: 'Badshah - Genda Phool' },
  { youtubeId: '8LZgzAZ2lpQ', title: 'Badshah - Abhi Toh Party Shuru Hui Hai' },
  { youtubeId: 'OulN7vTDq1I', title: 'Badshah - DJ Waley Babu' },
  // ── Shreya Ghoshal ──
  { youtubeId: '9M1wJGdwevw', title: 'Shreya Ghoshal - Teri Meri' },
  { youtubeId: 'inEu2qQuGZ8', title: 'Shreya Ghoshal - Sun Raha Hai' },
  { youtubeId: 'gTSL0Rv0am4', title: 'Shreya Ghoshal - Jaadu Hai Nasha Hai' },
  { youtubeId: 'VeTulWhLzd4', title: 'Shreya Ghoshal - Lag Ja Gale' },
  // ── Nucleya ──
  { youtubeId: 'slNebO7Yips', title: 'Nucleya - Bass Rani' },
  // ── Classics ──
  { youtubeId: 'SBfPs-PMGTA', title: 'Udit Narayan - Pehla Nasha' },
  { youtubeId: 'XhscAbLmvbs', title: 'Kumar Sanu - Dil Ka Kya Kasoor' },
  // ── Atif Aslam ──
  { youtubeId: 'yIrU21hoHys', title: 'Atif Aslam - Tere Bin' },
  { youtubeId: 'BadBAMnPX0I', title: 'Atif Aslam - Pehli Nazar Mein' },
  { youtubeId: 'EHCG8kno2Lg', title: 'Atif Aslam - Tu Jaane Na' },
  { youtubeId: 'itQ9EpzaeXw', title: 'Atif Aslam - Woh Lamhe' },
  // ── Neha Kakkar ──
  { youtubeId: 'g4HDfqEWf6Y', title: 'Neha Kakkar - O Humsafar' },
  { youtubeId: 'AmXRYGI9sRI', title: 'Neha Kakkar - Tera Ghata' },
  { youtubeId: 'JFcgOboQZ08', title: 'Neha Kakkar - Dilbar' },
  // ── Darshan Raval ──
  { youtubeId: '62XccJOh9Lg', title: 'Darshan Raval - Ik Tara' },
  { youtubeId: 'asYxxtiWUyw', title: 'Darshan Raval - Chogada' },
  // ── KK ──
  { youtubeId: 'LCfvYo3ILG0', title: 'KK - Yaaron' },
  { youtubeId: 'NUqlCJTYu6I', title: 'KK - Pyaar Ke Pal' },
  { youtubeId: 'mWBvudKcByg', title: 'KK - Tu Hi Meri Shab Hai' },
  // ── Sonu Nigam ──
  { youtubeId: 'g0eO74UmRBs', title: 'Sonu Nigam - Kal Ho Naa Ho' },
  { youtubeId: 'oWKgpB2zpgw', title: 'Sonu Nigam - Abhi Mujh Mein Kahin' },
  // ── Punjabi ──
  { youtubeId: 'bqGtrvcR5ls', title: 'Hardy Sandhu - Backbone' },
  { youtubeId: 'hjWf8A0YNSE', title: 'Guru Randhawa - High Rated Gabru' },
  { youtubeId: 'dZ0fwJojhrs', title: 'Guru Randhawa - Lahore' },
  { youtubeId: 'hlvbDjksdCg', title: 'Guru Randhawa - Ban Ja Rani' },
  // ── Jubin Nautiyal ──
  { youtubeId: 'h7gyJRWrjbg', title: 'Jubin Nautiyal - Tujhe Kitna Chahne Lage' },
  { youtubeId: 'sCbbMZ-q4-I', title: 'Jubin Nautiyal - Lut Gaye' },
  { youtubeId: 'orYf6VDtj_k', title: 'Jubin Nautiyal - Raatan Lambiyaan' },
  // ── B Praak ──
  { youtubeId: 'hMy5za-m5Ew', title: 'B Praak - Filhaal' },
  { youtubeId: '1poXN3jF3Bw', title: 'B Praak - Mann Bharryaa 2.0' },
  // ── Sunidhi / Party ──
  { youtubeId: 'ZTmF2v59CtI', title: 'Sunidhi Chauhan - Sheila Ki Jawani' },
  { youtubeId: 'iX4qQlm-0NY', title: 'Yo Yo Honey Singh - Brown Rang' },
  { youtubeId: 'NbyHNASFi6U', title: 'Yo Yo Honey Singh - Blue Eyes' },
  // ── Mohit Chauhan ──
  { youtubeId: 'Cb6wuzOurPc', title: 'Mohit Chauhan - Tum Se Hi' },
  { youtubeId: 'SS3lIQdKP-A', title: 'Mohit Chauhan - Masakali' },
  // ── Shaan ──
  { youtubeId: '64KSVbMDr0c', title: 'Shaan - Tanha Dil' },
  // ── Indie ──
  { youtubeId: 'Il7Nv270zNk', title: 'Prateek Kuhad - cold/mess' },
  { youtubeId: 'BmUe3-sfr7E', title: 'Prateek Kuhad - Kasoor' },
  { youtubeId: 'v2-9rIL_f4w', title: 'Ritviz - Udd Gaye' },
  { youtubeId: '_kUrW9SEaJc', title: 'Ritviz - Sage' },
  // ── Global ──
  { youtubeId: 'ktvTqknDobU', title: 'Pharrell Williams - Happy' },
  { youtubeId: 'PT2_F-1esPk', title: 'Justin Bieber ft. The Kid LAROI - Stay' },
  { youtubeId: 'fRh_vgS2dFE', title: 'Justin Bieber - Sorry' },
  { youtubeId: 'OPf0YbXqDm0', title: 'Mark Ronson ft. Bruno Mars - Uptown Funk' },
  { youtubeId: '09R8_2nJtjg', title: 'Maroon 5 - Sugar' },
  { youtubeId: 'h_D3VFfhvs4', title: 'Maroon 5 - She Will Be Loved' },
  { youtubeId: '60ItHLz5WEA', title: 'Alan Walker - Faded' },
  { youtubeId: 'RgKAFK5djSk', title: 'Wiz Khalifa - See You Again' },
  { youtubeId: 'YQHsXMglC9A', title: 'Adele - Hello' },
  { youtubeId: 'bo_efYhYU2A', title: 'Adele - Someone Like You' },
];


app.post('/groups/:id/auto-add', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const { addedBy } = await c.req.json<{ currentTitle?: string; addedBy: string }>();

  // Pick a random song from the catalog
  const pick = SONG_CATALOG[Math.floor(Math.random() * SONG_CATALOG.length)];
  const { youtubeId: videoId, title } = pick;
  const thumbnail = `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`;

  try {
    const { nanoid } = await import('nanoid');
    const songId = nanoid(10);
    const { songs: songsTable } = await import('./database/schema');
    const { sql: sqlExpr } = await import('drizzle-orm');
    const maxRow = await db
      .select({ maxPos: sqlExpr<number>`COALESCE(MAX(position), -1)` })
      .from(songsTable)
      .where(eq(songsTable.groupId, groupId))
      .get();
    const position = (maxRow?.maxPos ?? -1) + 1;

    const song = {
      id: songId, groupId, youtubeId: videoId, title,
      thumbnail, duration: '', addedBy, position, votes: 0, createdAt: Date.now(),
    };
    await db.insert(songsTable).values(song);

    return c.json(song);
  } catch (err) {
    console.error('auto-add error:', err);
    return c.json({ error: String(err) }, 500);
  }
});
// ─── YouTube Search ───────────────────────────────────────────────────────────

app.get('/search', async (c) => {
  const q = c.req.query('q')?.trim();
  if (!q) return c.json({ results: [] });

  try {
    const searchRes = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAQ%3D%3D`,
      { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36' } }
    );
    const html = await searchRes.text();

    const dataMatch = html.match(/var ytInitialData = ({.+?});<\/script>/s);
    if (!dataMatch) return c.json({ results: [] });

    const ytData = JSON.parse(dataMatch[1]);
    const contents =
      ytData?.contents?.twoColumnSearchResultsRenderer?.primaryContents
        ?.sectionListRenderer?.contents?.[0]?.itemSectionRenderer?.contents ?? [];

    const results: { youtubeId: string; title: string; thumbnail: string; channel: string; duration: string }[] = [];

    for (const item of contents) {
      const vr = item?.videoRenderer;
      if (!vr?.videoId) continue;

      const title = vr.title?.runs?.[0]?.text || '';
      const channel = vr.ownerText?.runs?.[0]?.text || vr.shortBylineText?.runs?.[0]?.text || '';
      const duration = vr.lengthText?.simpleText || '';
      const thumbnail = `https://img.youtube.com/vi/${vr.videoId}/mqdefault.jpg`;

      results.push({ youtubeId: vr.videoId, title, thumbnail, channel, duration });
      if (results.length >= 8) break;
    }

    return c.json({ results });
  } catch (err) {
    console.error('search error:', err);
    return c.json({ results: [] });
  }
});

app.get('/ping', (c) => c.json({ message: `Pong! ${Date.now()}` }));
export { RoomHub };
export default app;
