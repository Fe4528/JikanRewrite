# Jikan
[![made-with-javascript](https://img.shields.io/badge/Made%20in-JavaScript-eadc1a.svg)](https://www.javascript.com)
[![CodeFactor](https://www.codefactor.io/repository/github/fe4528/jikanrewrite/badge/main)](https://www.codefactor.io/repository/github/fe4528/jikanrewrite/overview/main)
[![min-node-version](https://img.shields.io/badge/node%20req.-22.13+-02a262.svg)](https://nodejs.org/)</br>
[![GitHub commits](https://badgen.net/github/commits/Fe4528/JikanRewrite)](https://github.com/Fe4528/JikanRewrite/commit/)
[![GitHub latest commit](https://badgen.net/github/last-commit/Fe4528/JikanRewrite)](https://github.com/Fe4528/JikanRewrite/commit/)
[![GitHub pull-requests](https://img.shields.io/github/issues-pr/Fe4528/JikanRewrite.svg)](https://github.com/Fe4528/JikanRewrite/pull/)

Required Notice: Copyright 2026-present [Fe4528.](https://github.com/Fe4528/JikanRewrite) This software is licensed under PolyForm Noncommercial License 1.0.0. The footer text "PolyForm Noncommercial License 1.0.0" must be retained in all copies or substantial portions of the software.

## Repo Info
This is a complete rewrite of Jikan in discord.js v14 along with new added functionalities.

## Bot Info
Jikan is a Discord bot designed to track the amount of time users spend in voice channels.

Features:
- VC time tracking - Automatically tracks how long users stay connected to voice channels
- Local Leaderboards - View rankings in one server (the server where you use it)
- Global Leaderboards - View all users' accumulated VC time across all servers using JIkan
- Realtime Tracking - View currently active vc sessions and their elapsed time
- User statistics - Check your accumulated local and global time, and even your realtime stats (if you are in a vc)
- User Comparison - Compare your VC time with other members
- Privacy controls - Users can hide their identities from leaderboards.
- Server configuration - Administrators can customize what features Jikan can offer in the server.

## How it works
When you join a channel, Jikan saves the current time where you joined, and when you leave, it calculates your leave time from your join time<br>`(leave time - join time = time spent in VC)`<br>

## Translation contribution
Send a PR with your changes and why it is the suggested translation.

## Support bot development
For non-PH users users: https://ko-fi.com/fe4528<br>
If you live in the Philippines and have GCash, you may contact me on Discord `@fe4528`

## Checking translation keys
Run "localecheck.bat" or simply "localecheck" in terminal if using Windows. Below is an example of what it looks like.
<pre>
E:\Programming\JikanRewrite>node ./locale_check.js
reference is default.json

[ja.json]
missing count: 22
extra:
  - commands.public.about.embed.fields.hardware.cpu_value
  - common.database_error
mismatched:
  none

KEYS THAT NEED ACTION
[ja.json]
  missing     commands.dev.localetest.embed.missing
  missing     commands.public.about.embed.description.looking_for_help_command
  missing     commands.public.about.embed.fields.hardware.cpu_model
  missing     commands.public.about.embed.fields.contribute.title
</pre>

Other operating systems need to use "node ./locale_check.js"
the reference is always default.json (English).

**Action meanings:**

`missing`: keys that are found in reference json but missing in the translation file<br>
`extra`: extra keys that are found in the translation file but not found in the reference json<br>
`mismatched`: dynamic variable(s) in translation file does not match the one in the reference.json

Just a quick note, dynamic variables look like this:<br>
<pre>
"Hello {0}"<br>
"Sorting by {0} from {1}.
</pre>
The 0 and 1s are to be replaced programatically, so:
<pre>
"Hello {0}" where {0} = "World"<br>--> "Hello World"<br>
"Sorting by {0} from {1}." where {0} = "VC time"; {1} = "Local Leaderboards"<br>--> "Sorting by VC time from Local Leaderboards"
</pre>
A mismatched key only counts if the translation file does not have the dynamic variable indication, or does not match the count of dynamic variables. example below:
<pre>
//default.json
content: "Hello {0}"

//ja.json ❌
content: "みなさん、こんにちは" // no dynamic variable
content: "こんにちは{0}と{1}" // extra dynamic variable

//ja.json ✅
content: "こんにちは{0}さん" // has dynamic variable
</pre>


## Self Hosting

If you ever decide to self-host, you'll need the following:

### Requirements
- [Node.js](https://nodejs.org/) v22.13+ or later.
- A MySQL database.
- A Discord application and bot token.
- A server or machine capable of running Node.js.
- Basic knowledge of JavaScript, SQL, and environment variables.

### Setup

1. Clone this repository:
   ```bash
   git clone https://github.com/Fe4528/JikanRewrite.git
   cd JikanRewrite
   ```

2. Install the dependencies:
   ```bash
   npm install
   ```

3. Create a `.env` file in the project root and configure the required environment variables. Refer to the `.env keys` section below.

4. Create a MySQL database and execute the table creation statements at the beginning of `jikan_commands.sql`. DO NOT execute the debug queries below the schema section. They are intended for Windows environments where MySQL table names are typically case-insensitive. Some queries may fail on Linux due to differences in table-name casing.

5. Create a Discord application through the [Discord Developer Portal](https://discord.com/developers/applications), add a bot, and invite it using the `bot` and `applications.commands` OAuth2 scopes.

6. Make sure the bot can access the voice channels you want it to track.

7. Start Jikan:
   ```bash
   node index.js
   ```

### Notes
- Keep your `.env` file private. Never commit your bot token or database credentials.
- The bot requires access to a working MySQL database.
- Grant the bot `Manage Webhooks` in the designated logging channel if you intend to use VC logging.

## .env keys
| Key              | Info                                                         | Example                                               |
|------------------|--------------------------------------------------------------|-------------------------------------------------------|
| `BOT_TOKEN`      | Bot token provided by Discord                                | id.timestamp.crypto_signature |
| `DEV_GUILD_ID`   | ID of the developer server where dev commands will be issued | 976821926678921226                                    |
| `OWNER_ID`       | ID of the owner                                              | 695154895036088384                                    |
| `MYSQL_ENDPOINT` | Your MySQL Server Endpoint                                 | example.mysql.db.io                                   |
| `MYSQL_PORT`     | Your MySQL Server Port                                       | 3307                                                  |
| `MYSQL_USER`     | Your MySQL Server username                            | example_user                                          |
| `MYSQL_PASSWORD` | Your MySQL Server account password                 | password_here                                            |
| `MYSQL_DBNAME`   | Your MySQL Server issued database name                       | MAIN_DATABASE                                         |
| `DEVHOOK_URL`    | URL of the webhook where errors and such will be sent        | https://discord.com/api/webhooks/                     |
