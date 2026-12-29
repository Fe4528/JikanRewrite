const mysql = require("mysql2/promise");
const { JikanDBError, consoleColor, ms_convert } = require('#jikan/utils.js');
const telemetry = require("#jikan/telemetry.js");

const allowed_settings = Object.freeze([
    'server_locale',
    'leaderboard_name',
    'log_channel',
    'ignored_role',
    'webhook_url'
]);

const sort_columns = Object.freeze({
    vc_time: 'vc_time',
    user_id: 'user_id',
    user_name: 'user_name'
});

const sort_orders = Object.freeze({
    asc: 'asc',
    desc: 'desc'
});

class JikanMySQLDatabase {
    static #pool = mysql.createPool({
        host: process.env.MYSQL_ENDPOINT,
        user: process.env.MYSQL_USER,
        password: process.env.MYSQL_PASSWORD,
        database: process.env.MYSQL_DBNAME,
        port: process.env.MYSQL_PORT,
        waitForConnections: true,
        connectionLimit: 4,
        queueLimit: 0
    });

    //#region ping
    static async ping() {
        const start = Date.now();

        await this.#pool.execute('select 1');

        return Date.now() - start;
    }
    //#endregion

    /**
    - Add user in global index (not GlobalLeaderboards)
    - @param {object} params
    - @param {string} params.user_id
    - @param {string} params.user_name
     */
    //#region addUser
    static async addUser(params) {
        try {
             await this.#pool.execute('insert ignore into JikanUser (user_id, user_name, is_hidden) values (?, ?, ?)', [
                params.user_id,
                params.user_name,
                0
            ]);

            telemetry.log("add_user", "_calls");
        } catch (e) {
            telemetry.log("add_user", "_errors");

            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    /**
    - Create data for this guild
    - @param {string} id
     */
    //#region createServerData
    static async createServerData(id) {
        let connection;

        try {
            // server settings and local leaderboard for server
            const query = "insert ignore into JikanGuildSettings (server_id) values (?);";
            // if it works it works i guess

            await this.#pool.query(query, [id])
            

            telemetry.log("create_server_data", "_calls");
            console.log(consoleColor(`Finished initializing server data for ${id}`, "green"));
        } catch (e) {
            telemetry.log("create_server_data", "_errors");

            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    //#region checkIfUserIsHidden
    static async checkIfUserIsHidden(id) {
        try {
            const [rows] = await this.#pool.query(
                `select is_hidden from JikanUser where user_id = ?`,
                [id]
            );

            telemetry.log("check_if_user_is_hidden", "_calls");

            return rows[0]?.is_hidden === 1;

        } catch(e) {
            telemetry.log("check_if_user_is_hidden", "_errors");
            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    //#region finalizeUserSession
    static async finalizeUserSession(params) {
        if (
            !params.user_id ||
            !params.user_name ||
            !params.guild_id ||
            !params.session_id ||
            !Number.isSafeInteger(params.duration_ms) ||
            params.duration_ms <= 0
        ) {
            throw new JikanDBError('Invalid finalizeUserSession parameters');
        }

        const connection = await this.#pool.getConnection();

        try {
            await connection.beginTransaction();
            await connection.execute(`
                insert ignore into JikanSessionReceipts (
                    user_id,
                    server_id,
                    last_session_id
                ) values (?, ?, null)
            `, [
                params.user_id,
                params.guild_id
            ]);

            const [rows] = await connection.execute(`
                select last_session_id
                from JikanSessionReceipts
                where user_id = ? and server_id = ?
                for update
            `, [
                params.user_id,
                params.guild_id
            ]);

            if (!rows.length) {
                throw new Error('Unable to retrieve session receipt');
            }

            const already_processed =
                rows[0].last_session_id === params.session_id;

            if (!already_processed) {
                await connection.execute(`
                    insert into JikanGuildLeaderboard (
                        user_id,
                        user_name,
                        vc_time,
                        server_id
                    ) values (?, ?, ?, ?)
                    on duplicate key update
                        vc_time = vc_time + ?,
                        user_name = ?
                `, [
                    params.user_id,
                    params.user_name,
                    params.duration_ms,
                    params.guild_id,
                    params.duration_ms,
                    params.user_name
                ]);

                await connection.execute(`
                    update JikanSessionReceipts
                    set last_session_id = ?
                    where user_id = ? and server_id = ?
                `, [
                    params.session_id,
                    params.user_id,
                    params.guild_id
                ]);
            }

            await connection.commit();

            telemetry.log('finalize_user_session', '_calls');

            return { already_processed };

        } catch (e) {
            await connection.rollback().catch(() => {});

            telemetry.log('finalize_user_session', '_errors');

            if (e instanceof JikanDBError) throw e;
            throw new JikanDBError(e.message);

        } finally {
            connection.release();
        }
    }
    //#endregion

    /**
    - Get all user time
    - @param {string} user_id - user id
    - @param {string} guild_id - the guild id
     */
    //#region getAllUserTime
    static async getAllUserTime(user_id, guild_id) {
        try {
            const [rows] = await this.#pool.query(
                `select 
                    userdb.user_id,
                    coalesce(userdb.is_hidden, 0) as user_hidden,
                    coalesce(sum(case when lb.server_id = ? then lb.vc_time else 0 end), 0) as local_time,
                    coalesce(sum(lb.vc_time), 0) as global_time
                from JikanUser as userdb
                left join JikanGuildLeaderboard as lb 
                    on userdb.user_id = lb.user_id
                where userdb.user_id = ?
                group by userdb.user_id, userdb.is_hidden;`, [guild_id, user_id]
            );

            telemetry.log("get_all_user_time", "_calls");

            return rows[0];
        } catch (e) {
            telemetry.log("get_all_user_time", "_errors");
            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    /**
- Get banlist
     */
    //#region getBanList
    static async getBanList() {
        try {
            const [rows] = await this.#pool.query(
                `select id from JikanBannedIDs`
            );

            telemetry.log("get_ban_list", "_calls");

            return rows;
        }
        catch (e) {
            telemetry.log("get_ban_list", "_errors");
            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    /**
    - Used for the compare command
    - @param {object} params
    - @param {string} params.server_id Server ID
    - @param {string} params.uid_1 User 1
    - @param {string} params.uid_2 User 2
    - @param {string} scope
     */
    //#region getBothUserTime
    static async getBothUserTime(params, scope) {
    try {
        let query = `
            select
                coalesce(sum(case when user_id = ? then vc_time else 0 end), 0) as user1_time,
                coalesce(sum(case when user_id = ? then vc_time else 0 end), 0) as user2_time
            from JikanGuildLeaderboard
        `;

        const query_params = [params.uid_1, params.uid_2];

        if (scope != "global") {
            query += ` where server_id = ?`;
            query_params.push(params.server_id);
        }
        const [rows] = await this.#pool.query(query, query_params);

        telemetry.log('get_both_user_time', '_calls');
        return rows[0]; 

        } catch(e) {
            telemetry.log('get_both_user_time', '_errors');
            throw e;
        }
    }
    //#endregion

    /**
    - Get IDs of users that are hidden from leaderboard
    - @param {string[]} user_ids - User ID
    - @returns {Set<string>} A set containing hidden user IDs
     */
    //#region getHiddenUsers
    static async getHiddenUsers(user_ids) {
        if (!user_ids.length) return new Set();

        try {
            const [rows] = await this.#pool.query(
                `select user_id from JikanUser
                where user_id in (?) and is_hidden = 1`,
                [user_ids]
            );

            telemetry.log("get_hidden_users", "_calls");

            return new Set(rows.map(row => row.user_id));

        } catch(e) {
            telemetry.log("get_hidden_users", "_errors");
            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    //#region getGuildSettings
    static async getGuildSettings(id) {
        try {
            const [rows] = await this.#pool.query(
                `select server_locale, leaderboard_name, log_channel, ignored_role, webhook_url 
                from JikanGuildSettings where server_id = ?`,
                [id]
            );

            telemetry.log('get_guild_settings', '_calls');

            return rows[0] ?? null;

        } catch(e) {
            telemetry.log('get_guild_settings', '_errors');
            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    /**
    - Get leaderboard
    - 
    - @param {object} obj 
    - @param {string} obj.type Type of scope (global or local)
    - @param {string} obj.guild_id The ID of the server
    - @param {string} obj.value [Sorting] What value to sort
    - @param {string} obj.order [Sorting] Sort list (asc or desc)
     */
    // type, guild_id = null, value = "vc_time", order = "desc"
    //#region getLeaderboardFrom
    static async getLeaderboardFrom(obj) {
        try {
            const user_selected_type = obj.type.toUpperCase();

            if (!Object.hasOwn(sort_columns, obj.value) || !Object.hasOwn(sort_orders, obj.order)) {
                throw new JikanDBError("Invalid leaderboard sorting parameters");
            }

            const col = sort_columns[obj.value];
            const dir = sort_orders[obj.order];

            let rows;
            let my_rank = null;
            let global_order_expr;

            if (obj.value === 'vc_time') global_order_expr = 'sum(lb.vc_time)';
            else if (obj.value === 'user_id') global_order_expr = 'lb.user_id';
            else if (obj.value === 'user_name') global_order_expr = 'max(lb.user_name)';

            if (user_selected_type === "GLOBAL") {
                const [topRows] = await this.#pool.query(
                    `select
                        lb.user_id,
                        max(lb.user_name) as user_name,
                        sum(lb.vc_time) as vc_time,
                        max(u.is_hidden) as is_hidden
                    from JikanGuildLeaderboard lb
                    left join JikanUser u on u.user_id = lb.user_id
                    group by lb.user_id
                    order by ${global_order_expr} ${dir}
                    limit 400`
                );
                rows = topRows;

                // if the requester is outside the top 400
                if (obj.user_id && !rows.some(r => r.user_id === obj.user_id)) {
                    const [rankRows] = await this.#pool.query(
                        `select rank_pos, user_id, user_name, vc_time, is_hidden
                        from (
                            select
                                lb.user_id,
                                max(lb.user_name) as user_name,
                                sum(lb.vc_time) as vc_time,
                                max(u.is_hidden) as is_hidden,
                                row_number() over (order by ${global_order_expr} ${dir}) as rank_pos
                            from JikanGuildLeaderboard lb
                            left join JikanUser u on u.user_id = lb.user_id
                            group by lb.user_id
                        ) ranked
                        where user_id = ?
                        limit 1`,
                        [obj.user_id]
                    );
                    my_rank = rankRows[0] ?? null;
                }
            } else {
                const [localRows] = await this.#pool.query(
                    `select
                        lb.*,
                        u.is_hidden
                    from JikanGuildLeaderboard lb
                    left join JikanUser u on u.user_id = lb.user_id
                    where lb.server_id = ?
                    order by lb.${col} ${dir}`,
                    [obj.guild_id]
                );
                rows = localRows;
            }

            telemetry.log("get_leaderboard_from", "_calls");
            return { rows, my_rank };
        } catch (e) {
            telemetry.log("get_leaderboard_from", "_errors");
            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    /**
    - Get the language set for the server
    - @param {string} id 
     */
    //#region getServerLocale
    static async getServerLocale(id) {
        try {
            const [rows] = await this.#pool.query(
                `select server_locale from JikanGuildSettings where server_id = ?`,
                [id]
            );

            telemetry.log('get_server_lang', '_calls');

            return rows[0]?.server_locale;
        } catch(e) {
            telemetry.log('get_server_lang', '_errors');
            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    //#region initializeSessionReceipts
    static async initializeSessionReceipts() {
        try {
            await this.#pool.execute(`
                create table if not exists JikanSessionReceipts (
                    user_id varchar(30) not null,
                    server_id varchar(30) not null,
                    last_session_id char(36) default null,
                    primary key (user_id, server_id)
                ) engine = InnoDB
            `);

            const [rows] = await this.#pool.execute(`
                select TABLE_NAME, ENGINE
                from information_schema.TABLES
                where TABLE_SCHEMA = database()
                and lower(TABLE_NAME) = lower(?)
            `, ["JikanGuildLeaderboard"]); // windows bullshit (lowercase tables for some reason)

            if (!rows.length ||
                rows[0].ENGINE?.toUpperCase() !== 'INNODB') {
                throw new Error(
                    'JikanGuildLeaderboard must use the InnoDB storage engine.'
                );
            }

        } catch (e) {
            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    /**
    - Sets a single guild configuration setting
    - @param {string} id - Server ID.
    - @param {'server_locale'|'leaderboard_name'|'log_channel'|'ignored_role'|'webhook_url'} setting - Setting to update
    - @param {string|null} value - New value for the setting
     */
    //#region setGuildSetting
    static async setGuildSetting(id, setting, value) {
        const settings = typeof setting === 'string'
            ? { [setting]: value }
            : setting;

        const entries = Object.entries(settings);

        if (!entries.length) return;

        for (const [key] of entries) {
            if (!allowed_settings.includes(key)) {
                throw new JikanDBError(`Invalid guild setting: ${key}`);
            }
        }

        try {
            const columns = entries.map(([key]) => key);
            const values = entries.map(([, value]) => value);

            const placeholders = columns.map(() => '?').join(', ');
            const updates = columns.map(key => `${key} = values(${key})`).join(', ');

            await this.#pool.query(
                `insert into JikanGuildSettings (server_id, ${columns.join(', ')})
                values (?, ${placeholders})
                on duplicate key update ${updates}`,
                [id, ...values]
            );

            telemetry.log('set_guild_setting', '_calls');
        } catch(e) {
            telemetry.log('set_guild_setting', '_errors');
            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    //#region setUserHiddenStatus
    static async setUserHiddenStatus(id, username, is_hidden) {
        try {
            await this.#pool.query(
                `insert into JikanUser (user_id, user_name, is_hidden)
                values (?, ?, ?)
                on duplicate key update
                    user_name = values(user_name),
                    is_hidden = values(is_hidden)`,
                [id, username, is_hidden]
            );

            telemetry.log("set_user_hidden_status", "_calls");

        } catch(e) {
            telemetry.log("set_user_hidden_status", "_errors");
            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    /**
    - Update user VC time
    - @param {object} params
    - @param {string} params.current_time The user's accumulated time
    - @param {string} params.guild_id Guild ID
    - @param {string} params.id User ID
    - @param {string} params.mode Mode of transaction to
    - @param {string} params.user_name User name
    - 
     */
    //#region updateUserTime
    static async updateUserTime(params) {
        try {
            if (
                !params.id ||
                !params.user_name ||
                !params.guild_id ||
                !Number.isSafeInteger(params.current_time) ||
                params.current_time <= 0
            ) {
                throw new JikanDBError("Invalid updateUserTime parameters");
            }

            const query = `
                insert into JikanGuildLeaderboard (user_id, user_name, vc_time, server_id)
                values (?, ?, ?, ?)
                on duplicate key update
                    vc_time = vc_time + ?,
                    user_name = ?
            `;

            await this.#pool.query(query, [
                params.id,
                params.user_name,
                params.current_time,
                params.guild_id,
                params.current_time,
                params.user_name
            ]);

            telemetry.log("update_user_time", "_calls");

        } catch (e) {
            telemetry.log("update_user_time", "_errors");

            if (e instanceof JikanDBError) throw e;
            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    /**
    - Reset a user's accumulated VC time
    - @param {string} user_id
    - @param {'LOCAL'|'GLOBAL'} scope
    - @param {string} guild_id Required for LOCAL scope
    - @returns {number} Number of leaderboard entries deleted
     */
    //#region resetUserTime
    static async resetUserTime(user_id, scope, guild_id = null) {
        try {
            if (!user_id || !['LOCAL', 'GLOBAL'].includes(scope)) {
                throw new JikanDBError("Invalid resetUserTime parameters");
            }

            let query;
            let params;

            if (scope === 'LOCAL') {
                if (!guild_id) {
                    throw new JikanDBError("Guild ID is required for LOCAL reset");
                }

                query = `
                    delete from JikanGuildLeaderboard
                    where user_id = ? and server_id = ?
                `;
                params = [user_id, guild_id];
            } else {
                query = `
                    delete from JikanGuildLeaderboard
                    where user_id = ?
                `;
                params = [user_id];
            }

            const [result] = await this.#pool.execute(query, params);

            telemetry.log("reset_user_time", "_calls");

            return result.affectedRows;
        } catch (e) {
            telemetry.log("reset_user_time", "_errors");

            if (e instanceof JikanDBError) throw e;
            throw new JikanDBError(e.message);
        }
    }
    //#endregion

    /**
    - Check if user exists globally
    - @param {string} user_id
    - @returns {boolean}
     */
    //#region userExists
    static async userExists(user_id) {

        try {
            const [rows] = await this.#pool.query(
                "select 1 from JikanUser where user_id = ? limit 1",
                [user_id]
            );

            telemetry.log("user_exists", "_calls");
            return rows.length > 0;
        }
        catch (e) {
            telemetry.log("user_exists", "_errors");
            throw new JikanDBError(e.message);
        }
    }
    //#endregion
}

module.exports = JikanMySQLDatabase;