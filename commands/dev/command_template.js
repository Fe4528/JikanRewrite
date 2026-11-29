const { SlashCommandBuilder } = require('discord.js');
const { getLocaleTranslation, localizationTemplate } = require('#jikan/utils.js');
const path = require('path');

module.exports = {
    data: new SlashCommandBuilder()
    .setName(path.basename(__filename).split('.')[0])
    .setDescription("Command description")
    .setDescriptionLocalizations(localizationTemplate('')),
    async run(client, interaction) {
        
    }
}