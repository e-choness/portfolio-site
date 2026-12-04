// stats-data.js — visit statistics for the Stats app, the telemetry panel, the
// Blog list and the terminal, from two sources:
//   stats.json  the nightly snapshot (assets/data/stats.json), written by
//               scripts/fetch-stats.mjs in the deploy workflow from GoatCounter's
//               API: daily chart, top posts, windows, games, countries.
//   liveCount   GoatCounter's public counter (analytics.js), for current totals
//               and the chart's days after the snapshot (loadDaily).
// Both are optional: local builds have neither, and a blocked tracker or a
// failed nightly sync leaves one missing, so every caller has an empty state.
import { liveCount, liveCountSince } from './analytics.js';

let promise = null;

// The nightly snapshot, fetched once; null when the build has none.
export function loadStats(content) {
  const url = content && content.site && content.site.statsUrl;
  if (!promise) {
    promise = url
      ? fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      : Promise.resolve(null);
  }
  return promise;
}

// Visit totals { last7, last30, allTime }: live counts where the counter
// answers, else the nightly snapshot; null for a figure neither has.
export async function loadVisits(content) {
  const [stats, week, month, all] = await Promise.all([
    loadStats(content),
    liveCount('TOTAL', 'week'),
    liveCount('TOTAL', 'month'),
    liveCount('TOTAL'),
  ]);
  const nightly = (stats && stats.visits) || {};
  return {
    last7: week ?? nightly.last7 ?? null,
    last30: month ?? nightly.last30 ?? null,
    allTime: all ?? nightly.allTime ?? null,
  };
}

const DAY = 86400e3;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

// Visits per day for the 30 days ending today (UTC), oldest first, whatever
// the date and however old the snapshot is: { daily: [{ day, count, live }], live }.
// Days the snapshot covers come from it; the rest (from the snapshot's own,
// partial, day through today) come from the live counter as differences of
// "visits since day D" counts. `count` is null for a day neither source knows.
export async function loadDaily(content, allTime = null, now = Date.now()) {
  const stats = await loadStats(content);
  const days = Array.from({ length: 30 }, (_, i) => isoDay(now - (29 - i) * DAY));
  const known = new Map(((stats && stats.daily) || []).map((d) => [d.day, d.count]));
  const synced = stats && Date.parse(stats.generatedAt) ? isoDay(Date.parse(stats.generatedAt)) : '';
  // The live counter answers "since D, until now", so it fills one contiguous
  // run: from the snapshot's day (or the window's start) through today.
  const first = days.findIndex((d) => !synced || d >= synced);
  const tail = first < 0 ? [] : days.slice(first);

  const since = await mapLimit(tail, 4, (d) => liveCountSince(d));
  const live = new Map();
  const monotonic = since.every((n, i) => n != null && (i === 0 || n <= since[i - 1]));
  // A counter that ignored `start` would answer the all-time total, charting
  // the whole history as recent days. With earlier visits on record, "since
  // the snapshot's day" can't equal all time, so reject that answer.
  const history = Boolean(stats && stats.visits && stats.visits.allTime > 0);
  const ignoredStart = history && allTime > 0 && since[0] === allTime;
  if (tail.length && monotonic && !ignoredStart) {
    tail.forEach((d, i) => live.set(d, since[i] - (since[i + 1] ?? 0)));
  }

  // Live where the counter answered; else the snapshot (its own last day is
  // partial, but better than nothing); else unknown.
  const daily = days.map((day) =>
    live.has(day) ? { day, count: live.get(day), live: true }
    : known.has(day) ? { day, count: known.get(day), live: false }
    : { day, count: null, live: false });
  return { daily, live: live.size };
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export const fmt = (n) => Number(n || 0).toLocaleString('en-US');

// "3 h ago", "2 days ago"
export function ago(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const mins = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

// The Arcade game's display name, from the registry in content.json.
export function gameName(content, id) {
  const game = ((content && content.arcade) || []).find((g) => g.id === id);
  return (game && game.name) || id;
}
