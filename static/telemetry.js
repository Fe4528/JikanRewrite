const { ms_convert } = require("#jikan/utils.js");

const helper_methods = /** @type {const} */([
    "add_user",
    "check_if_user_is_hidden",
    "create_server_data",
    'finalize_user_session',
    "get_all_user_time",
    "get_ban_list",
    "get_both_user_time",
    "get_guild_settings",
    "get_hidden_users",
    "get_leaderboard_from",
    "get_leaderboard_scope",
    "get_server_lang",
    "get_user",
    "get_user_time_from",
    "reset_user_time",
    "set_guild_setting",
    "set_user_hidden_status",
    "update_user_time",
    "user_exists",
]);

const types = /** @type {const} */ ([
    "_calls",
    "_errors"
])

class MySQLTelemetry {
    static {
        console.log("Got %s telemetry attributes.", helper_methods.length);

        helper_methods.forEach((e) => {
            this[e + "_calls"] = 0;
            this[e + "_errors"] = 0;
        })
    }

    static #time_started = Date.now();

    /**
     * Count telemetry data
     * @param {typeof helper_methods[number]} prop - log what
     * @param {typeof types[number]} type - type of state to log
     */
    static log(prop, type) {
        if (!prop) throw new Error("prop parameter is needed");
        if (!type) throw new Error("type parameter is needed");

        const key = prop + type;

        if (key in this) {
            //console.log(`Incremented ${key}`);
            this[key] += 1;
        } else {
            throw new Error(`${key} is not a member of MySQLTelemetry`);
        }
    }

    static getTelemetryResult() {
        let result = ""
        
        result += `Uptime: ${ms_convert(Date.now() - this.#time_started)}\n\n\n`;
        result += "=== CALLS (successful runs) ===\n";
        result += helper_methods.map(v => `${this[`${v}_calls`]} ${v}`).join("\n");
        result += "\n\n";
        result += "=== ERRORS ===\n";
        result += helper_methods.map(v => `${this[`${v}_errors`]} ${v}`).join("\n");

        return result;
    }
}

module.exports = MySQLTelemetry;