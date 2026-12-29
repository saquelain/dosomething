// What this browser remembers. Everything still works if it remembers nothing.

const KEY = 'tributary/1';
const KEEP_GAMES = 16;

export class Store {
  constructor(data) {
    this.data = { open: null, games: {}, atlas: [], totals: true, ...(data || this.read()) };
  }

  read() {
    try {
      return JSON.parse(localStorage.getItem(KEY)) || {};
    } catch {
      return {};
    }
  }

  write() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Private windows and full disks: play on without saving.
    }
  }

  /** Keep a game, dropping the ones not touched for longest. */
  keepGame(id, puzzle, state) {
    const { games } = this.data;
    games[id] = { puzzle, state, at: Date.now() };
    const old = Object.keys(games).sort((a, b) => games[b].at - games[a].at).slice(KEEP_GAMES);
    for (const k of old) delete games[k];
    this.data.open = id;
    this.write();
  }

  finish(entry) {
    const { atlas } = this.data;
    const k = atlas.findIndex((e) => e.id === entry.id);
    // A sheet solved twice keeps its place and its first time.
    if (k < 0) atlas.unshift(entry);
    if (atlas.length > 400) atlas.length = 400;
    this.write();
  }

  finished(id) {
    return this.data.atlas.find((e) => e.id === id);
  }
}
