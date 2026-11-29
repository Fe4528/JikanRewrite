const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { ms_convert } = require('#jikan/utils.js');
const JikanTempTime = require('#jikan/jikan_temptime.js');
const path = require('path');

const GUILDS_PER_PAGE = 23;
const SESSIONS_PER_PAGE = 10;

function getSessionDuration(session, now) {
    const elapsed_ms = session.elapsed_ms ?? 0;

    const current_segment = session.startup_unconfirmed
        ? 0
        : Math.max(0, now - session.vc_time);

    return elapsed_ms + current_segment;
}

function getGuildSessions(client) {
    const grouped = new Map();

    for (const { guild_id, session } of JikanTempTime.getAllSessions()) {
        if (!grouped.has(guild_id)) {
            const guild = client.guilds.cache.get(guild_id);

            grouped.set(guild_id, {
                id: guild_id,
                name: guild?.name ?? 'Unknown Guild',
                sessions: []
            });
        }

        grouped.get(guild_id).sessions.push(session);
    }

    return [...grouped.values()].sort((a, b) =>
        a.name.localeCompare(b.name)
    );
}

function buildComponents(guilds, selected_guild, guild_page, session_page, session_pages) {
    const guild_pages = Math.ceil(guilds.length / GUILDS_PER_PAGE);
    const current_guild_page = guilds.length > 25
        ? guild_page
        : 0;

    const start = current_guild_page * GUILDS_PER_PAGE;
    const visible_guilds = guilds.length > 25
        ? guilds.slice(start, start + GUILDS_PER_PAGE)
        : guilds;

    const options = [];

    if (guilds.length > 25 && current_guild_page > 0) {
        options.push({
            label: '← Previous server page',
            value: '__previous_guild_page'
        });
    }

    for (const guild of visible_guilds) {
        options.push({
            label: guild.name.slice(0, 100),
            description: `${guild.sessions.length} active session(s)`,
            value: guild.id,
            default: guild.id === selected_guild.id
        });
    }

    if (guilds.length > 25 && current_guild_page < guild_pages - 1) {
        options.push({
            label: 'Next server page →',
            value: '__next_guild_page'
        });
    }

    const guild_menu = new StringSelectMenuBuilder()
        .setCustomId('temptime_guild')
        .setPlaceholder(`Viewing: ${selected_guild.name}`)
        .addOptions(options);

    const guild_row = new ActionRowBuilder()
        .addComponents(guild_menu);

    const navigation_row = new ActionRowBuilder()
        .addComponents(
            new ButtonBuilder()
                .setCustomId('temptime_previous')
                .setLabel('Previous')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(session_page <= 0),

            new ButtonBuilder()
                .setCustomId('temptime_refresh')
                .setLabel('Refresh')
                .setStyle(ButtonStyle.Primary),

            new ButtonBuilder()
                .setCustomId('temptime_next')
                .setLabel('Next')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(session_page >= session_pages - 1)
        );

    return [guild_row, navigation_row];
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName(path.basename(__filename).split('.')[0])
        .setDescription('Browse active JikanTempTime sessions'),

    //#region run
    async run(client, interaction) {
        let guild_page = 0;
        let session_page = 0;
        let selected_guild_id = null;

        function render() {
            const guilds = getGuildSessions(client);

            if (!guilds.length) {
                return {
                    embeds: [
                        new EmbedBuilder()
                            .setTitle('JikanTempTime Sessions')
                            .setDescription('No active sessions found.')
                    ],
                    components: []
                };
            }

            let selected_guild = guilds.find(
                guild => guild.id === selected_guild_id
            );

            if (!selected_guild) {
                selected_guild = guilds[0];
                selected_guild_id = selected_guild.id;
                session_page = 0;
            }

            const now = Date.now();

            const sessions = [...selected_guild.sessions].sort((a, b) =>
                getSessionDuration(b, now) - getSessionDuration(a, now)
            );

            const session_pages = Math.max(
                1,
                Math.ceil(sessions.length / SESSIONS_PER_PAGE)
            );

            session_page = Math.min(session_page, session_pages - 1);

            const visible_sessions = sessions.slice(
                session_page * SESSIONS_PER_PAGE,
                (session_page + 1) * SESSIONS_PER_PAGE
            );

            const embed = new EmbedBuilder()
                .setColor(0x5865F2)
                .setTitle(`Active Sessions — ${selected_guild.name}`)
                .setDescription(
                    `Guild ID: \`${selected_guild.id}\`\n` +
                    `Active sessions: **${sessions.length}**`
                );

            for (const session of visible_sessions) {
                const duration = getSessionDuration(session, now);

                const channel = client.guilds.cache
                    .get(selected_guild.id)
                    ?.channels.cache.get(session.channel_id);

                const status = session.startup_unconfirmed ? 'Startup unconfirmed' : 'Tracking';

                embed.addFields({
                    name: `${session.user_name} (${session.user_id})`,
                    value: [
                        `Channel: ${channel ? `#${channel.name}` : session.channel_id ?? 'Unknown'}`,
                        `Duration: **${ms_convert(duration)}**`,
                        `Status: \`${status}\``,
                        `Session ID: \`${session.session_id ?? 'Missing'}\``
                    ].join('\n'),
                    inline: false
                });
            }

            if (!sessions.length) {
                embed.setDescription(`Guild ID: \`${selected_guild.id}\`\nNo active sessions.`);
            }

            embed.setFooter({
                text: `Session page ${session_page + 1}/${session_pages} • ${guilds.length} guild(s) with active sessions`
            });

            return {
                embeds: [embed],
                components: buildComponents(
                    guilds,
                    selected_guild,
                    guild_page,
                    session_page,
                    session_pages
                )
            };
        }

        const initial_guilds = getGuildSessions(client);

        if (!initial_guilds.length) {
            return interaction.reply({
                content: 'No active sessions found in JikanTempTime.',
                flags: MessageFlags.Ephemeral
            });
        }

        selected_guild_id = initial_guilds[0].id;

        await interaction.reply({
            ...render(),
            flags: MessageFlags.Ephemeral
        });

        const message = await interaction.fetchReply();

        const collector = message.createMessageComponentCollector({
            filter: i => i.user.id === interaction.user.id,
            time: 5 * 60_000
        });

        collector.on('collect', async i => {
            try {
                if (i.isStringSelectMenu()) {
                    const value = i.values[0];

                    if (value === '__previous_guild_page') {
                        guild_page--;
                    }
                    else if (value === '__next_guild_page') {
                        guild_page++;
                    }
                    else {
                        selected_guild_id = value;
                        session_page = 0;
                    }

                    if (
                        value === '__previous_guild_page' ||
                        value === '__next_guild_page'
                    ) {
                        const guilds = getGuildSessions(client);

                        selected_guild_id = guilds[guild_page * GUILDS_PER_PAGE]?.id ?? null;
                        session_page = 0;
                    }
                }
                else if (i.isButton()) {
                    if (i.customId === 'temptime_previous') {
                        session_page--;
                    }
                    else if (i.customId === 'temptime_next') {
                        session_page++;
                    }
                    else if (i.customId === 'temptime_refresh') {
                        session_page = 0;
                    }
                }

                await i.update(render());

            } catch (error) {
                console.error('TempTime menu error:', error);

                if (!i.replied && !i.deferred) {
                    await i.reply({
                        content: 'Failed to update the session view.',
                        flags: MessageFlags.Ephemeral
                    }).catch(console.error);
                }
            }
        });

        collector.on('end', () => {
            interaction.editReply({
                components: []
            }).catch(() => {});
        });
    }
    //#endregion
};