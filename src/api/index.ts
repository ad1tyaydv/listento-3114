import { Hono } from 'hono';
import { cors } from "hono/cors";
import { drizzle } from 'drizzle-orm/d1';
import { groups, songs, playbackState, joinRequests, songVoters, reactions } from './database/schema';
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

// ─── Reactions ────────────────────────────────────────────────────────────────

app.post('/groups/:id/reactions', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const { emoji, userName } = await c.req.json<{ emoji: string; userName: string }>();

  if (!emoji || !userName) return c.json({ error: 'emoji and userName required' }, 400);

  const id = nanoid(10);
  const now = Date.now();
  await db.insert(reactions).values({ id, groupId, emoji, userName, createdAt: now });

  return c.json({ id, emoji, userName, createdAt: now });
});

// Get recent reactions (last 5 seconds)
app.get('/groups/:id/reactions', async (c) => {
  const db = drizzle(c.env.DB);
  const groupId = c.req.param('id');
  const now = Date.now();
  const recent = await db.select()
    .from(reactions)
    .where(and(eq(reactions.groupId, groupId), sql`${reactions.createdAt} > ${now - 5000}`))
    .orderBy(sql`${reactions.createdAt} DESC`);

  return c.json(recent);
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

app.get('/ping', (c) => c.json({ message: `Pong! ${Date.now()}` }));
export { RoomHub };
export default app;
