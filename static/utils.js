const { WebhookClient, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, channelMention, roleMention } = require("discord.js");
const JikanCache = require("#jikan/jikan_cache.js")
const path = require("path");
const fs = require('fs');
const webhook = new WebhookClient({
    url: process.env.DEVHOOK_URL
})

/**
 * @typedef {import("#translation_key").TranslationKey} TranslationKey
 */

function load_locale(locale) {
    let locale_file;

    locale_file = require.cache[path.resolve('../', 'locales', `${locale}.json`)];

    if (locale_file) {
        return locale_file.exports;
    }

    try {
        // if locale exists
        return require(`../locales/${locale}.json`);
    } catch {
        // fallback to en-US
        return require(`../locales/default.json`);
    }
}

const console_colors = {
  default: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  underscore: '\x1b[4m',
  blink: '\x1b[5m',
  reverse: '\x1b[7m',
  hidden: '\x1b[8m',
  black: '\x1b[30m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
}

const lang_icons = {
    "en-US": ":flag_us:",
    "ja": ":flag_jp:"
}

/**
 * Custom Error class for JikanDB related errors
 */
class JikanDBError extends Error {
    constructor(msg) {
        super(msg);

        this.name = "JikanDBError";
        this.date = new Date();
        this.reason = `${this.name}: ${msg}`;

        if (Error.captureStackTrace) {
            Error.captureStackTrace(this, JikanDBError);
        }
    }
}

/**
 * Exports
 */
module.exports.JikanDBError = JikanDBError;

/**
 * Not yet implemented
 * @param {object} payload 
 */
module.exports.dev_log = (payload) => {
    webhook.send(payload);
}

/**
 * Chunk an array into small sizes as give in the size param
 * @param {Array} array 
 * @param {number} size 
 * @returns {Array} Array with chunked arrays inside
 */
module.exports.chunk = (array, size) => {
    const chunked = [];
    let index = 0;
    
    while (index < array.length) {
        chunked.push(array.slice(index, index + size));
        index += size;
    }
    
    return chunked;
};

/**
 * Format text as code block
 * @param {string} txt String to format
 */
module.exports.code_block = (txt) => {
    return '```\n'+txt+'\n```'
}

/**
 * Convert milliseconds to readable format
 * @param {number} ms Milliseconds
 * @returns 
 */
module.exports.ms_convert = (ms, locale = "en-US") => {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    const years = Math.floor(days / 365);

    const remaining_days = days % 365;
    const remaining_hours = hours % 24;
    const remaining_minutes = minutes % 60;
    
    const remaining_seconds = ((ms % 60000) / 1000).toFixed(3);
    const final_seconds = parseFloat(remaining_seconds); 

    const duration = [];
    if (years > 0) duration.push(`${years}${this.getLocaleTranslation(locale, 'time.year')}`);
    if (remaining_days > 0) duration.push(`${remaining_days}${this.getLocaleTranslation(locale, 'time.day')}`);
    if (remaining_hours > 0) duration.push(`${remaining_hours}${this.getLocaleTranslation(locale, 'time.hour')}`);
    if (remaining_minutes > 0) duration.push(`${remaining_minutes}${this.getLocaleTranslation(locale, 'time.minute')}`);
    
    if (final_seconds > 0 || duration.length === 0) {
        duration.push(`${final_seconds}${this.getLocaleTranslation(locale, 'time.second')}`);
    }

    return duration.join(' ');
}

/**
 * Get the locale translation for a given key.
 * If language is not found, defaults to en-US
 * @param {object} interaction 
 * @param {TranslationKey} key
 * @param {'en-US' | 'ja'} locale
 * @param {...any} vars
 * @returns Translated string for locale
 */
module.exports.getLocaleTranslation = function (locale, key, ...vars) {
    const data = load_locale(locale);

    let text = key.split('.').reduce((acc, k) => acc?.[k], data) ?? "[Reserved String]";

    return text.replace(/\{(\d+)\}/g, (_, index) => {
        return vars[index] ?? `{${index}}`;
    });
};

/**
 * Template for localization
 * @param {TranslationKey} key
 * @returns object
 */
module.exports.localizationTemplate = (key) => ({
    'ja': module.exports.getLocaleTranslation('ja', key)
})

/**
 * Generates an ANSI escape code for the given string
 * @param {string} string String to concatenate
 * @param {string} color color or style of string
 * @returns ANSI escape code with string concatenated
 */
module.exports.consoleColor = (string, color = 'white') => {
    return `${console_colors[color]}${string}${console_colors.default}`;
}

module.exports.buildConfigDashboard = (interaction) => {
    const locale = JikanCache.getServerLangCache(interaction.guildId)

    const embed = new EmbedBuilder()
    .setTitle(this.getLocaleTranslation(locale, 'commands.public.config.embeds.main.title'))
    .setDescription(
        this.joinNewLine(
            this.getLocaleTranslation(locale, 'commands.public.config.embeds.main.description'),
            this.getLocaleTranslation(locale, 'commands.public.config.embeds.main.note')
        )
    )
    .addFields(
        {
            name: this.getLocaleTranslation(locale, 'commands.public.config.embeds.fields.current_language'),
            value: `${lang_icons[locale]} (${this.getLocaleTranslation(locale, 'commands.public.config.embeds.translated_by', this.getLocaleTranslation(locale, 'metadata.translator'))})`
        },
        {
            name: this.getLocaleTranslation(locale, 'commands.public.config.embeds.fields.current_lbname'),
            value: JikanCache.getServerLBNameCache(interaction.guildId) || this.getLocaleTranslation(interaction.jikan_server_locale, 'common.none')
        },
        {
            name: this.getLocaleTranslation(locale, 'commands.public.config.embeds.fields.current_logchannel'),
            value: JikanCache.getServerLogChannelCache(interaction.guildId) ?
            channelMention(JikanCache.getServerLogChannelCache(interaction.guildId)) :
            this.getLocaleTranslation(locale, 'common.none')
        },
        {
            name: this.getLocaleTranslation(locale, 'commands.public.config.embeds.fields.current_ignoredrole'),
            value: JikanCache.getServerIgnoredRoleCache(interaction.guildId) ?
            roleMention(JikanCache.getServerIgnoredRoleCache(interaction.guildId)) : 
            this.getLocaleTranslation(locale, 'common.none')
        }
    )

    const lb_name_config = new ButtonBuilder()
    .setCustomId("JIKAN_BTN_LB_NAME_CONFIG")
    .setStyle(ButtonStyle.Secondary)
    .setLabel(this.getLocaleTranslation(locale, 'buttons.config.JIKAN_BTN_LB_NAME_CONFIG'));

    const log_channel_config = new ButtonBuilder()
    .setCustomId("JIKAN_BTN_LOG_CHANNEL_CONFIG")
    .setStyle(ButtonStyle.Secondary)
    .setLabel(this.getLocaleTranslation(locale, 'buttons.config.JIKAN_BTN_LOG_CHANNEL_CONFIG'));

    const ignored_role_config = new ButtonBuilder()
    .setCustomId('JIKAN_BTN_IGNORED_ROLE_CONFIG')
    .setStyle(ButtonStyle.Secondary)
    .setLabel(this.getLocaleTranslation(locale, 'buttons.config.JIKAN_BTN_IGNORED_ROLE_CONFIG'))

    const botlang_config = new ButtonBuilder()
    .setCustomId("JIKAN_BTN_LOCALE_CONFIG")
    .setStyle(ButtonStyle.Secondary)
    .setLabel(this.getLocaleTranslation(locale, 'buttons.config.JIKAN_BTN_LOCALE_CONFIG'));

    const resetButton = new ButtonBuilder()
    .setCustomId("JIKAN_BTN_RESETCFGVALUES")
    .setStyle(ButtonStyle.Danger)
    .setLabel(this.getLocaleTranslation(locale, 'buttons.config.JIKAN_BTN_RESETCFGVALUES'));
    
    const button_row1 = new ActionRowBuilder().addComponents(botlang_config, lb_name_config, log_channel_config);
    const button_row2 = new ActionRowBuilder().addComponents(ignored_role_config, resetButton);

    return {
        embed: embed,
        row1: button_row1,
        row2: button_row2
    }
}

module.exports.joinNewLine = (...string) => {
    return string.join("\n")
}

module.exports.getGitVersion = () => {
    let gitver;

    if (!JikanCache.getGitVersion()) {
        gitver = fs.readFileSync(path.join(__dirname, '..', '.git', 'refs', 'heads', 'main'), 'utf-8').trim().slice(0, 7);
        console.log(gitver);
        JikanCache.setGitVersion(gitver);
    } else {
        gitver = JikanCache.getGitVersion();
    }
    
    return gitver;
}