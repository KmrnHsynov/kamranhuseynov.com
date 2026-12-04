// Chess.com Published-Data API client: serial requests, backoff on 429, immutable-month caching.
const BASE = 'https://api.chess.com/pub/player/';
const GAP_MS = 250;
const TIME_CLASSES = new Set(['bullet', 'blitz', 'rapid', 'daily']);
const DRAW_CODES = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function getJson(url, attempt = 0) {
  let res;
  try {
    res = await fetch(url);
  } catch {
    throw new ApiError("Couldn't reach Chess.com. Check your connection (or a content blocker) and try again.", 0);
  }
  if (res.status === 429 && attempt < 3) {
    await sleep(1000 * 2 ** attempt);
    return getJson(url, attempt + 1);
  }
  if (res.status === 404) throw new ApiError('Player not found on Chess.com.', 404);
  if (!res.ok) throw new ApiError(`Chess.com API error (${res.status}).`, res.status);
  return res.json();
}

export async function fetchArchives(username) {
  const data = await getJson(`${BASE}${encodeURIComponent(username.toLowerCase())}/games/archives`);
  return data.archives || [];
}

/** "…/games/2025/03" → "2025/03" */
export const monthKey = (url) => url.split('/games/')[1];

/** Is the archive month earlier than the current UTC month (i.e. it can no longer change)? */
export function isPastMonth(key, now = new Date()) {
  const [y, m] = key.split('/').map(Number);
  return y * 12 + m < now.getUTCFullYear() * 12 + now.getUTCMonth() + 1;
}

export async function fetchMonth(url) {
  const data = await getJson(url);
  await sleep(GAP_MS);
  return data.games || [];
}

/** Normalize a raw PubAPI game for `username`; returns null for games we don't analyse. */
export function normalizeGame(g, username) {
  if (g.rules !== 'chess' || !TIME_CLASSES.has(g.time_class) || !g.pgn) return null;
  const u = username.toLowerCase();
  const isWhite = g.white?.username?.toLowerCase() === u;
  const isBlack = g.black?.username?.toLowerCase() === u;
  if (!isWhite && !isBlack) return null;
  const me = isWhite ? g.white : g.black;
  const opp = isWhite ? g.black : g.white;
  const result = me.result === 'win' ? 'win' : DRAW_CODES.has(me.result) ? 'draw' : 'loss';
  return {
    url: g.url,
    username: u,
    pgn: g.pgn,
    endTime: g.end_time * 1000,
    timeClass: g.time_class,
    timeControl: g.time_control,
    rated: !!g.rated,
    color: isWhite ? 'w' : 'b',
    result,
    termination: me.result === 'win' ? opp.result : me.result,
    rating: me.rating,
    opponent: opp.username,
    opponentRating: opp.rating,
    ecoUrl: g.eco || null,
    chesscomAccuracy: g.accuracies ? g.accuracies[isWhite ? 'white' : 'black'] : null,
  };
}
