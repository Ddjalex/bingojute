# Bingo Game Telegram Mini App

This directory contains the Telegram mini-app implementation for the Bingo Game application. The mini-app allows users to play the Bingo game directly within Telegram, providing a convenient and seamless gaming experience.

## Features

- Telegram mini-app for playing Bingo
- Inline button that says "Start Playing"
- Admin panel integration for sending messages to Telegram users
- User account linking between web app and Telegram
- API endpoints for Telegram bot functionality

## Setup Instructions

1. **Configure Environment Variables**:
   Copy the `.env.example` file to `.env` and fill in the required variables:

   ```
   BOT_TOKEN=your_telegram_bot_token
   WEBAPP_URL=https://your-webapp-url.com
   API_BASE_URL=https://poc-bingo-api.waloma.org/api
   DB_HOST=localhost
   DB_USER=root
   DB_PASSWORD=password
   DB_NAME=bingo_db
   JWT_SECRET=your_jwt_secret
   JWT_EXPIRES_IN=7d
   PORT=3001
   ```

2. **Install Dependencies**:

   ```
   npm install
   ```

3. **Run Database Migrations**:

   ```
   node migrations/add-telegram-fields.js
   ```

4. **Start the Bot**:

   ```
   npm start
   ```

5. **Start the Mini App Server** (in a separate terminal):
   ```
   node server.js
   ```

## Bot Commands

- `/start` - Start the bot and get the main menu
- `/help` - Show help message and information

## API Endpoints

- `POST /api/telegram/send-message` - Send a message to a specific Telegram user
- `POST /api/telegram/broadcast` - Broadcast a message to all Telegram users
- `GET /api/telegram/users` - Get all users with Telegram IDs
- `POST /api/telegram/link-account` - Link a user account with Telegram
- `GET /api/telegram/user/:telegramId` - Get user details by Telegram ID
- `GET /api/telegram/user/:telegramId/games` - Get user's game history

## Admin Panel Integration

The Telegram mini-app is integrated with the main admin panel, allowing administrators to:

1. View a list of all Telegram users
2. Send messages to individual users or broadcast to all users
3. Track user engagement through the Telegram interface

## File Structure

- `index.js` - Main bot application file
- `server.js` - Mini app static file server
- `public/` - Static files for the mini app
- `config/` - Configuration files (database connection, etc.)
- `routes/` - API routes
- `migrations/` - Database migration scripts

## Creating a Telegram Bot

To create a Telegram bot for this application:

1. Talk to the [BotFather](https://t.me/botfather) on Telegram
2. Use the `/newbot` command to create a new bot
3. Choose a name and username for your bot
4. Get the bot token and add it to your `.env` file
5. Use BotFather's `/setdomain` command to set the domain for your mini app

## Troubleshooting

- If the bot doesn't respond, check if the `BOT_TOKEN` is correct in the `.env` file
- If users can't access the mini app, verify that the `WEBAPP_URL` is correct and accessible
- For database connection issues, verify the database credentials in the `.env` file
