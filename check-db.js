require("dotenv").config();
const mysql = require("mysql2/promise");

async function main() {
  const { DB_HOST, DB_USER, DB_PASSWORD, DB_NAME } = process.env;
  if (!DB_HOST || !DB_USER || !DB_NAME) {
    console.error(
      "Missing DB env vars. Please set DB_HOST, DB_USER, DB_PASSWORD, DB_NAME in .env"
    );
    process.exit(1);
  }

  console.log("Trying to connect to MySQL...", { DB_HOST, DB_NAME, DB_USER });
  try {
    const conn = await mysql.createConnection({
      host: DB_HOST,
      user: DB_USER,
      password: DB_PASSWORD,
      database: DB_NAME,
      connectTimeout: 8000,
    });
    const [rows] = await conn.query("SELECT 1 AS ok");
    console.log("DB connection OK. Test query result:", rows);
    await conn.end();
  } catch (err) {
    console.error("DB connection failed:", err.code || err.message);
    if (err.address && err.port) {
      console.error(`Address: ${err.address}:${err.port}`);
    }
    process.exit(1);
  }
}

main();
