const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { code_block } = require('#jikan/utils.js');
const telemetry = require('#jikan/telemetry.js');
const path = require('path');

module.exports = {
    data: new SlashCommandBuilder()
    .setName(path.basename(__filename).split('.')[0])
    .setDescription('[DEV] Telemetry for Jikan MySQL Manager'),
    async run(client, interaction) {
        const tele_result = await telemetry.getTelemetryResult();

        interaction.reply({
            content: code_block(tele_result),
            components: [
                new ActionRowBuilder()
                .addComponents(
                    new ButtonBuilder()
                    .setLabel("Refresh")
                    .setCustomId("JIKAN_BTN_TELEMETRY_REFRESH")
                    .setStyle(ButtonStyle.Secondary)
                )
            ]
        });
    }
}