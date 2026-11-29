const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, PermissionsBitField, WebhookClient } = require('discord.js');
const { getLocaleTranslation, buildConfigDashboard } = require('#jikan/utils.js');
const JikanMySQLDatabase = require('#jikan/jikan_mysql_manager.js');
const JikanCache = require('#jikan/jikan_cache.js');

module.exports = {
    custom_id: 'JIKAN_BTN_RESETCFGVALUES',
    permissions: [PermissionsBitField.Flags.ManageGuild],
    async run(client, interaction) {
        const guild_id = interaction.guildId;
        const locale = interaction.jikan_server_locale;

        const confirmation_row = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId('resetall_confirm')
                    .setLabel(getLocaleTranslation(locale, 'common.confirm'))
                    .setStyle(ButtonStyle.Danger),

                new ButtonBuilder()
                    .setCustomId('resetall_cancel')
                    .setLabel(getLocaleTranslation(locale, 'common.cancel'))
                    .setStyle(ButtonStyle.Secondary)
            );

        await interaction.update({
            content: getLocaleTranslation(locale, 'commands.public.config.reset.description'),
            embeds: [],
            components: [confirmation_row]
        });

        let confirmation;

        try {
            const message = await interaction.fetchReply();

            confirmation = await message.awaitMessageComponent({
                componentType: ComponentType.Button,
                filter: i =>
                    i.user.id === interaction.user.id &&
                    [
                        'resetall_confirm',
                        'resetall_cancel'
                    ].includes(i.customId),
                time: 30_000
            });
        } catch {
            const dashboard = buildConfigDashboard(interaction);

            return interaction.editReply({
                content: getLocaleTranslation(locale, 'commands.public.config.reset.responses.timeout'),
                embeds: [dashboard.embed],
                components: [dashboard.row1, dashboard.row2]
            });
        }

        // cancle reset
        if (confirmation.customId === 'resetall_cancel') {
            const dashboard = buildConfigDashboard(interaction);

            return confirmation.update({
                content: getLocaleTranslation(locale, 'commands.public.config.reset.responses.cancelled'),
                embeds: [dashboard.embed],
                components: [dashboard.row1, dashboard.row2]
            });
        }

        await confirmation.deferUpdate();

        const old_webhook_url = JikanCache.getServerWebhookURL(guild_id);
        const old_webhook = JikanCache.getServerWebhookObject(guild_id);

        try {
            await JikanMySQLDatabase.setGuildSetting(guild_id, {
                server_locale: 'en-US',
                leaderboard_name: null,
                log_channel: null,
                ignored_role: null,
                webhook_url: null
            });
        } catch (error) {
            console.error('Failed to reset server configuration:', error);

            const dashboard = buildConfigDashboard(interaction);

            return confirmation.editReply({
                content: getLocaleTranslation(locale, 'system.database_error'),
                embeds: [dashboard.embed],
                components: [dashboard.row1, dashboard.row2]
            });
        }

        JikanCache.setGuildSettings(guild_id, {
            locale: 'en-US',
            lb_name: null,
            log_channel: null,
            ignored_role: null,
            webhook_url: null
        });

        let webhook_cleanup_failed = false;

        if (old_webhook_url) {
            try {
                const webhook_client = old_webhook || new WebhookClient({ url: old_webhook_url });
                await webhook_client.delete();
            } catch (error) {
                webhook_cleanup_failed = true;
                console.error('Failed to delete previous Jikan webhook:', error);
            }
        }

        const dashboard = buildConfigDashboard(interaction);

        let response_text = getLocaleTranslation('en-US', 'commands.public.config.reset.responses.success');

        if (webhook_cleanup_failed) {
            response_text += '\n\n' + getLocaleTranslation('en-US', 'commands.public.config.reset.responses.webhook_cleanup_warning');
        }

        await confirmation.editReply({
            content: response_text,
            embeds: [dashboard.embed],
            components: [dashboard.row1, dashboard.row2]
        });
    }
};
