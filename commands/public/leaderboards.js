const { code_block, ms_convert, getLocaleTranslation, localizationTemplate, chunk, joinNewLine } = require('#jikan/utils.js');
const JikanTempTime = require('#jikan/jikan_temptime.js');
const JikanMySQLDatabase = require('#jikan/jikan_mysql_manager.js');
const JikanCache = require('#jikan/jikan_cache.js');
const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { Pagination } = require('pagination.djs');
const path = require('path');

function formatLeaderboardRow(user, ranking, selected_scope, selected_value, locale) {
    const display_time = (selected_scope === "realtime" && user.vc_time !== 0) ? ms_convert(Date.now() - user.vc_time, locale) : ms_convert(user.vc_time, locale);
    const display_name = user.is_hidden ? getLocaleTranslation(locale, 'common.hidden_user') : user.user_name;
    const display_id = selected_value === "user_id" && !user.is_hidden ? `[${user.user_id}]` : '';

    return `${ranking}. ${display_name}${display_id} - ${display_time}`;
}

function getMyRankingString(lb_map, interaction, selected_scope, selected_value, my_rank = null) {
    const mydata = lb_map.get(interaction.user.id);

    if (!mydata) {
        if (my_rank) {
            const mytime = ms_convert(my_rank.vc_time, interaction.jikan_server_locale);
            const display_name = my_rank.is_hidden ? getLocaleTranslation(interaction.jikan_server_locale, 'common.hidden_user') : (my_rank.user_name ?? interaction.user.username);
            const display_id = selected_value === "user_id" && !my_rank.is_hidden ? ` [${my_rank.user_id}]` : '';

            return `${my_rank.rank_pos}. ${display_name}${display_id} - ${mytime}`;
        }
        return getLocaleTranslation(interaction.jikan_server_locale, 'commands.public.leaderboards.myrank_not_found');
    }

    const { rank, data } = mydata;

    const mytime = (selected_scope === "realtime" && data.vc_time !== 0) ? ms_convert(Date.now() - data.vc_time, interaction.jikan_server_locale) : ms_convert(data.vc_time, interaction.jikan_server_locale);
    const display_name = data.is_hidden ? getLocaleTranslation(interaction.jikan_server_locale, 'common.hidden_user') : interaction.user.username;
    const display_id = selected_value === "user_id" && !data.is_hidden ? ` [${data.user_id}]` : '';

    return `${rank}. ${display_name}${display_id} - ${mytime}`;
}

module.exports = {
    category: "leaderboards",
    data: new SlashCommandBuilder()
    .setName(path.basename(__filename).split('.')[0])
    .setDescription('VC time Leaderboards')
    .addStringOption(option => 
        option
        .setName('scope')
        .setDescription('Leaderboard to show')
        .setDescriptionLocalizations(localizationTemplate('commands.public.leaderboards.options.scope.description'))
        .addChoices(
            { 
                name: getLocaleTranslation('en-US', 'common.local'),
                name_localizations: localizationTemplate('common.local'),
                value: 'local' 
            },
            {
                name: getLocaleTranslation('en-US', 'common.global'),
                name_localizations: localizationTemplate('common.global'),
                value: 'global' 
            },
            { 
                name: getLocaleTranslation('en-US', 'common.realtime'),
                name_localizations: localizationTemplate('common.realtime'),
                value: 'realtime' 
            }
        )
        .setRequired(true)
    )
    .addStringOption(option => 
        option
        .setName('value')
        .setDescription('Which value')
        .setDescriptionLocalizations(localizationTemplate('commands.public.leaderboards.options.value.description'))
        .addChoices(
            { 
                name: getLocaleTranslation('en-US', 'common.vc_time'),
                name_localizations: localizationTemplate('common.vc_time'),
                value: 'vc_time' 
            },
            { 
                name: getLocaleTranslation('en-US', 'common.user_id'), 
                name_localizations: localizationTemplate('common.user_id'),
                value: 'user_id' 
            },
            { 
                name: getLocaleTranslation('en-US', 'common.user_name'), 
                name_localizations: localizationTemplate('common.user_name'),
                value: 'user_name' 
            }
        )
    )
    .addStringOption(option => 
        option
        .setName('order')
        .setDescription('Ascending or Descending')
        .setDescriptionLocalizations(localizationTemplate('commands.public.leaderboards.options.order.description'))
        .addChoices(
            { 
                name: getLocaleTranslation('en-US', 'common.desc'),
                name_localizations: localizationTemplate('common.desc'),
                value: 'desc' 
            },
            { 
                name: getLocaleTranslation('en-US', 'common.asc'),
                name_localizations: localizationTemplate('common.asc'),
                value: 'asc' 
            }
        )
    )
    .setContexts(InteractionContextType.Guild),
    async run(client, interaction) {
        const selected_scope = interaction.options.getString('scope') || 'global';
        const selected_value = interaction.options.getString('value') || 'vc_time';
        const selected_order = interaction.options.getString('order') || 'desc';

        const guild = interaction.guild;
        const server_lb_name = JikanCache.getServerLBNameCache(interaction.guildId);
        const time_took = Date.now();
        
        let lb;
        let my_rank = null;

        await interaction.deferReply();

        if (selected_scope !== "realtime") {
            const result = await JikanMySQLDatabase.getLeaderboardFrom({
                type: selected_scope,
                guild_id: guild.id,
                value: selected_value,
                order: selected_order,
                user_id: interaction.user.id
            });

            lb = result.rows;
            my_rank = result.my_rank;
        } else {
            lb = JikanTempTime.getSortedUsers(guild.id, {
                value: selected_value,
                order: selected_order
            });
        }

        const hidden_users = await JikanMySQLDatabase.getHiddenUsers(
            lb.map(user => user.user_id)
        );

        lb = lb.map(user => ({
            ...user,
            is_hidden: hidden_users.has(user.user_id)
        }));

        //lb = lb.slice(0, 1)

        // build embed
        // the structure of lb are as follows:
        //
        // [
        //      {user_id: 'id', user_name: 'name', vc_time: time}, ...
        // ]

        

        let leaderboard_contents = [];
        let ranking = 0;
        let embed;
        
        const lb_map = new Map();

        const pagination = new Pagination(interaction, {
            firstEmoji: "⏮️",
            prevEmoji: "◀️",
            nextEmoji: "▶️",
            lastEmoji: "⏭️",
            buttonStyle: "Secondary",
            idle: 60000,
            limit: 1
        })

        if (lb && lb.length > 0) {
            // when lb has at least 1 person
            for (const user of lb) {
                ranking++;

                lb_map.set(user.user_id, { rank: ranking, data: user });

                leaderboard_contents.push(
                    formatLeaderboardRow(user, ranking, selected_scope, selected_value, interaction.jikan_server_locale)
                );
            }
        } else {
            leaderboard_contents = joinNewLine(
                `:warning: ${getLocaleTranslation(interaction.jikan_server_locale, 'commands.public.leaderboards.embeds.no_users', getLocaleTranslation(interaction.jikan_server_locale, `leaderboard_titles.${selected_scope}`))} :warning:\n`,
                getLocaleTranslation(interaction.jikan_server_locale, 'commands.public.leaderboards.embeds.no_users_reason') + "\n",
                getLocaleTranslation(interaction.jikan_server_locale, 'commands.public.leaderboards.embeds.no_users_reason_extra'),
                `-# ${getLocaleTranslation(interaction.jikan_server_locale, 'commands.public.leaderboards.embeds.no_users_reason_note')}\n`,
                getLocaleTranslation(interaction.jikan_server_locale, 'commands.public.leaderboards.embeds.sort_footer',
                getLocaleTranslation(interaction.jikan_server_locale, `common.${selected_value}`),
                getLocaleTranslation(interaction.jikan_server_locale, `common.${selected_order}`))
            );
        }

        const myrank_value = getMyRankingString(lb_map, interaction, selected_scope, selected_value, my_rank);

        let lb_entry_chunk;
        if (typeof leaderboard_contents != 'string') {
            const chunked = chunk(leaderboard_contents, 20).map(c => code_block(c.join("\n")) + `\n### ${getLocaleTranslation(interaction.jikan_server_locale, 'commands.public.leaderboards.embeds.your_rank')}:\n${code_block(myrank_value)}`);
            lb_entry_chunk = selected_scope == "global" ? chunked.slice(0, 20) : chunked;
        } else {
            lb_entry_chunk = [leaderboard_contents];
        }
        
        /*
        global lb is limited to 400 users whereas local/realtime isnt

        leaderboard_contents [
            "1. fe4528 - 10s",
            "2. namehere - timehere"
        ]
        */

        /*
        user [
            { user data },
            { user data 2},
            ...
        ]
        */
       let embed_title;

       if (selected_scope == 'global') {
            embed_title = getLocaleTranslation(interaction.jikan_server_locale, 'leaderboard_titles.global');
       } else if (selected_scope == 'local') {
            embed_title = `${getLocaleTranslation(interaction.jikan_server_locale, 'leaderboard_titles.local', server_lb_name ? server_lb_name : interaction.guild.name)}`;
       } else {
            embed_title = `${getLocaleTranslation(interaction.jikan_server_locale, 'leaderboard_titles.realtime', server_lb_name ? server_lb_name : interaction.guild.name)}`;
       }

        pagination
            .setTitle(embed_title)
            .setDescriptions(lb_entry_chunk)
            .setColor('#ffffff')
            .setFooter({ text: `{pageNumber}/{totalPages} | ${Date.now() - time_took}ms ${getLocaleTranslation(interaction.jikan_server_locale, 'commands.public.leaderboards.footer_user_count', lb ? lb.length : 0)} | ${
                getLocaleTranslation(interaction.jikan_server_locale, 'commands.public.leaderboards.embeds.sort_footer',
                getLocaleTranslation(interaction.jikan_server_locale, `common.${selected_value}`),
                getLocaleTranslation(interaction.jikan_server_locale, `common.${selected_order}`))
            }`});

        pagination.render();
    }
}