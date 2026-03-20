require("dotenv").config();
const { Telegraf, Markup } = require("telegraf");
const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser");
const axios = require("axios");

// Import routes
const telegramRoutes = require("./routes/telegramRoutes");
const paymentRoutes = require("./routes/paymentRoutes");

// Payment service for handling transactions
const paymentService = require("./services/paymentService");

// Use the provided token or fall back to env variable
const BOT_TOKEN =
  "8096736924:AAGZrv5-GvAXrCiYuZgYNwmZ0vUPE6A02pQ" || process.env.BOT_TOKEN;

// Initialize Telegram bot with session
const bot = new Telegraf(BOT_TOKEN);
const app = express();

// Session data for users (store in memory)
const sessions = {};

// Make bot instance available to routes
app.set("botInstance", bot);

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Database connection
const db = require("./config/db");

// Register routes
app.use("/api/telegram", telegramRoutes);
app.use("/api/payment", paymentRoutes);

// Get user data from database by Telegram ID
const getUserByTelegramId = async (telegramId) => {
  try {
    const [rows] = await db.execute(
      "SELECT id, username, phone_number, balance, telegram_id FROM users WHERE telegram_id = ?",
      [telegramId]
    );

    return rows.length > 0 ? rows[0] : null;
  } catch (error) {
    console.error("Error fetching user by Telegram ID:", error);
    return null;
  }
};

// New function to get user by phone number
const getUserByPhoneNumber = async (phoneNumber) => {
  try {
    const [rows] = await db.execute(
      "SELECT id, username, phone_number, balance, telegram_id FROM users WHERE phone_number = ?",
      [phoneNumber]
    );

    return rows.length > 0 ? rows[0] : null;
  } catch (error) {
    console.error("Error fetching user by phone number:", error);
    return null;
  }
};

// Updated welcome message and start command handler
bot.start(async (ctx) => {
  const telegramId = ctx.from.id;
  const firstName = ctx.from.first_name;

  try {
    // Check if user already exists
    const user = await getUserByTelegramId(telegramId);

    if (user) {
      // User already exists, send normal welcome message
      await ctx.reply(`Welcome back ${firstName}! Ready to play Bingo?`, {
        reply_markup: {
          keyboard: [
            ["🎮 Play Game", "💰 My Balance"],
            ["💵 Deposit", "💸 Withdraw"],
            ["📜 My Transactions", "❓ Help"],
          ],
          resize_keyboard: true,
        },
      });
    } else {
      // New user, request phone number
      await ctx.reply(
        `Welcome ${firstName}! To get started, please share your phone number.`,
        {
          reply_markup: {
            keyboard: [
              [{ text: "📱 Share My Phone Number", request_contact: true }],
            ],
            resize_keyboard: true,
            one_time_keyboard: true,
          },
        }
      );
    }
  } catch (error) {
    console.error("Error in start command:", error);
    await ctx.reply("Sorry, something went wrong. Please try again later.");
  }
});

// New handler for contact/phone number sharing
bot.on("contact", async (ctx) => {
  const telegramId = ctx.from.id;
  const contact = ctx.message.contact;

  // Verify that the contact belongs to the user
  if (contact.user_id !== telegramId) {
    await ctx.reply("Please share your own contact information.", {
      reply_markup: {
        keyboard: [
          [{ text: "📱 Share My Phone Number", request_contact: true }],
        ],
        resize_keyboard: true,
      },
    });
    return;
  }

  const phoneNumber = contact.phone_number;

  try {
    // Check if user with this phone number already exists
    const connection = await db.getConnection();

    try {
      // Check if phone number already exists but with different Telegram ID
      const [existingUsers] = await connection.execute(
        "SELECT * FROM users WHERE phone_number = ?",
        [phoneNumber]
      );

      if (existingUsers.length > 0) {
        // Phone number exists, update the Telegram ID
        const existingUser = existingUsers[0];

        // Update the user's Telegram ID
        await connection.execute(
          "UPDATE users SET telegram_id = ? WHERE id = ?",
          [telegramId, existingUser.id]
        );

        await connection.commit();

        await ctx.reply(
          `Welcome back! Your account has been linked to your Telegram.`,
          {
            reply_markup: {
              keyboard: [
                ["🎮 Play Game", "💰 My Balance"],
                ["💵 Deposit", "💸 Withdraw"],
                ["📜 My Transactions", "❓ Help"],
              ],
              resize_keyboard: true,
            },
          }
        );
      } else {
        // Create new user with phone number and Telegram ID
        const username = `user_${Date.now().toString().slice(-6)}`;
        const defaultBalance = 0;

        await connection.execute(
          "INSERT INTO users (username, phone_number, telegram_id, balance) VALUES (?, ?, ?, ?)",
          [username, phoneNumber, telegramId, defaultBalance]
        );

        await connection.commit();

        await ctx.reply(
          `Thanks for registering! Your account has been created.`,
          {
            reply_markup: {
              keyboard: [
                ["🎮 Play Game", "💰 My Balance"],
                ["💵 Deposit", "💸 Withdraw"],
                ["📜 My Transactions", "❓ Help"],
              ],
              resize_keyboard: true,
            },
          }
        );
      }
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("Error processing contact:", error);
    await ctx.reply("Sorry, something went wrong. Please try again later.");
  }
});

// Handle callback queries
bot.on("callback_query", async (ctx) => {
  const action = ctx.callbackQuery.data;
  const telegramId = ctx.from.id;
  const sessionData = sessions[telegramId] || {};

  try {
    // Deposit flow callbacks
    if (action === "deposit_telebirr") {
      sessions[telegramId] = {
        ...sessionData,
        depositMethod: "telebirr",
        depositState: "amount",
      };
      await ctx.answerCbQuery();
      await ctx.reply("Please enter the amount you want to deposit in ETB:", {
        reply_markup: { remove_keyboard: true },
      });
    } else if (action === "deposit_cbe") {
      sessions[telegramId] = {
        ...sessionData,
        depositMethod: "cbe",
        depositState: "amount",
      };
      await ctx.answerCbQuery();
      await ctx.reply("Please enter the amount you want to deposit in ETB:", {
        reply_markup: { remove_keyboard: true },
      });
    } else if (action === "cancel_deposit") {
      delete sessions[telegramId];
      await ctx.answerCbQuery();
      await ctx.reply("Deposit process cancelled.", {
        reply_markup: {
          keyboard: [
            ["🎮 Play Game", "💰 My Balance"],
            ["💵 Deposit", "💸 Withdraw"],
            ["📜 My Transactions", "❓ Help"],
          ],
          resize_keyboard: true,
        },
      });
    }
    // Withdrawal flow callbacks
    else if (action === "withdraw_telebirr") {
      sessions[telegramId] = {
        ...sessionData,
        withdrawMethod: "telebirr",
        withdrawState: "amount",
      };
      await ctx.answerCbQuery();
      await ctx.reply("Please enter the amount you want to withdraw in ETB:", {
        reply_markup: { remove_keyboard: true },
      });
    } else if (action === "withdraw_cbe") {
      sessions[telegramId] = {
        ...sessionData,
        withdrawMethod: "cbe",
        withdrawState: "amount",
      };
      await ctx.answerCbQuery();
      await ctx.reply("Please enter the amount you want to withdraw in ETB:", {
        reply_markup: { remove_keyboard: true },
      });
    } else if (action === "cancel_withdraw") {
      delete sessions[telegramId];
      await ctx.answerCbQuery();
      await ctx.reply("Withdrawal process cancelled.", {
        reply_markup: {
          keyboard: [
            ["🎮 Play Game", "💰 My Balance"],
            ["💵 Deposit", "💸 Withdraw"],
            ["📜 My Transactions", "❓ Help"],
          ],
          resize_keyboard: true,
        },
      });
    } else if (action === "confirm_withdraw") {
      await ctx.answerCbQuery();

      const user = await getUserByTelegramId(telegramId);
      if (!user) {
        await ctx.reply(
          "Your account is not linked. Please play the game first to create an account."
        );
        return;
      }

      const { withdrawAmount, withdrawMethod, withdrawAccount, withdrawName } =
        sessions[telegramId];

      const result = await paymentService.createWithdrawalRequest(
        user.id,
        withdrawAmount,
        withdrawMethod,
        withdrawAccount,
        withdrawName
      );

      if (result.success) {
        await ctx.reply(
          `✅ Your withdrawal request for ${withdrawAmount} ETB has been submitted successfully!\n\nNew balance: ${result.newBalance} ETB\n\nYour request is now pending approval by our team. You'll be notified once it's processed.`
        );
      } else {
        await ctx.reply(
          `❌ Failed to submit withdrawal request: ${result.message}`
        );
      }

      delete sessions[telegramId];

      // Show the main keyboard again
      await ctx.reply("What would you like to do next?", {
        reply_markup: {
          keyboard: [
            ["🎮 Play Game", "💰 My Balance"],
            ["💵 Deposit", "💸 Withdraw"],
            ["📜 My Transactions", "❓ Help"],
          ],
          resize_keyboard: true,
        },
      });
    } else if (action === "start_game") {
      const webappUrl = `${process.env.WEBAPP_URL}?tgUserId=${telegramId}`;

      await ctx.answerCbQuery();
      await ctx.reply("Opening the game...", {
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "🎮 Start Playing",
                web_app: { url: webappUrl },
              },
            ],
          ],
        },
      });
    }
  } catch (error) {
    console.error("Error handling callback query:", error);
    ctx.reply("Sorry, there was an error. Please try again later.");
  }
});

// Handle web app data
bot.on("web_app_data", async (ctx) => {
  const data = ctx.webAppData.data;

  try {
    // Process data from web app
    const parsedData = JSON.parse(data);

    // Example: handle game results
    if (parsedData.type === "game_result") {
      await ctx.reply(
        `Game Results:\nScore: ${parsedData.score}\nWin: ${
          parsedData.win ? "Yes" : "No"
        }`
      );
    }
  } catch (error) {
    console.error("Error processing web app data:", error);
    ctx.reply("Sorry, there was an error processing your game data.");
  }
});

// Handle deposit command
bot.hears("💵 Deposit", async (ctx) => {
  const telegramId = ctx.from.id;

  try {
    // Get user from database
    const user = await getUserByTelegramId(telegramId);

    if (!user) {
      await ctx.reply(
        "Your account is not linked. Please play the game first to create an account."
      );
      return;
    }

    // Initialize deposit session
    sessions[telegramId] = { depositState: "method" };

    await ctx.reply("Please select your payment method:", {
      reply_markup: {
        inline_keyboard: [
          [
            { text: "Telebirr", callback_data: "deposit_telebirr" },
            { text: "CBE", callback_data: "deposit_cbe" },
          ],
          [{ text: "Cancel", callback_data: "cancel_deposit" }],
        ],
      },
    });
  } catch (error) {
    console.error("Error handling deposit:", error);
    ctx.reply("Sorry, there was an error. Please try again later.");
  }
});

// Handle withdraw command
bot.hears("💸 Withdraw", async (ctx) => {
  const telegramId = ctx.from.id;

  try {
    // Get user from database
    const user = await getUserByTelegramId(telegramId);

    if (!user) {
      await ctx.reply(
        "Your account is not linked. Please play the game first to create an account."
      );
      return;
    }

    // Check if user has sufficient balance
    if (user.balance <= 0) {
      await ctx.reply(
        `You don't have enough balance to withdraw. Current balance: ${user.balance} ETB`
      );
      return;
    }

    // Initialize withdraw session
    sessions[telegramId] = { withdrawState: "method" };

    await ctx.reply(
      `Your current balance is ${user.balance} ETB.\n\nPlease select your withdrawal method:`,
      {
        reply_markup: {
          inline_keyboard: [
            [
              { text: "Telebirr", callback_data: "withdraw_telebirr" },
              { text: "CBE", callback_data: "withdraw_cbe" },
            ],
            [{ text: "Cancel", callback_data: "cancel_withdraw" }],
          ],
        },
      }
    );
  } catch (error) {
    console.error("Error handling withdraw:", error);
    ctx.reply("Sorry, there was an error. Please try again later.");
  }
});

// Handle balance command
bot.hears("💰 My Balance", async (ctx) => {
  const telegramId = ctx.from.id;

  try {
    // Get user from database
    const user = await getUserByTelegramId(telegramId);

    if (!user) {
      await ctx.reply(
        "Your account is not linked. Please play the game first to create an account."
      );
      return;
    }

    await ctx.reply(`Your current balance is: ${user.balance} ETB`);
  } catch (error) {
    console.error("Error handling balance request:", error);
    ctx.reply("Sorry, there was an error. Please try again later.");
  }
});

// Handle transactions command
bot.hears("📜 My Transactions", async (ctx) => {
  const telegramId = ctx.from.id;

  try {
    // Get user from database
    const user = await getUserByTelegramId(telegramId);

    if (!user) {
      await ctx.reply(
        "Your account is not linked. Please play the game first to create an account."
      );
      return;
    }

    // Get user transactions
    const transactions = await paymentService.getUserTransactions(user.id, 5);

    if (transactions.length === 0) {
      await ctx.reply("You don't have any transactions yet.");
      return;
    }

    // Format transactions message
    let message = "📜 Your Recent Transactions:\n\n";

    transactions.forEach((txn, index) => {
      const txnType =
        txn.transaction_type.charAt(0).toUpperCase() +
        txn.transaction_type.slice(1);
      const status =
        txn.actual_status.charAt(0).toUpperCase() + txn.actual_status.slice(1);
      const date = new Date(txn.created_at).toLocaleDateString();
      const sign = txn.amount > 0 ? "+" : "";

      message += `${index + 1}. ${txnType}: ${sign}${txn.amount} ETB\n`;
      message += `   Status: ${status}\n`;
      message += `   Date: ${date}\n`;
      if (txn.transaction_number) {
        message += `   Reference: ${txn.transaction_number}\n`;
      }
      message += "\n";
    });

    await ctx.reply(message);
  } catch (error) {
    console.error("Error handling transactions request:", error);
    ctx.reply("Sorry, there was an error. Please try again later.");
  }
});

// Handle play game command
bot.hears("🎮 Play Game", async (ctx) => {
  const telegramId = ctx.from.id;
  const webappUrl = `${process.env.WEBAPP_URL}/login?tgUserId=${telegramId}`;

  await ctx.reply(
    "Let's play Bingo! Click the button below to start the game:",
    {
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "🎮 Start Playing",
              web_app: { url: webappUrl },
            },
          ],
        ],
      },
    }
  );
});

// Handle help command
bot.hears("❓ Help", (ctx) => {
  ctx.reply(
    `
🎮 *Bingo Game Bot Help* 🎲

Available commands:
• 🎮 Play Game - Start playing Bingo
• 💰 My Balance - Check your current balance
• 💵 Deposit - Add funds to your account
• 💸 Withdraw - Withdraw funds from your account
• 📜 My Transactions - View your recent transactions
• ❓ Help - Show this help message

Need further assistance? Contact support at support@broz.com
    `,
    { parse_mode: "Markdown" }
  );
});

// Process deposit transaction handler
const processDepositTransaction = async (ctx, telegramId) => {
  const sessionData = sessions[telegramId];
  const { depositMethod, depositAmount, depositTransactionNumber } =
    sessionData;

  // Get user from database
  const user = await getUserByTelegramId(telegramId);

  if (!user) {
    await ctx.reply(
      "Your account is not linked. Please play the game first to create an account."
    );
    delete sessions[telegramId];
    return;
  }

  // Process the deposit
  const result = await paymentService.processDeposit(
    user.id,
    depositMethod,
    depositAmount,
    depositTransactionNumber
  );

  if (result.success) {
    await ctx.reply(
      `✅ Your deposit of ${depositAmount} ETB has been processed successfully!\n\nNew balance: ${result.newBalance} ETB`
    );
  } else {
    await ctx.reply(`❌ Failed to process deposit: ${result.message}`);
  }

  delete sessions[telegramId];

  // Show the main keyboard again
  await ctx.reply("What would you like to do next?", {
    reply_markup: {
      keyboard: [
        ["🎮 Play Game", "💰 My Balance"],
        ["💵 Deposit", "💸 Withdraw"],
        ["📜 My Transactions", "❓ Help"],
      ],
      resize_keyboard: true,
    },
  });
};

// Handle regular messages for deposit/withdraw flows
bot.on("text", async (ctx) => {
  // If it's a command, ignore
  if (ctx.message.text.startsWith("/")) {
    return;
  }

  const messageText = ctx.message.text;
  const telegramId = ctx.from.id;
  const sessionData = sessions[telegramId] || {};

  // Handle deposit flow
  if (sessionData.depositState === "amount" && sessionData.depositMethod) {
    // Validate amount
    const amount = parseFloat(messageText);

    if (isNaN(amount) || amount <= 0) {
      await ctx.reply("Please enter a valid amount (greater than 0):");
      return;
    }

    // Update session with amount
    sessions[telegramId] = {
      ...sessionData,
      depositAmount: amount,
      depositState: "instructions",
    };

    // Get payment details
    const paymentDetails = await paymentService.getPaymentSettings(
      sessionData.depositMethod
    );

    if (!paymentDetails) {
      await ctx.reply(
        "Sorry, this payment method is currently unavailable. Please try another method."
      );
      delete sessions[telegramId];
      return;
    }

    let instructionsMessage;

    if (sessionData.depositMethod === "telebirr") {
      instructionsMessage = `Please follow these steps to deposit via Telebirr:\n\n1. Open your Telebirr app\n2. Select "Pay" or "Transfer"\n3. Enter the phone number: ${paymentDetails.account_number}\n4. Enter amount: ${amount} ETB\n5. Complete the payment\n6. Copy the transaction number from the confirmation message\n\nAfter completing the payment, please enter the transaction number here:`;
    } else {
      // CBE
      instructionsMessage = `Please follow these steps to deposit via CBE:\n\n1. Transfer ${amount} ETB to the following account:\n   - Account Number: ${paymentDetails.account_number}\n   - Account Name: ${paymentDetails.account_name}\n2. Keep the transaction reference number\n\nAfter completing the transfer, please enter the transaction reference number here:`;
    }

    await ctx.reply(instructionsMessage);
  } else if (
    sessionData.depositState === "instructions" &&
    sessionData.depositAmount
  ) {
    // This is the transaction number input
    if (!messageText || messageText.trim().length < 3) {
      await ctx.reply("Please enter a valid transaction number:");
      return;
    }

    // Update session with transaction number
    sessions[telegramId] = {
      ...sessionData,
      depositTransactionNumber: messageText.trim(),
      depositState: "processing",
    };

    // Process the deposit
    await processDepositTransaction(ctx, telegramId);
  }
  // Handle withdrawal flow
  else if (
    sessionData.withdrawState === "amount" &&
    sessionData.withdrawMethod
  ) {
    // Validate amount
    const amount = parseFloat(messageText);

    if (isNaN(amount) || amount <= 0) {
      await ctx.reply("Please enter a valid amount (greater than 0):");
      return;
    }

    // Update session with amount
    sessions[telegramId] = {
      ...sessionData,
      withdrawAmount: amount,
      withdrawState: "account",
    };

    let promptMessage;

    if (sessionData.withdrawMethod === "telebirr") {
      promptMessage =
        "Please enter your Telebirr phone number (e.g., 251912345678):";
    } else {
      // CBE
      promptMessage = "Please enter your CBE account number:";
    }

    await ctx.reply(promptMessage);
  } else if (
    sessionData.withdrawState === "account" &&
    sessionData.withdrawAmount
  ) {
    // Validate account number
    if (!messageText || messageText.trim().length < 5) {
      let promptMessage;

      if (sessionData.withdrawMethod === "telebirr") {
        promptMessage = "Please enter a valid Telebirr phone number:";
      } else {
        // CBE
        promptMessage = "Please enter a valid CBE account number:";
      }

      await ctx.reply(promptMessage);
      return;
    }

    // Update session with account number
    sessions[telegramId] = {
      ...sessionData,
      withdrawAccount: messageText.trim(),
      withdrawState: "name",
    };

    await ctx.reply("Please enter the account holder name (your full name):");
  } else if (
    sessionData.withdrawState === "name" &&
    sessionData.withdrawAccount
  ) {
    // Validate name
    if (!messageText || messageText.trim().length < 3) {
      await ctx.reply("Please enter a valid name:");
      return;
    }

    // Update session with name
    sessions[telegramId] = {
      ...sessionData,
      withdrawName: messageText.trim(),
      withdrawState: "confirm",
    };

    // Build confirmation message
    const confirmationMessage = `Please confirm your withdrawal request:\n\nAmount: ${
      sessionData.withdrawAmount
    } ETB\nMethod: ${
      sessionData.withdrawMethod === "telebirr" ? "Telebirr" : "CBE"
    }\nAccount: ${
      sessionData.withdrawAccount
    }\nName: ${messageText.trim()}\n\nIs this information correct?`;

    await ctx.reply(confirmationMessage, {
      reply_markup: {
        inline_keyboard: [
          [
            { text: "✅ Confirm", callback_data: "confirm_withdraw" },
            { text: "❌ Cancel", callback_data: "cancel_withdraw" },
          ],
        ],
      },
    });
  } else {
    // Default response for non-command messages
    await ctx.reply(
      "You can start playing Bingo or manage your account using the buttons below:",
      {
        reply_markup: {
          keyboard: [
            ["🎮 Play Game", "💰 My Balance"],
            ["💵 Deposit", "💸 Withdraw"],
            ["📜 My Transactions", "❓ Help"],
          ],
          resize_keyboard: true,
        },
      }
    );
  }
});

// Help command
bot.help((ctx) => {
  ctx.reply(
    `
🎮 *Bingo Game Bot Commands* 🎲

/start - Start the bot and get the main menu
/help - Show this help message

Use the keyboard buttons to navigate through the bot's features.
    `,
    { parse_mode: "Markdown" }
  );
});

// API endpoint for admin to send messages to users via the bot
app.post("/api/telegram/send-message", async (req, res) => {
  try {
    const { userId, message } = req.body;

    if (!userId || !message) {
      return res
        .status(400)
        .json({ success: false, message: "User ID and message are required" });
    }

    // Send message using the bot
    await bot.telegram.sendMessage(userId, message);

    return res
      .status(200)
      .json({ success: true, message: "Message sent successfully" });
  } catch (error) {
    console.error("Error sending message:", error);
    return res
      .status(500)
      .json({ success: false, message: "Failed to send message" });
  }
});

// API endpoint for admin to broadcast messages to all users
app.post("/api/telegram/broadcast", async (req, res) => {
  try {
    const { message } = req.body;

    if (!message) {
      return res
        .status(400)
        .json({ success: false, message: "Message is required" });
    }

    // Get all users from database
    const [users] = await db.execute(
      "SELECT telegram_id FROM users WHERE telegram_id IS NOT NULL"
    );

    if (!users || users.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "No users found with Telegram IDs" });
    }

    // Send message to all users
    let successful = 0;
    let failed = 0;

    for (const user of users) {
      try {
        await bot.telegram.sendMessage(user.telegram_id, message);
        successful++;
      } catch (error) {
        console.error(
          `Failed to send message to user ${user.telegram_id}:`,
          error
        );
        failed++;
      }
    }

    return res.status(200).json({
      success: true,
      message: `Broadcast complete. Successfully sent: ${successful}, Failed: ${failed}`,
    });
  } catch (error) {
    console.error("Error broadcasting message:", error);
    return res
      .status(500)
      .json({ success: false, message: "Failed to broadcast message" });
  }
});

// Start the Express server
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

// Start the bot
bot
  .launch()
  .then(() => {
    console.log("Telegram bot started successfully");
  })
  .catch((err) => {
    console.error("Error starting Telegram bot:", err);
  });

// Enable graceful stop
process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
