const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { getLocaleTranslation, localizationTemplate } = require('#jikan/utils.js');
const path = require('path');

const commands_dir = path.resolve('./commands/public');
const dev_commands_dir = path.resolve('./commands/dev');

const fs = require('node:fs')

function listCommandsInCategory(obj, category = 'other', locale) {
    const items = category === null
        ? obj
        : obj.filter(m => m.category === category);

    if (items.length > 0)
        return items.map(v => `\`/${v.name}\``).join(" ");

    return getLocaleTranslation(locale, 'common.none');
}

function getCommandInfo(dir) {
    return fs.readdirSync(dir)
        .filter(file => file.endsWith('.js')).map(file => {
            const command = require(path.join(dir, file));

            return {
                name: command.data.name,
                description: command.data.description,
                category: command.category ?? 'other'
            };
        });
}

module.exports = {
    data: new SlashCommandBuilder()
    .setName(path.basename(__filename).split('.')[0])
    .setDescription(getLocaleTranslation('en-US', 'commands.public.commands.description'))
    .setDescriptionLocalizations(localizationTemplate('commands.public.commands.description')),
    async run(client, interaction) {
        const locale = interaction.jikan_server_locale
        const commands = getCommandInfo(commands_dir)
        const embeds = [];

        const embed_public = new EmbedBuilder()
            .setTitle(getLocaleTranslation(locale, 'commands.public.commands.embeds.title'))
            .addFields(
                {
                    name: getLocaleTranslation(locale, 'commands.public.commands.command_sections.general'),
                    value: listCommandsInCategory(commands, "general", locale),
                    inline: true
                },
                {
                    name: getLocaleTranslation(locale, 'commands.public.commands.command_sections.leaderboards'),
                    value: listCommandsInCategory(commands, "leaderboards", locale),
                    inline: true
                },
                {
                    name: getLocaleTranslation(locale, 'commands.public.commands.command_sections.user_settings'),
                    value: listCommandsInCategory(commands, "user_settings", locale),
                    inline: true
                },
                {
                    name: getLocaleTranslation(locale, 'commands.public.commands.command_sections.utility'),
                    value: listCommandsInCategory(commands, "utility", locale),
                    inline: true
                },
                {
                    name: getLocaleTranslation(locale, 'commands.public.commands.command_sections.other'),
                    value: listCommandsInCategory(commands, "other", locale),
                    inline: true
                }
            )

        embeds.push(embed_public)

        if (interaction.guildId === process.env.DEV_GUILD_ID) {
            const dev_commands = getCommandInfo(dev_commands_dir);

            embeds.push(
                new EmbedBuilder()
                .setTitle(getLocaleTranslation(locale, 'commands.public.commands.embeds.title_dev'))
                .addFields(
                    {
                        name: getLocaleTranslation(locale, 'commands.public.commands.command_sections.developer'),
                        value: listCommandsInCategory(dev_commands, null, locale),
                        inline: true
                    },
                )
            )
        }

        await interaction.reply({
            embeds: embeds,
            flags: [MessageFlags.Ephemeral]
        })
    }
}