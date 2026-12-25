const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { getLocaleTranslation, localizationTemplate, joinNewLine } = require('#jikan/utils.js');
const path = require('path');

module.exports = {
    data: new SlashCommandBuilder()
    .setName(path.basename(__filename).split('.')[0])
    .setDescription("Get started with Jikan")
    .setDescriptionLocalizations(localizationTemplate('commands.public.help.description')),
    async run(client, interaction) {
        const locale = interaction.jikan_server_locale;

        const descriptionText = joinNewLine(
            getLocaleTranslation(locale, 'commands.public.help.embed.paragraph1') + "\n",
            getLocaleTranslation(locale, 'commands.public.help.embed.paragraph2', "</stats:1575158910044733552>", "</leaderboards:1131513155814686744>", "</commands:1576681585963704332>") + "\n",
            getLocaleTranslation(locale, 'commands.public.help.embed.paragraph3', "</config:1131513155814686742>") + "\n"
        );

        const embed = new EmbedBuilder()
        .setTitle("Jikan")
        .setDescription(descriptionText)
        .setFooter({
            text: getLocaleTranslation(locale, 'commands.public.help.embed.footer')
        })

        await interaction.reply({
            embeds: [embed],
            flags: [MessageFlags.Ephemeral]
        });
    }
}