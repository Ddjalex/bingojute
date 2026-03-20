require("dotenv").config();
const { Telegraf } = require("telegraf");

async function main() {
  const token = process.env.BOT_TOKEN;
  if (!token) {
    console.error("BOT_TOKEN is not set. Add it to your .env file.");
    process.exit(1);
  }

  const bot = new Telegraf(token);
  try {
    const me = await bot.telegram.getMe();
    console.log("Bot connected successfully:");
    console.log({
      id: me.id,
      username: me.username,
      name: `${me.first_name || ""} ${me.last_name || ""}`.trim(),
    });
  } catch (err) {
    console.error(
      "Failed to connect with the provided token:",
      err.response?.description || err.message
    );
    process.exit(1);
  }
}

main();
