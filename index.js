
require("dotenv").config();

const fs = require("fs");
const path = require("path");
const {
  Client,
  GatewayIntentBits,
  ChannelType,
  PermissionsBitField,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder
} = require("discord.js");

// ==========================================
// APEX VALORANT TEAM | COMPLETE DISCORD BOT
// ==========================================

const TOKEN = process.env.BOT_TOKEN;
const GUILD_ID = process.env.GUILD_ID;

if (!TOKEN || !GUILD_ID) {
  console.error("ERROR: Check BOT_TOKEN and GUILD_ID in .env");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers
  ]
});

const PREFIX = "APEX";
// On Railway the data lives on the attached volume, which survives redeploys.
const SEED_FILE = "./apex-data.json";
const DATA_FILE = process.env.RAILWAY_VOLUME_MOUNT_PATH
  ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, "apex-data.json")
  : SEED_FILE;

const COLORS = {
  red: 0xC00000,
  dark: 0x171717,
  green: 0x00C878,
  gold: 0xFFB800,
  gray: 0x888888
};

const STAFF = [
  "👑 OWNER",
  "⚔️ MANAGER",
  "🔱 CAPTAIN",
  "🎯 COACH"
];

const TEAM_ROLES = [
  { name: "👑 OWNER", color: 0xFF0000 },
  { name: "⚔️ MANAGER", color: 0xC00000 },
  { name: "🔱 CAPTAIN", color: 0xFF4500 },
  { name: "🎯 COACH", color: 0xE6B800 },
  { name: "🔥 PLAYER", color: 0xE53935 },
  { name: "🔄 SUBSTITUTE", color: 0x808080 },
  { name: "🧪 TRIAL", color: 0xAAAAAA }
];

const VALORANT_RANKS = [
  { name: "RADIANT", color: 0xFFF2CC },
  { name: "IMMORTAL", color: 0xE53935 },
  { name: "ASCENDANT", color: 0x00AA77 },
  { name: "DIAMOND", color: 0xAA66FF },
  { name: "PLATINUM", color: 0x55CCCC },
  { name: "GOLD", color: 0xFFCC00 },
  { name: "SILVER", color: 0xBBBBBB },
  { name: "BRONZE", color: 0xB87333 },
  { name: "IRON", color: 0x777777 }
];

const MAPS = [
  "HAVEN",
  "BIND",
  "LOTUS",
  "CORRODE",
  "ABYSS",
  "SUNSET"
];

const CHANNELS = {
  welcome: "👋・welcome",
  results: "📊・team-results",
  scrims: "🎯・scrim-planning",
  leaderboard: "🏆・leaderboard"
};

// ==========================================
// DATABASE
// ==========================================

function loadData() {
  // First start on an empty volume: carry over the existing records.
  if (!fs.existsSync(DATA_FILE) && fs.existsSync(SEED_FILE)) {
    fs.copyFileSync(SEED_FILE, DATA_FILE);
  }

  if (!fs.existsSync(DATA_FILE)) {
    saveData({
      players: {},
      matches: [],
      scrims: []
    });
  }

  try {
    const data = JSON.parse(
      fs.readFileSync(DATA_FILE, "utf8")
    );

    data.players ||= {};
    data.matches ||= [];
    data.scrims ||= [];

    return data;
  } catch (error) {
    console.error("Database error:", error);
    throw new Error(
      "Cannot read apex-data.json. Backup and check the file."
    );
  }
}

function saveData(data) {
  const tempFile = DATA_FILE + ".tmp";

  fs.writeFileSync(
    tempFile,
    JSON.stringify(data, null, 2)
  );

  fs.renameSync(tempFile, DATA_FILE);
}

// ==========================================
// EMBED HELPER
// ==========================================

function makeEmbed(title, description, color = COLORS.red) {
  return new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(description)
    .setFooter({
      text: "APEX VALORANT TEAM | ESPORTS"
    })
    .setTimestamp();
}

// ==========================================
// PERMISSIONS
// ==========================================

function isStaff(interaction) {
  return interaction.member.roles.cache.some(role =>
    STAFF.includes(role.name)
  );
}

// ==========================================
// CREATE ROLES
// ==========================================

async function setupRoles(guild) {
  const allRoles = [...TEAM_ROLES, ...VALORANT_RANKS];

  for (const roleData of allRoles) {
    let role = guild.roles.cache.find(
      r => r.name === roleData.name
    );

    if (!role) {
      await guild.roles.create({
        name: roleData.name,
        color: roleData.color,
        reason: "APEX server setup"
      });

      console.log("Created role:", roleData.name);
    }
  }
}

// ==========================================
// CREATE CATEGORY
// ==========================================

async function createCategory(guild, name, isPrivate = false) {
  let category = guild.channels.cache.find(
    c =>
      c.name === name &&
      c.type === ChannelType.GuildCategory
  );

  if (category) return category;

  const permissions = [];

  if (isPrivate) {
    permissions.push({
      id: guild.roles.everyone.id,
      deny: [
        PermissionsBitField.Flags.ViewChannel
      ]
    });

    for (const roleName of TEAM_ROLES.map(r => r.name)) {
      const role = guild.roles.cache.find(
        r => r.name === roleName
      );

      if (role) {
        permissions.push({
          id: role.id,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ReadMessageHistory,
            PermissionsBitField.Flags.Connect,
            PermissionsBitField.Flags.Speak
          ]
        });
      }
    }
  }

  category = await guild.channels.create({
    name,
    type: ChannelType.GuildCategory,
    permissionOverwrites: permissions
  });

  console.log("Created category:", name);
  return category;
}

// ==========================================
// CREATE CHANNEL
// ==========================================

async function createChannel(guild, name, type, parent) {
  const existing = guild.channels.cache.find(
    c =>
      c.name === name &&
      c.parentId === parent.id &&
      c.type === type
  );

  if (existing) return existing;

  const channel = await guild.channels.create({
    name,
    type,
    parent: parent.id
  });

  console.log("Created channel:", name);
  return channel;
}

// ==========================================
// COMPLETE SERVER SETUP
// ==========================================

async function setupServer(guild) {
  console.log("Starting APEX setup...");

  await guild.roles.fetch();
  await guild.channels.fetch();

  await setupRoles(guild);

  // INFORMATION
  const info = await createCategory(
    guild,
    "📌・INFORMATION"
  );

  const infoChannels = [
    "📢・announcements",
    "📜・rules",
    "👋・welcome",
    "📋・team-roster",
    "📅・match-schedule"
  ];

  for (const name of infoChannels) {
    await createChannel(
      guild,
      name,
      ChannelType.GuildText,
      info
    );
  }

  // TEAM HQ
  const team = await createCategory(
    guild,
    "🎮・TEAM-HQ",
    true
  );

  const teamChannels = [
    "💬・team-chat",
    "🎯・scrim-planning",
    "🏆・tournaments",
    "📊・team-results",
    "🎬・clips-and-highlights",
    "🏆・leaderboard"
  ];

  for (const name of teamChannels) {
    await createChannel(
      guild,
      name,
      ChannelType.GuildText,
      team
    );
  }

  // MAPS
  const maps = await createCategory(
    guild,
    "🗺️・MAPS",
    true
  );

  for (const map of MAPS) {
    await createChannel(
      guild,
      `${map.toLowerCase()}-map`,
      ChannelType.GuildText,
      maps
    );
  }

  // VOICE
  const voice = await createCategory(
    guild,
    "🔊・VOICE-CHANNELS",
    true
  );

  const voiceChannels = [
    "🔴・Team Lobby",
    "🎮・Ranked Duo",
    "🎮・Ranked Squad",
    "🎯・Practice Room 1",
    "🎯・Practice Room 2",
    "🏆・Tournament Room",
    "💤・AFK"
  ];

  for (const name of voiceChannels) {
    await createChannel(
      guild,
      name,
      ChannelType.GuildVoice,
      voice
    );
  }

  console.log("APEX server setup completed!");
}

// ==========================================
// SLASH COMMANDS
// ==========================================

const commands = [

  new SlashCommandBuilder()
    .setName("match")
    .setDescription("Register a match result")
    .addStringOption(o =>
      o.setName("opponent")
        .setDescription("Opponent team")
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("map")
        .setDescription("Select map")
        .setRequired(true)
        .addChoices(
          ...MAPS.map(m => ({
            name: m,
            value: m
          }))
        )
    )
    .addIntegerOption(o =>
      o.setName("our_score")
        .setDescription("APEX score")
        .setMinValue(0)
        .setMaxValue(100)
        .setRequired(true)
    )
    .addIntegerOption(o =>
      o.setName("enemy_score")
        .setDescription("Enemy score")
        .setMinValue(0)
        .setMaxValue(100)
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("players")
        .setDescription("Mention participating players")
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("scrim")
    .setDescription("Schedule a scrim")
    .addStringOption(o =>
      o.setName("opponent")
        .setDescription("Opponent team")
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("date")
        .setDescription("Date YYYY-MM-DD")
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("time")
        .setDescription("Time and timezone")
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName("map")
        .setDescription("Select map")
        .setRequired(true)
        .addChoices(
          ...MAPS.map(m => ({
            name: m,
            value: m
          }))
        )
    )
    .addStringOption(o =>
      o.setName("notes")
        .setDescription("Extra notes")
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("stats")
    .setDescription("Show player statistics")
    .addUserOption(o =>
      o.setName("player")
        .setDescription("Select player")
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription("Show top APEX players"),

  new SlashCommandBuilder()
    .setName("scrims")
    .setDescription("Show upcoming scrims"),

  new SlashCommandBuilder()
    .setName("help-apex")
    .setDescription("Show APEX bot commands")

].map(c => c.toJSON());

// ==========================================
// REGISTER COMMANDS
// ==========================================

async function registerCommands(guild) {
  const rest = new REST({ version: "10" })
    .setToken(TOKEN);

  await rest.put(
    Routes.applicationGuildCommands(
      client.user.id,
      guild.id
    ),
    { body: commands }
  );

  console.log("Slash commands registered!");
}

// ==========================================
// WELCOME SYSTEM
// ==========================================

client.on("guildMemberAdd", async member => {
  try {
    const channel = member.guild.channels.cache.find(
      c =>
        c.name === CHANNELS.welcome &&
        c.type === ChannelType.GuildText
    );

    if (!channel) return;

    const embed = new EmbedBuilder()
      .setColor(COLORS.red)
      .setTitle("🔴 WELCOME TO APEX")
      .setDescription(
        `Welcome ${member}!\n\n` +
        "**APEX VALORANT TEAM**\n\n" +
        "Prepare yourself.\n" +
        "Compete. Improve. Dominate.\n\n" +
        "Please read the rules and meet the team."
      )
      .setThumbnail(
        member.user.displayAvatarURL()
      )
      .addFields(
        {
          name: "PLAYER",
          value: member.user.username,
          inline: true
        },
        {
          name: "MEMBER NUMBER",
          value: `${member.guild.memberCount}`,
          inline: true
        }
      )
      .setFooter({
        text: "APEX VALORANT TEAM | EST. 2026"
      })
      .setTimestamp();

    await channel.send({
      content: `Welcome ${member}! 🔥`,
      embeds: [embed]
    });

  } catch (error) {
    console.error("Welcome error:", error);
  }
});

// ==========================================
// COMMAND HANDLER
// ==========================================

client.on("interactionCreate", async interaction => {
  if (!interaction.isChatInputCommand()) return;

  try {
    const command = interaction.commandName;
    const data = loadData();

    // HELP
    if (command === "help-apex") {
      const embed = makeEmbed(
        "🔴 APEX BOT COMMANDS",
        [
          "`/match` - Register match results",
          "`/scrim` - Schedule team training",
          "`/scrims` - View upcoming scrims",
          "`/stats` - Player statistics",
          "`/leaderboard` - Top players",
          "`/help-apex` - Show this help"
        ].join("\n")
      );

      return interaction.reply({
        embeds: [embed],
        ephemeral: true
      });
    }

    // STAFF PROTECTION
    if (
      ["match", "scrim"].includes(command) &&
      !isStaff(interaction)
    ) {
      return interaction.reply({
        content: "⛔ You don't have permission.",
        ephemeral: true
      });
    }

    // ======================================
    // MATCH RESULT
    // ======================================

    if (command === "match") {
      const opponent = interaction.options.getString("opponent");
      const map = interaction.options.getString("map");
      const ourScore = interaction.options.getInteger("our_score");
      const enemyScore = interaction.options.getInteger("enemy_score");

      const playersText =
        interaction.options.getString("players") || "";

      if (ourScore === enemyScore) {
        return interaction.reply({
          content: "Scores cannot be equal.",
          ephemeral: true
        });
      }

      const playerIds = [
        ...new Set(
          [...playersText.matchAll(/<@!?(\d+)>/g)]
            .map(m => m[1])
        )
      ];

      if (playerIds.length === 0) {
        playerIds.push(interaction.user.id);
      }

      const win = ourScore > enemyScore;

      data.matches.push({
        opponent,
        map,
        ourScore,
        enemyScore,
        result: win ? "WIN" : "LOSS",
        players: playerIds,
        date: new Date().toISOString()
      });

      for (const id of playerIds) {
        if (!data.players[id]) {
          data.players[id] = {
            matches: 0,
            wins: 0,
            losses: 0,
            roundsFor: 0,
            roundsAgainst: 0
          };
        }

        const p = data.players[id];

        p.matches++;
        p.wins += win ? 1 : 0;
        p.losses += win ? 0 : 1;
        p.roundsFor += ourScore;
        p.roundsAgainst += enemyScore;
      }

      saveData(data);

      const embed = makeEmbed(
        "🏆 APEX | MATCH RESULT",
        [
          `**Opponent:** ${opponent}`,
          `**Map:** ${map}`,
          `**Score:** ${ourScore} - ${enemyScore}`,
          `**Result:** ${win ? "🏆 VICTORY" : "❌ DEFEAT"}`,
          `**Players:** ${playerIds.map(id => `<@${id}>`).join(", ")}`
        ].join("\n"),
        win ? COLORS.green : COLORS.red
      );

      const channel = interaction.guild.channels.cache.find(
        c => c.name === CHANNELS.results &&
        c.type === ChannelType.GuildText
      );

      if (channel) {
        await channel.send({ embeds: [embed] });
      }

      return interaction.reply({
        content: "🏆 Match result saved successfully!",
        ephemeral: true
      });
    }

    // ======================================
    // SCRIM SCHEDULING
    // ======================================

    if (command === "scrim") {
      const opponent = interaction.options.getString("opponent");
      const date = interaction.options.getString("date");
      const time = interaction.options.getString("time");
      const map = interaction.options.getString("map");

      const notes =
        interaction.options.getString("notes") ||
        "No additional notes";

      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return interaction.reply({
          content: "Use YYYY-MM-DD date format.",
          ephemeral: true
        });
      }

      const parsed = new Date(`${date}T00:00:00Z`);

      if (
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== date ||
        parsed.getTime() < Date.now()
      ) {
        return interaction.reply({
          content: "Please enter a valid future date.",
          ephemeral: true
        });
      }

      data.scrims.push({
        opponent,
        date,
        time,
        map,
        notes,
        createdBy: interaction.user.id
      });

      saveData(data);

      const embed = makeEmbed(
        "🎯 APEX | UPCOMING SCRIM",
        [
          `**Opponent:** ${opponent}`,
          `**Map:** ${map}`,
          `**Date:** ${date}`,
          `**Time:** ${time}`,
          `**Notes:** ${notes}`,
          `**Organized by:** ${interaction.user}`
        ].join("\n")
      );

      const channel = interaction.guild.channels.cache.find(
        c => c.name === CHANNELS.scrims &&
        c.type === ChannelType.GuildText
      );

      if (channel) {
        await channel.send({ embeds: [embed] });
      }

      return interaction.reply({
        content: "🎯 Scrim scheduled successfully!",
        ephemeral: true
      });
    }

    // ======================================
    // UPCOMING SCRIMS
    // ======================================

    if (command === "scrims") {
      const upcoming = data.scrims
        .filter(s =>
          new Date(`${s.date}T23:59:59Z`).getTime() >= Date.now()
        )
        .sort((a, b) =>
          a.date.localeCompare(b.date)
        )
        .slice(0, 10);

      if (!upcoming.length) {
        return interaction.reply({
          content: "No upcoming scrims.",
          ephemeral: true
        });
      }

      const description = upcoming.map((s, i) =>
        `**${i + 1}. ${s.opponent}**\n` +
        `🗺️ ${s.map} | 📅 ${s.date} | ⏰ ${s.time}\n` +
        `📝 ${s.notes}`
      ).join("\n\n");

      return interaction.reply({
        embeds: [
          makeEmbed("🎯 APEX | UPCOMING SCRIMS", description)
        ]
      });
    }

    // ======================================
    // PLAYER STATISTICS
    // ======================================

    if (command === "stats") {
      const user =
        interaction.options.getUser("player") ||
        interaction.user;

      const p = data.players[user.id];

      if (!p || !p.matches) {
        return interaction.reply({
          content: `${user.username} has no registered matches.`,
          ephemeral: true
        });
      }

      const winRate =
        ((p.wins / p.matches) * 100).toFixed(1);

      const difference =
        p.roundsFor - p.roundsAgainst;

      const embed = makeEmbed(
        "📊 APEX | PLAYER STATISTICS",
        `Statistics for **${user.username}**`
      )
        .setThumbnail(user.displayAvatarURL())
        .addFields(
          { name: "Matches", value: `${p.matches}`, inline: true },
          { name: "Wins", value: `${p.wins}`, inline: true },
          { name: "Losses", value: `${p.losses}`, inline: true },
          { name: "Win Rate", value: `${winRate}%`, inline: true },
          { name: "Rounds Won", value: `${p.roundsFor}`, inline: true },
          { name: "Rounds Lost", value: `${p.roundsAgainst}`, inline: true },
          {
            name: "Round Difference",
            value: `${difference >= 0 ? "+" : ""}${difference}`,
            inline: true
          }
        );

      return interaction.reply({
        embeds: [embed]
      });
    }

    // ======================================
    // LEADERBOARD
    // ======================================

    if (command === "leaderboard") {
      const ranking = Object.entries(data.players)
        .filter(([, p]) => p.matches > 0)
        .sort((a, b) =>
          (b[1].wins / b[1].matches) -
          (a[1].wins / a[1].matches)
        )
        .slice(0, 10);

      if (!ranking.length) {
        return interaction.reply({
          content: "No player statistics available yet.",
          ephemeral: true
        });
      }

      const medals = ["🥇", "🥈", "🥉"];

      const lines = await Promise.all(
        ranking.map(async ([id, p], i) => {
          const member = await interaction.guild.members
            .fetch(id)
            .catch(() => null);

          const name = member
            ? member.user.username
            : `Player ${id.slice(-4)}`;

          const rate =
            ((p.wins / p.matches) * 100).toFixed(1);

          return (
            `${medals[i] || `**#${i + 1}**`} **${name}**\n` +
            `Wins: ${p.wins} | Matches: ${p.matches} | Win Rate: ${rate}%`
          );
        })
      );

      return interaction.reply({
        embeds: [
          makeEmbed(
            "🏆 APEX | PLAYER LEADERBOARD",
            lines.join("\n\n"),
            COLORS.gold
          )
        ]
      });
    }

  } catch (error) {
    console.error("Command error:", error);

    const message = {
      content: "Something went wrong. Please try again.",
      ephemeral: true
    };

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(message).catch(() => {});
    } else {
      await interaction.reply(message).catch(() => {});
    }
  }
});

// ==========================================
// BOT START
// ==========================================

client.once("ready", async () => {
  console.log("================================");
  console.log("APEX VALORANT TEAM BOT ONLINE");
  console.log(`Logged in as ${client.user.tag}`);
  console.log("================================");

  try {
    const guild = await client.guilds.fetch(GUILD_ID);

    await guild.channels.fetch();
    await guild.roles.fetch();

    await setupServer(guild);
    await registerCommands(guild);

    console.log("================================");
    console.log("APEX SETUP SUCCESSFUL!");
    console.log("All systems are ready.");
    console.log("================================");

  } catch (error) {
    console.error("APEX SETUP ERROR:", error);
  }
});

client.login(TOKEN);
