const session = require('express-session');
const config = require('../config/env');

class SQLiteSessionStore extends session.Store {
  constructor(dbOrGetter, options = {}) {
    super();
    this.getDb = typeof dbOrGetter === 'function' ? dbOrGetter : () => dbOrGetter;
    this.ttlMs = options.ttlMs || 7 * 24 * 60 * 60 * 1000;
    this.cleanupIntervalMs = options.cleanupIntervalMs || 15 * 60 * 1000;
    this.writeCount = 0;

    this.timer = null;
    if (!config.IS_VERCEL) {
      this.timer = setInterval(() => {
        this.prune().catch(() => {});
      }, this.cleanupIntervalMs);

      if (typeof this.timer.unref === 'function') {
        this.timer.unref();
      }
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

  async prune() {
    const db = this.getDb();
    await db.run('DELETE FROM sessions WHERE expired <= ?', [Date.now()]);
  }

  close() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  get(sid, callback) {
    Promise.resolve()
      .then(async () => {
        const db = this.getDb();
        const row = await db.get(
          'SELECT sess, expired FROM sessions WHERE sid = ? AND expired > ?',
          [sid, Date.now()]
        );
        if (!row) return null;
        return JSON.parse(row.sess);
      })
      .then((data) => callback(null, data))
      .catch((err) => callback(err));
  }

  set(sid, sess, callback) {
    Promise.resolve()
      .then(async () => {
        const db = this.getDb();
        const expired = this._getExpiry(sess);
        await db.run(
          `INSERT INTO sessions (sid, sess, expired)
           VALUES (?, ?, ?)
           ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expired = excluded.expired`,
          [sid, JSON.stringify(sess), expired]
        );
        this.writeCount++;
        if (config.IS_VERCEL && this.writeCount % 25 === 0) {
          await this.prune();
        }
      })
      .then(() => callback && callback(null))
      .catch((err) => callback && callback(err));
  }

  destroy(sid, callback) {
    Promise.resolve()
      .then(async () => {
        const db = this.getDb();
        await db.run('DELETE FROM sessions WHERE sid = ?', [sid]);
      })
      .then(() => callback && callback(null))
      .catch((err) => callback && callback(err));
  }

  touch(sid, sess, callback) {
    Promise.resolve()
      .then(async () => {
        const db = this.getDb();
        const expired = this._getExpiry(sess);
        await db.run('UPDATE sessions SET expired = ? WHERE sid = ?', [expired, sid]);
      })
      .then(() => callback && callback(null))
      .catch((err) => callback && callback(err));
  }
}

module.exports = { SQLiteSessionStore };
