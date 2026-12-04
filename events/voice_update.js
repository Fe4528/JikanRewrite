const { JikanDBError, ms_convert, consoleColor } = require('#jikan/utils.js');
const JikanTempTime = require('#jikan/jikan_temptime.js');
const JikanMySQLDatabase = require('#jikan/jikan_mysql_manager.js');
const JikanSQLiteDatabase = require('#jikan/jikan_session_store.js');
const JikanWebhookManager = require('#jikan/jikan_webhook.js');
const JikanCache = require('#jikan/jikan_cache.js');

const processing = new Map();

let pending_drain = null;

function getSessionKey(guild_id, user_id) {
    return `${guild_id}:${user_id}`;
}

/**
 * Process pending finalizations in insertion order
 */
async function drainPendingFinalizations() {
    if (pending_drain) return pending_drain;

    pending_drain = (async () => {
        while (true) {
            const pending =
                JikanSQLiteDatabase.getPendingFinalizations()[0];

            if (!pending) return true;

            try {
                await JikanMySQLDatabase.finalizeUserSession({
                    user_id: pending.user_id,
                    user_name: pending.user_name,
                    guild_id: pending.guild_id,
                    session_id: pending.session_id,
                    duration_ms: pending.duration_ms
                });

                const deleted =
                    JikanSQLiteDatabase.deletePendingFinalization(
                        pending.session_id
                    );

                if (!deleted) {
                    throw new Error(
                        `Could not remove pending session ${pending.session_id}`
                    );
                }

            } catch (error) {
                console.error(
                    `Pending session ${pending.session_id} could not be processed:`,
                    error
                );

                // Keep this and all later sessions queued.
                return false;
            }
        }
    })().finally(() => {
        pending_drain = null;
    });

    return pending_drain;
}

/**
 * Move an active session into the pending queue.
 * duration_ms is supplied by the caller because startup recovery
 * sometimes deliberately excludes an unconfirmed time segment.
 */
function queueFinalization(guild_id, session, duration_ms, finalized_at = Date.now()) {
    if (!session.session_id) {
        throw new Error(
            `Missing session_id for ${guild_id}/${session.user_id}`
        );
    }

    if (!Number.isSafeInteger(duration_ms) || duration_ms < 0) {
        throw new Error('Invalid session duration');
    }

    if (duration_ms === 0) {
        JikanSQLiteDatabase.deleteSession(
            guild_id,
            session.user_id,
            session.session_id
        );

        return null;
    }

    const pending = JikanSQLiteDatabase.finalizeSession({
        guild_id,
        user_id: session.user_id,
        session_id: session.session_id,
        duration_ms,
        finalized_at
    });

    if (!pending) {
        throw new Error(
            `Active SQLite session not found: ${session.session_id}`
        );
    }

    return pending;
}

/**
 * Save an active session checkpoint
 */
function checkpointSession(guild_id, session, now = Date.now(), channel_id = session.channel_id) {
    const segment_ms = session.startup_unconfirmed
        ? 0
        : now - session.vc_time;

    if (!Number.isSafeInteger(segment_ms) || segment_ms < 0) {
        throw new Error(
            `Invalid checkpoint interval for ${session.session_id}`
        );
    }

    const elapsed_ms = session.elapsed_ms + segment_ms;

    const saved = JikanSQLiteDatabase.checkpointSession({
        guild_id,
        user_id: session.user_id,
        user_name: session.user_name,
        channel_id,
        elapsed_ms,
        session_id: session.session_id,
        checkpointed_at: now
    });

    if (saved) {
        session.elapsed_ms = elapsed_ms;
        session.vc_time = now;
        session.channel_id = channel_id;
        session.startup_unconfirmed = false;
    }

    return saved;
}

async function processChange(guild, member, old_channel, new_channel, event_time = Date.now()) {
    const locale = JikanCache.getServerLangCache(guild.id);
    const server_temp = JikanTempTime.getServer(guild.id);

    try {
        // join
        if (new_channel && !old_channel) {
            if (member.roles.cache.has(JikanCache.getServerIgnoredRoleCache(guild.id))) {
                console.log(consoleColor('Detected ignored role in user', 'red'));
                return;
            }
            
            let existing = server_temp.get(member.id);

            if (!existing) {
                const persisted = JikanSQLiteDatabase.getSession(
                    guild.id,
                    member.id
                );

                if (persisted) {
                    existing = {
                        ...persisted,
                        startup_unconfirmed: true
                    };
                }
            }

            if (existing) {
                console.log(consoleColor(
                    `Existing session found for ${member.id}. Closing stale session first.`,
                    'yellow'
                ));

                queueFinalization(
                    guild.id,
                    existing,
                    existing.elapsed_ms ?? 0,
                    event_time
                );

                JikanTempTime.removeUserInServerTemp({
                    guild_id: guild.id,
                    user_id: member.id
                });

                await drainPendingFinalizations();
            }

            await JikanMySQLDatabase.addUser({
                user_id: member.id,
                user_name: member.user.username
            });

            const session = JikanSQLiteDatabase.createSession({
                guild_id: guild.id,
                user_id: member.id,
                user_name: member.user.username,
                channel_id: new_channel.id,
                checkpointed_at: event_time
            });

            JikanTempTime.addUserInServerTemp({
                guild_id: guild.id,
                user_id: member.id,
                user_name: member.user.username,
                channel_id: new_channel.id,
                session_id: session.session_id,
                elapsed_ms: 0,
                vc_time: event_time,
                startup_unconfirmed: false
            });

            JikanWebhookManager.sendVCLog(
                'join', member, locale, null, null, new_channel
            ).catch(console.error);

            console.log(`User %s SET time`, member.id);
            console.log(`User %s joined Channel %s`, member.id, new_channel.id);
        }

        // channle move
        else if (old_channel && new_channel) {
            const session = server_temp.get(member.id);

            if (session?.session_id) {
                const saved = checkpointSession(
                    guild.id,
                    session,
                    event_time,
                    new_channel.id
                );

                if (!saved) {
                    console.log(consoleColor(
                        `Could not checkpoint session for ${member.id}`,
                        'red'
                    ));
                }
            }

            JikanWebhookManager.sendVCLog(
                'move', member, locale, null, old_channel, new_channel
            ).catch(console.error);

            console.log(`User %s moved to Channel %s`, member.id, new_channel.id);
        }

        // leave
        else if (!new_channel && old_channel) {
            const session = server_temp.get(member.id);

            if (!session) {
                console.log(consoleColor(
                    `User ${member.id} has no active temp session`,
                    'red'
                ));
                return;
            }

            const segment_ms = session.startup_unconfirmed ? 0 : event_time - session.vc_time;

            if (!Number.isSafeInteger(segment_ms) || segment_ms < 0) {
                console.log(consoleColor(
                    `User ${member.id} has an invalid session interval`,
                    'red'
                ));
                return;
            }

            const duration_ms = session.elapsed_ms + segment_ms;

            const pending = queueFinalization(
                guild.id,
                session,
                duration_ms,
                event_time
            );

            JikanTempTime.removeUserInServerTemp({
                guild_id: guild.id,
                user_id: member.id
            });

            if (pending) {
                await drainPendingFinalizations();
            }

            JikanWebhookManager.sendVCLog(
                'leave',
                member,
                locale,
                duration_ms,
                old_channel,
                null
            ).catch(console.error);

            console.log(
                `User %s left Channel %s; VC time: %s [%s]`,
                member.id,
                old_channel.id,
                ms_convert(duration_ms),
                duration_ms
            );
        }

    } catch (e) {
        if (e instanceof JikanDBError) {
            console.log(e);
        } else {
            console.log(e.stack || e);
        }
    }
}

module.exports.changeDetected = async (os, ns, client, event_time = Date.now()) => {
    const guild = ns.guild ?? os.guild;
    const member = ns.member ?? os.member;

    if (!guild) {
        console.log(consoleColor('Cannot find guild.', 'yellow'));
        return;
    }

    if (!member) {
        console.log(consoleColor('Cannot find member.', 'yellow'));
        return;
    }

    const old_channel = os.channel;
    const new_channel = ns.channel;

    if (old_channel === new_channel) return;

    const key = getSessionKey(guild.id, member.id);
    const previous = processing.get(key) ?? Promise.resolve();

    const current = previous
        .catch(error => {
            console.error('Previous voice event failed:', error);
        })
        .then(() => processChange(
            guild,
            member,
            old_channel,
            new_channel,
            event_time
        ));

    processing.set(key, current);

    try {
        await current;
    } finally {
        if (processing.get(key) === current) {
            processing.delete(key);
        }
    }
};

module.exports.restoreSessions = async (client, buffered_events, ensure_guild_cached) => {
    await drainPendingFinalizations();

    const recovery_time = Date.now();
    const saved_sessions = JikanSQLiteDatabase.getAllSessions();

    for (const session of saved_sessions) {
        JikanTempTime.addUserInServerTemp({
            guild_id: session.guild_id,
            user_id: session.user_id,
            user_name: session.user_name,
            channel_id: session.channel_id,
            session_id: session.session_id,
            elapsed_ms: session.elapsed_ms,
            vc_time: recovery_time,
            startup_unconfirmed: true
        });
    }

    const reconcileVoiceCache = async () => {
        const connected = new Set();
        const now = Date.now();

        for (const guild of client.guilds.cache.values()) {
            for (const voice_state of guild.voiceStates.cache.values()) {
                if (!voice_state.channelId) continue;

                const user_id = voice_state.id;
                if (!user_id) continue;

                const key = getSessionKey(guild.id, user_id);
                connected.add(key);

                const member =
                    voice_state.member ??
                    guild.members.cache.get(user_id);

                if (member?.user.bot) continue;

                const server_temp = JikanTempTime.getServer(guild.id);
                let session = server_temp.get(user_id);

                if (!session) {
                    if (!member) continue;

                    await JikanMySQLDatabase.addUser({
                        user_id,
                        user_name: member.user.username
                    });

                    const created = JikanSQLiteDatabase.createSession({
                        guild_id: guild.id,
                        user_id,
                        user_name: member.user.username,
                        channel_id: voice_state.channelId,
                        checkpointed_at: now
                    });

                    JikanTempTime.addUserInServerTemp({
                        guild_id: guild.id,
                        user_id,
                        user_name: member.user.username,
                        channel_id: voice_state.channelId,
                        session_id: created.session_id,
                        elapsed_ms: 0,
                        vc_time: now,
                        startup_unconfirmed: false
                    });

                    continue;
                }

                if (session.startup_unconfirmed || session.channel_id !== voice_state.channelId) {
                    const saved = JikanSQLiteDatabase.checkpointSession({
                        guild_id: guild.id,
                        user_id,
                        user_name: session.user_name,
                        channel_id: voice_state.channelId,
                        elapsed_ms: session.elapsed_ms,
                        session_id: session.session_id,
                        checkpointed_at: now
                    });

                    if (!saved) {
                        throw new Error(`Could not restore session ${session.session_id}`);
                    }

                    session.channel_id = voice_state.channelId;
                    session.vc_time = now;
                    session.startup_unconfirmed = false;
                }
            }
        }

        for (const { guild_id, session } of JikanTempTime.getAllSessions()) {
            const key = getSessionKey(guild_id, session.user_id);

            if (connected.has(key)) continue;

            queueFinalization(
                guild_id,
                session,
                session.elapsed_ms,
                now
            );

            JikanTempTime.removeUserInServerTemp({
                guild_id,
                user_id: session.user_id
            });
        }

        await drainPendingFinalizations();
    };

    while (true) {
        while (buffered_events.length > 0) {
            const event = buffered_events.shift();

            const guild = event.ns.guild ?? event.os.guild;
            const member = event.ns.member ?? event.os.member;

            if (!guild || !member || member.user.bot) continue;

            await ensure_guild_cached(guild.id);

            await module.exports.changeDetected(
                event.os,
                event.ns,
                client,
                event.received_at
            );
        }

        await reconcileVoiceCache();
        await drainPendingFinalizations();

        if (buffered_events.length === 0) break;
    }    

    console.log(
        consoleColor(
            `Restored ${JikanTempTime.getAllSessions().length} active VC sessions`,
            'green'
        )
    );
};

/**
 * Checkpoint all currently tracked sessions
 */
module.exports.checkpointAllSessions = () => {
    const now = Date.now();
    let saved_count = 0;

    for (const { guild_id, session } of JikanTempTime.getAllSessions()) {
        try {
            if (checkpointSession(guild_id, session, now)) {
                saved_count++;
            }
        } catch (error) {
            console.error(
                `Failed to checkpoint ${session.session_id}:`,
                error
            );
        }
    }

    return saved_count;
};

module.exports.drainPendingFinalizations = drainPendingFinalizations;