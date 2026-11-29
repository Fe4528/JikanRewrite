const { DatabaseSync } = require('node:sqlite');
const { mkdirSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');

class JikanSQLiteDatabase {
    static #db;
    static #statements;

    static {
        const data_dir = path.resolve(process.cwd(), 'data');

        mkdirSync(data_dir, { recursive: true });

        this.#db = new DatabaseSync(
            path.join(data_dir, 'jikan_sessions.db')
        );

        this.#db.exec(`
            pragma journal_mode = wal;
            pragma synchronous = full;
            pragma foreign_keys = on;
            pragma busy_timeout = 5000;
        `);

        this.#db.exec(`
            create table if not exists active_sessions (
                guild_id text not null,
                user_id text not null,
                user_name text not null,
                channel_id text not null,
                elapsed_ms integer not null default 0
                    check (elapsed_ms >= 0),
                session_id text not null unique,
                checkpointed_at integer not null,
                primary key (guild_id, user_id)
            );

            create table if not exists pending_finalizations (
                session_id text primary key,
                guild_id text not null,
                user_id text not null,
                user_name text not null,
                channel_id text not null,
                duration_ms integer not null
                    check (duration_ms >= 0),
                finalized_at integer not null
            );

            create index if not exists idx_pending_finalizations_time
            on pending_finalizations(finalized_at);
        `);

        this.#statements = {
            createSession: this.#db.prepare(`
                insert into active_sessions (
                    guild_id,
                    user_id,
                    user_name,
                    channel_id,
                    elapsed_ms,
                    session_id,
                    checkpointed_at
                ) values (?, ?, ?, ?, ?, ?, ?)
            `),

            getSession: this.#db.prepare(`
                select *
                from active_sessions
                where guild_id = ? and user_id = ?
            `),

            getAllSessions: this.#db.prepare(`
                select *
                from active_sessions
            `),

            checkpointSession: this.#db.prepare(`
                update active_sessions
                set
                    user_name = ?,
                    channel_id = ?,
                    elapsed_ms = ?,
                    checkpointed_at = ?
                where
                    guild_id = ?
                    and user_id = ?
                    and session_id = ?
            `),

            deleteSession: this.#db.prepare(`
                delete from active_sessions
                where
                    guild_id = ?
                    and user_id = ?
                    and session_id = ?
            `),

            getPendingById: this.#db.prepare(`
                select *
                from pending_finalizations
                where session_id = ?
            `),

            getPendingFinalizations: this.#db.prepare(`
                select *
                from pending_finalizations
                order by rowid asc
            `),

            insertPending: this.#db.prepare(`
                insert into pending_finalizations (
                    session_id,
                    guild_id,
                    user_id,
                    user_name,
                    channel_id,
                    duration_ms,
                    finalized_at
                ) values (?, ?, ?, ?, ?, ?, ?)
                on conflict(session_id) do nothing
            `),

            deletePending: this.#db.prepare(`
                delete from pending_finalizations
                where session_id = ?
            `)
        };
    }

    static #validateString(value, name) {
        if (typeof value !== 'string' || value.length === 0) {
            throw new TypeError(`${name} must be a non-empty string`);
        }
    }

    static #validateInteger(value, name) {
        if (!Number.isSafeInteger(value) || value < 0) {
            throw new TypeError(`${name} must be a non-negative safe integer`);
        }
    }

    /**
     * Create a new active session
     */
    static createSession({
        guild_id,
        user_id,
        user_name,
        channel_id,
        elapsed_ms = 0,
        session_id = randomUUID(),
        checkpointed_at = Date.now()
    }) {
        this.#validateString(guild_id, 'guild_id');
        this.#validateString(user_id, 'user_id');
        this.#validateString(user_name, 'user_name');
        this.#validateString(channel_id, 'channel_id');
        this.#validateString(session_id, 'session_id');

        this.#validateInteger(elapsed_ms, 'elapsed_ms');
        this.#validateInteger(checkpointed_at, 'checkpointed_at');

        this.#statements.createSession.run(
            guild_id,
            user_id,
            user_name,
            channel_id,
            elapsed_ms,
            session_id,
            checkpointed_at
        );

        return {
            guild_id,
            user_id,
            user_name,
            channel_id,
            elapsed_ms,
            session_id,
            checkpointed_at
        };
    }

    /**
     * Get active session
     */
    static getSession(guild_id, user_id) {
        this.#validateString(guild_id, 'guild_id');
        this.#validateString(user_id, 'user_id');

        return this.#statements.getSession.get(guild_id, user_id) ?? null;
    }

    /**
     * Retrieve all active sessions
     */
    static getAllSessions() {
        return this.#statements.getAllSessions.all();
    }

    /**
     * Save a session checkpoint
     * Returns false if the session no longer exists or its ID doesn't match
     */
    static checkpointSession({
        guild_id,
        user_id,
        user_name,
        channel_id,
        elapsed_ms,
        session_id,
        checkpointed_at = Date.now()
    }) {
        this.#validateString(guild_id, 'guild_id');
        this.#validateString(user_id, 'user_id');
        this.#validateString(user_name, 'user_name');
        this.#validateString(channel_id, 'channel_id');
        this.#validateString(session_id, 'session_id');

        this.#validateInteger(elapsed_ms, 'elapsed_ms');
        this.#validateInteger(checkpointed_at, 'checkpointed_at');

        const result = this.#statements.checkpointSession.run(
            user_name,
            channel_id,
            elapsed_ms,
            checkpointed_at,
            guild_id,
            user_id,
            session_id
        );

        return result.changes === 1;
    }

    /**
     * Delete an active session but only if its ID still matches
     */
    static deleteSession(guild_id, user_id, session_id) {
        this.#validateString(guild_id, 'guild_id');
        this.#validateString(user_id, 'user_id');
        this.#validateString(session_id, 'session_id');

        const result = this.#statements.deleteSession.run(
            guild_id,
            user_id,
            session_id
        );

        return result.changes === 1;
    }

    /**
     * Move an active session into the pending-finalization queue
     */
    static finalizeSession({
        guild_id,
        user_id,
        session_id,
        duration_ms,
        finalized_at = Date.now()
    }) {
        this.#validateString(guild_id, 'guild_id');
        this.#validateString(user_id, 'user_id');
        this.#validateString(session_id, 'session_id');

        this.#validateInteger(duration_ms, 'duration_ms');
        this.#validateInteger(finalized_at, 'finalized_at');

        // Already queued, don't create another finalization
        const existing = this.#statements.getPendingById.get(session_id);

        if (existing) {
            return existing;
        }

        this.#db.exec('begin immediate');

        try {
            const session = this.#statements.getSession.get(
                guild_id,
                user_id
            );

            if (!session || session.session_id !== session_id) {
                this.#db.exec('rollback');
                return null;
            }

            const pending = {
                session_id,
                guild_id,
                user_id,
                user_name: session.user_name,
                channel_id: session.channel_id,
                duration_ms,
                finalized_at
            };

            this.#statements.insertPending.run(
                pending.session_id,
                pending.guild_id,
                pending.user_id,
                pending.user_name,
                pending.channel_id,
                pending.duration_ms,
                pending.finalized_at
            );

            this.#statements.deleteSession.run(guild_id, user_id, session_id);

            this.#db.exec('commit');

            return pending;
        } catch (error) {
            this.#db.exec('rollback');
            throw error;
        }
    }

    /**
     * Retrieve sessions waiting to be credited to MySQL
     */
    static getPendingFinalizations() {
        return this.#statements.getPendingFinalizations.all();
    }

    /**
     * Remove a pending finalization after successful MySQL processing
     */
    static deletePendingFinalization(session_id) {
        this.#validateString(session_id, 'session_id');

        const result = this.#statements.deletePending.run(session_id);

        return result.changes === 1;
    }

    static close() {
        if (!this.#db) return;

        this.#db.close();

        this.#db = null;
        this.#statements = null;
    }
}

module.exports = JikanSQLiteDatabase;
