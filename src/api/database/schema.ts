import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export const groups = sqliteTable("groups", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: integer("created_at").notNull(),
  requireApproval: integer("require_approval").notNull().default(0), // 0 = open, 1 = approval required
  creatorToken: text("creator_token").notNull().default(""), // secret token stored in creator's session
});

export const songs = sqliteTable("songs", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull(),
  youtubeId: text("youtube_id").notNull(),
  title: text("title").notNull(),
  thumbnail: text("thumbnail").notNull(),
  duration: text("duration").notNull().default(""),
  addedBy: text("added_by").notNull(),
  position: integer("position").notNull().default(0),
  votes: integer("votes").notNull().default(0),
  createdAt: integer("created_at").notNull(),
});

export const playbackState = sqliteTable("playback_state", {
  groupId: text("group_id").primaryKey(),
  currentSongId: text("current_song_id"),
  isPlaying: integer("is_playing").notNull().default(0),
  currentTime: integer("current_time").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
});

export const songVoters = sqliteTable("song_voters", {
  id: text("id").primaryKey(),           // songId + '_' + voterToken
  songId: text("song_id").notNull(),
  voterToken: text("voter_token").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const joinRequests = sqliteTable("join_requests", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull(),
  userName: text("user_name").notNull(),
  requestToken: text("request_token").notNull(), // unique token per request, stored in requester's session
  status: text("status").notNull().default("pending"), // pending | approved | declined
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const reactions = sqliteTable("reactions", {
  id: text("id").primaryKey(),
  groupId: text("group_id").notNull(),
  emoji: text("emoji").notNull(),
  userName: text("user_name").notNull(),
  createdAt: integer("created_at").notNull(),
});
