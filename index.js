const { loadEnvFile } = require('node:process');
loadEnvFile('.env');

//#region CLI stuff
const NOVC = process.argv.includes("--novc") || process.argv.includes("-nv");
const DEV = process.argv.includes("--dev") || process.argv.includes("-d");
const NOINTERACTION = process.argv.includes("--noint") || process.argv.includes("-ni");

if (process.argv.length > 0) {
    if (process.argv.includes("--help") || process.argv.includes("-h")) {
        console.log(
            `Arguments:
            --novc\t-nv\t\tdisable vc state listening
            --dev\t-d\t\tonly update the dev commands
            --noint\t-ni\t\tignores all interactionCreate events
            `
        )
        return 0
    }

    console.log(
        `Valid options detect:
        NOVC:\t\t${NOVC}
        DEV:\t\t${DEV}
        NOINTERACTION:\t${NOINTERACTION}
        `
    );
    //console.log(`Detected argument(s): ${process.argv.splice(2).join(" | ")}`)
}
//#endregion

const { REST, Routes, Client, MessageFlags, ActivityType, EmbedBuilder, Colors } = require('discord.js');
const rest = new REST({version: '10'}).setToken(process.env.BOT_TOKEN);

const JikanMySQLDatabase = require('#jikan/jikan_mysql_manager.js');
const JikanTempTime = require('#jikan/jikan_temptime.js');
const JikanCache = require('#jikan/jikan_cache.js');
const JikanWebhook = require('#jikan/jikan_webhook.js');

const { JikanDBError, consoleColor, getLocaleTranslation, code_block } = require('#jikan/utils.js')
const voice_update_module = require('#jikan_events/voice_update.js');
const refresh_modules = require('#refresh_modules');

const path = require('path');
const fs = require('fs')

const commands_map = new Map();
const buttons_map = new Map();
const modals_map = new Map();
const dev_commands_map = new Map();

const commands_array = [];
const dev_commands_array = [];
// these arrays are for updating the slash command
// that happens in clientReady event of client

const command_files = fs.readdirSync('./commands/public/').filter(file => file.endsWith('.js'));
const dev_command_files = fs.readdirSync('./commands/dev/').filter(file => file.endsWith('.js'));
const button_files = fs.readdirSync('./events/buttons/').filter(file => file.endsWith('.js'));
const modal_files = fs.readdirSync('./events/modals/').filter(file => file.endsWith('.js'));

for (let file of dev_command_files) {
    const command = require(`./commands/dev/${file}`);
    if (command.data) {
        dev_commands_map.set(command.data.name, path.resolve(__dirname, 'commands', 'dev', file));
        dev_commands_array.push(command.data.toJSON());
    }
}

for (let file of command_files) {
    const command = require(`./commands/public/${file}`);
    if (command.data) {
        commands_map.set(command.data.name, path.resolve(__dirname, 'commands', 'public', file));
        commands_array.push(command.data.toJSON())
    }
}

for (let file of button_files) {
    const button = require(`./events/buttons/${file}`);
    if (button.custom_id) {
        buttons_map.set(button.custom_id, path.resolve(__dirname, 'events', 'buttons', file));
    }
}

for (let file of modal_files) {
    const modal = require(`./events/modals/${file}`);
    if (modal.custom_id) {
        modals_map.set(modal.custom_id, path.resolve(__dirname, 'events', 'modals', file));
    }
}

const client = new Client({
    intents: ['Guilds', "GuildVoiceStates"],
    presence: {
        activities: [{
            name: "NEW UPDATE | /about",
            type: ActivityType.Watching,
        }]
    }
});

const loading = new Map();
let voice_tracking_ready = NOVC;
let voice_recovery_running = false;

const startup_voice_events = [];

let checkpoint_timer = null;
let pending_retry_timer = null;

//#region ensure_guild_cached
async function ensure_guild_cached(guild_id) {
    if (JikanCache.hasGuild(guild_id)) return true;

    let pending = loading.get(guild_id);

    if (!pending) {
        pending = (async () => {
            let row = await JikanMySQLDatabase.getGuildSettings(guild_id);

            if (!row) {
                await JikanMySQLDatabase.createServerData(guild_id);
                row = {};
            }

            //console.log(row)

            JikanCache.setGuildSettings(guild_id, {
                locale: row.server_locale || 'en-US',
                lb_name: row.leaderboard_name ?? null,
                log_channel: row.log_channel ?? null,
                ignored_role: row.ignored_role ?? null,
                webhook_url: row.webhook_url ?? null
            });
        })().finally(() => loading.delete(guild_id));

        loading.set(guild_id, pending);
    }

    try {
        await pending;
        return true;
    } catch (e) {
        console.log('settings lookup failed:', e.stack ?? e);
        return false;
    }
}
//#endregion

//#region initializeVoiceTracking
async function initializeVoiceTracking() {
    if (voice_tracking_ready || voice_recovery_running) return;

    voice_recovery_running = true;

    try {
        await voice_update_module.restoreSessions(client, startup_voice_events, ensure_guild_cached);

        voice_tracking_ready = true;

        console.log(consoleColor('Voice tracking is ready.', 'green'));

        checkpoint_timer = setInterval(() => { 
            voice_update_module.checkpointAllSessions()
            console.log(consoleColor("Checkpoint has been created for active_sessions (JikanSQLiteDatabase)"));
        }, 60_000);

        pending_retry_timer = setInterval(() => { 
            voice_update_module.drainPendingFinalizations();
            console.log(consoleColor("Emptied pending queue for active_sessions (JikanSQLiteDatabase)"));
        }, 30_000);

        checkpoint_timer.unref();
        pending_retry_timer.unref();

    } catch (error) {
        console.error('Voice tracking recovery failed:', error);
    } finally {
        voice_recovery_running = false;
    }
}
//#endregion

//#region interactionCreate
client.on('interactionCreate', async interaction => {
    if (NOINTERACTION) return;

    const is_dev = dev_commands_map.has(interaction.commandName);

    if (JikanCache.isBanIDExist(interaction.user.id) || JikanCache.isBanIDExist(interaction.guildId)) {
        await interaction.reply(getLocaleTranslation(interaction.locale, 'system.banned_message'));
        return;
    }

    if (interaction.guildId) await ensure_guild_cached(interaction.guildId);

    const locale = JikanCache.getServerLangCache(interaction.guildId) ?? 'en-US';
    interaction.jikan_server_locale = locale;

    if (interaction.isChatInputCommand()) {
        let command;

        if (is_dev) {
            if (interaction.user.id !== process.env.OWNER_ID) {
                return interaction.reply("not developer (from index.js)");
            }
            command = require.cache[dev_commands_map.get(interaction.commandName)];
        } else {
            command = require.cache[commands_map.get(interaction.commandName)];
        }

        try {
            const command_permissions = command.exports?.permissions;

            if (command_permissions && !interaction.memberPermissions.has(command_permissions)) {
                interaction.reply(getLocaleTranslation(locale, 'system.no_permissions'));

                return;
            }

            await command.exports.run(client, interaction);
            await JikanWebhook.sendDevLog({
                embeds: [
                    new EmbedBuilder()
                    .setColor(Colors.Green)
                    .setDescription(`Used command: \`/${interaction.commandName}\` @ ${interaction.guildId}`)
                ]
            })
        } catch (e) {
            if (!interaction.replied && !interaction.deferred) {
                interaction.reply({
                    content: `${getLocaleTranslation(locale, 'system.command_error')}\n${code_block(e.message)}`,
                    flags: [MessageFlags.Ephemeral]
                });
            } else {
                console.log(e.message);
            }
        }
    }

    if (interaction.isButton()) {
        try {
            if (!interaction.customId.startsWith('JIKAN_BTN_')) return;
            // for stop clashing with pagination.djs buttons
            // and other buttons in a collector

            const button = require.cache[buttons_map.get(interaction.customId)];
            

            if (!button) {
                interaction.reply({
                    content: `${getLocaleTranslation(locale, 'system.button_not_implemented')} :rage::rage::rage:`,
                    flags: [MessageFlags.Ephemeral]
                });

                return;
            }
            
            const button_permissions = button.exports?.permissions;

            if (button_permissions && !interaction.memberPermissions.has(button_permissions)) {
                interaction.reply(getLocaleTranslation(locale, 'system.no_permissions'));

                return;
            }

            await button.exports.run(client, interaction);
            await JikanWebhook.sendDevLog({
                embeds: [
                    new EmbedBuilder()
                    .setColor(Colors.Green)
                    .setDescription(`Used button: \`${interaction.customId}\` @ ${interaction.guildId}`)
                ]
            })
        } catch (e) {
            if (!interaction.replied && !interaction.deferred) {
                interaction.reply({
                    content: `${getLocaleTranslation(locale, 'system.command_error')}\n${code_block(e.message)}`,
                    flags: [MessageFlags.Ephemeral]
                });
            } else {
                console.log(e.message);
            }
        }
    }

    if (interaction.isModalSubmit()) {
        try {
            const modal = require.cache[modals_map.get(interaction.customId)];
            
            if (!modal) {
                interaction.reply({
                    content: `${getLocaleTranslation(locale, 'system.button_not_implemented')} :rage::rage::rage:`,
                    flags: [MessageFlags.Ephemeral]
                });

                return;
            }
            
            const modal_permissions = modal.exports?.permissions;

            if (modal_permissions && !interaction.memberPermissions.has(modal_permissions)) {
                interaction.reply(getLocaleTranslation(locale, 'system.no_permissions'));

                return;
            }

            await modal.exports.run(client, interaction);
            await JikanWebhook.sendDevLog({
                embeds: [
                    new EmbedBuilder()
                    .setColor(Colors.Green)
                    .setDescription(`Used modal: \`${interaction.customId}\` @ ${interaction.guildId}`)
                ]
            })
        } catch(e) {
            if (!interaction.replied && !interaction.deferred) {
                interaction.reply({
                    content: `${getLocaleTranslation(locale, 'system.command_error')}\n${code_block(e.message)}`,
                    flags: [MessageFlags.Ephemeral]
                });
            } else {
                console.log(e.message);
            }
        }
    }
})
//#endregion

//#region random shit
// client.on('clientReady', async ls => {
//     try {
//         if (DEV) {
//             await rest.put(Routes.applicationGuildCommands(client.user.id, process.env.DEV_GUILD_ID), { body: dev_commands_array });
//             console.log('Refreshed guild commands')
//         } else {
//             await rest.put(Routes.applicationCommands(client.user.id), { body: commands_array });
//             console.log('Refreshed global')

//             await rest.put(Routes.applicationGuildCommands(client.user.id, process.env.DEV_GUILD_ID), { body: dev_commands_array });
//             console.log('Refreshed guild commands')
//         }
//         const checkpoint_timer = setInterval(() => {
//             voice_update_module.checkpointAllSessions();
//         }, 60_000);
//         checkpoint_timer.unref();
//         console.log("Added checkpoint timer for sqlite session")

//         console.log("Ready to listen to events")
//     } catch(err) {
//         console.log(err)
//     }
// })

// client.on('voiceStateUpdate', async (os, ns) => {
//     if (process.env.NOVC) return;
//     if (!os && !ns) return;
//     if (ns.member.user.bot) return;

//     //if (ns.guild.id != "930768088121626634") return;
//     // uncomment for testing

//     if (
//         JikanCache.isBanIDExist(ns.member.id) || JikanCache.isBanIDExist(ns.guild.id)) {
//         //interaction.reply("ur not allowed boy")
//         return;
//     }

//     if (os.channel !== ns.channel) {
//         await ensure_guild_cached(ns.guild.id);
//         await voice_update_module.changeDetected(os, ns, client)
//     }
// })
//#endregion

//#region clientReady
client.on('clientReady', async ls => {
    const recovery_retry = setInterval(() => {
        if (voice_tracking_ready) {
            clearInterval(recovery_retry);
            return;
        }

        initializeVoiceTracking();
    }, 10_000);

    recovery_retry.unref();

    await initializeVoiceTracking();

    try {
        if (DEV) {
            await rest.put(Routes.applicationGuildCommands(client.user.id, process.env.DEV_GUILD_ID), { body: dev_commands_array });
            console.log('Refreshed guild commands');
        } else {
            await rest.put(Routes.applicationGuildCommands(client.user.id, process.env.DEV_GUILD_ID), { body: dev_commands_array });
            console.log('Refreshed guild commands');

            await rest.put(Routes.applicationCommands(client.user.id), { body: commands_array });
            console.log('Refreshed global commands');
        }

        console.log("Ready to listen to events")
    } catch (err) {
        console.log(err);
    }
});
//#endregion

//#region voiceStateUpdate
client.on('voiceStateUpdate', (os, ns) => {
    if (NOVC) return;

    const guild = ns.guild ?? os.guild;
    const member = ns.member ?? os.member;

    if (!guild || !member || member.user.bot) return;

    if (JikanCache.isBanIDExist(member.id) ||JikanCache.isBanIDExist(guild.id)) {
        return;
    }

    if (os.channel === ns.channel) return;

    const received_at = Date.now();

    if (!voice_tracking_ready) {
        startup_voice_events.push({ os, ns, received_at });
        return;
    }

    (async () => {
        await ensure_guild_cached(guild.id);

        await voice_update_module.changeDetected(os, ns, client, received_at);
    })().catch(console.error);
});
//#endregion

//#region guildCreate
client.on('guildCreate', async guild => {
    await JikanMySQLDatabase.createServerData(guild.id).catch(console.error);
    await JikanWebhook.sendDevLog({
        embeds: [
            new EmbedBuilder()
            .setColor(Colors.Green)
            .setDescription(`Added to server: ${guild.name} | ${guild.id}`)
        ]
    })
});
//#endregion

//#region guildDelete
client.on('guildDelete', async guild => {
    JikanTempTime.removeServer(guild.id);
    JikanCache.removeGuildConfigCache(guild.id);
    await JikanWebhook.sendDevLog({
        embeds: [
            new EmbedBuilder()
            .setColor(Colors.Red)
            .setDescription(`Left server: ${guild.name} | ${guild.id}`)
        ]
    })
});
//#endregion

//#region uncaughtException
process.on('uncaughtException', async (a) => {
    console.log(a);
    await JikanWebhook.sendDevLog({
        embeds: [
            new EmbedBuilder()
            .setColor(Colors.Red)
            .setTitle("Uncaught exception detected")
            .setDescription(a.stack)
        ]
    })
});
//#endregion

//#region IIFE
(async () => {
    try {
        console.log(consoleColor("Trying to connect to MySQL server", "yellow"));
    
        const ms = await JikanMySQLDatabase.ping();
    
        console.log(consoleColor(`Success! Latency is ${ms}ms`, 'green'));
    
        const banlist = await JikanMySQLDatabase.getBanList();
        banlist.forEach(e => JikanCache.addBanID(e.id));

        await JikanMySQLDatabase.initializeSessionReceipts();
    
        await client.login(process.env.BOT_TOKEN)
        console.log("Online");
    } catch (e) {
        console.log(consoleColor(`Startup failed: ${e.code ?? e.message}`, 'red'));
        process.exit(1);
    }
})();
//#endregion