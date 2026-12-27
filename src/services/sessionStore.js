const session = require('express-session');

/**
 * Custom SQLite-backed express-session Store using better-sqlite3.
 * Persists sessions across server restarts and deployments.
 */
class SQLiteSessionStore extends session.Store {
  constructor(db, options = {}) {
    super();
    this.db = db;
    this.ttlMs = options.ttlMs || 7 * 24 * 60 * 60 * 1000;
    this.cleanupIntervalMs = options.cleanupIntervalMs || 15 * 60 * 1000;

    this.getStmt = this.db.prepare(
      'SELECT sess, expired FROM sessions WHERE sid = ? AND expired > ?'
    );
    this.setStmt = this.db.prepare(`
      INSERT INTO sessions (sid, sess, expired)
      VALUES (?, ?, ?)
      ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expired = excluded.expired
    `);
    this.destroyStmt = this.db.prepare('DELETE FROM sessions WHERE sid = ?');
    this.touchStmt = this.db.prepare('UPDATE sessions SET expired = ? WHERE sid = ?');
    this.pruneStmt = this.db.prepare('DELETE FROM sessions WHERE expired <= ?');

    // Run initial cleanup
    this.prune();

    this.timer = setInterval(() => {
      try {
        this.prune();
      } catch (_) {
        // ignore background cleanup errors
      }
    }, this.cleanupIntervalMs);

    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  _getExpiry(sess) {
    if (sess && sess.cookie && sess.cookie.expires) {
      return new Date(sess.cookie.expires).getTime();
    }
    const maxAge = sess && sess.cookie && typeof sess.cookie.maxAge === 'number'
      ? sess.cookie.maxAge
      : this.ttlMs;
    return Date.now() + maxAge;
  }

  prune() {
    this.pruneStmt.run(Date.now());
  }

  close() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  get(sid, callback) {
    try {
      const row = this.getStmt.get(sid, Date.now());
      if (!row) return callback(null, null);
      const data = JSON.parse(row.sess);
      return callback(null, data);
    } catch (err) {
      return callback(err);
    }
  }

  set(sid, sess, callback) {
    try {
      const expired = this._getExpiry(sess);
      this.setStmt.run(sid, JSON.stringify(sess), expired);
      return callback && callback(null);
    } catch (err) {
      return callback && callback(err);
    }
  }

  destroy(sid, callback) {
    try {
      this.destroyStmt.run(sid);
      return callback && callback(null);
    } catch (err) {
      return callback && callback(err);
    }
  }

  touch(sid, sess, callback) {
    try {
      const expired = this._getExpiry(sess);
      this.touchStmt.run(expired, sid);
      return callback && callback(null);
    } catch (err) {
      return callback && callback(err);
    }
  }
}

module.exports = { SQLiteSessionStore };
