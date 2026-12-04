const { SlashCommandBuilder, EmbedBuilder, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle, time, TimestampStyles } = require('discord.js');
const { getLocaleTranslation, localizationTemplate, joinNewLine } = require('#jikan/utils.js');
const path = require('path');

module.exports = {
    data: new SlashCommandBuilder()
    .setName(path.basename(__filename).split('.')[0])
    .setDescription(getLocaleTranslation('en-US', 'commands.public.donate.description'))
    .setDescriptionLocalizations(localizationTemplate('commands.public.donate.description')),
    async run(client, interaction) {
        const locale = interaction.jikan_server_locale;

        const embed = new EmbedBuilder()
            .setTitle(getLocaleTranslation(locale, 'commands.public.donate.description'))
            .setDescription(
                joinNewLine(
                    getLocaleTranslation(locale, 'commands.public.donate.embed.paragraph1', time(1688860800, TimestampStyles.RelativeTime)),
                    getLocaleTranslation(locale, 'commands.public.donate.embed.paragraph2'),
                    getLocaleTranslation(locale, 'commands.public.donate.embed.paragraph3'),
                    getLocaleTranslation(locale, 'commands.public.donate.embed.paragraph4')
                )

            )
            .setFooter({
                text: "- @fe4528"
            })

        const buttons = new ActionRowBuilder()
            .addComponents([
                new ButtonBuilder()
                .setStyle(ButtonStyle.Link)
                .setLabel(getLocaleTranslation(locale, 'common.donate'))
                .setURL("https://ko-fi.com/fe4528")
            ])

        interaction.reply({
            embeds: [embed],
            components: [buttons],
            flags: [MessageFlags.Ephemeral]
        })
    }
}