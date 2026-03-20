// In-memory fake DB adapter for local testing without MySQL
// Mimics a tiny subset of mysql2/promise API: execute() and getConnection()

const now = () => new Date();

// Seed minimal data
const data = {
  users: [],
  referral_settings: [
    {
      id: 1,
      bonus_percentage: 10,
      min_deposit_amount: 100,
      fixed_reward_amount: 50,
      earnings_enabled: 1,
    },
  ],
  referral_earnings: [],
  transactions: [],
};

let userAutoId = 1;
let earningAutoId = 1;
let txnAutoId = 1;

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

async function execute(sql, params = []) {
  const s = sql.replace(/\s+/g, " ").trim();

  // Users by telegram_id (various select field sets)
  if (s.includes("FROM users WHERE telegram_id = ?")) {
    const tgId = params[0];
    const rows = data.users.filter(
      (u) => String(u.telegram_id) === String(tgId)
    );
    return [deepClone(rows)];
  }

  // Users by phone number
  if (s.includes("FROM users WHERE phone_number = ?")) {
    const phone = params[0];
    const rows = data.users.filter(
      (u) => String(u.phone_number) === String(phone)
    );
    return [deepClone(rows)];
  }

  // Select user by id
  if (s.includes("FROM users WHERE id = ?")) {
    const id = Number(params[0]);
    const rows = data.users.filter((u) => u.id === id);
    return [deepClone(rows)];
  }

  // Update users set telegram_id where id
  if (s.startsWith("UPDATE users SET telegram_id = ? WHERE id = ?")) {
    const [tgId, id] = params;
    const user = data.users.find((u) => u.id === Number(id));
    if (user) user.telegram_id = String(tgId);
    return [{ affectedRows: user ? 1 : 0 }];
  }

  // Generic balance update add
  if (s.startsWith("UPDATE users SET balance = balance + ? WHERE id = ?")) {
    const [amount, id] = params;
    const user = data.users.find((u) => u.id === Number(id));
    if (user) user.balance = (Number(user.balance) || 0) + Number(amount);
    return [{ affectedRows: user ? 1 : 0 }];
  }

  // Insert user (specific column order as used in code)
  if (
    s.startsWith(
      "INSERT INTO users (username, phone_number, name, telegram_id, balance, referral_code, referred_by)"
    )
  ) {
    const [
      username,
      phone_number,
      name,
      telegram_id,
      balance,
      referral_code,
      referred_by,
    ] = params;
    const user = {
      id: userAutoId++,
      username,
      phone_number,
      name,
      telegram_id: String(telegram_id),
      balance: Number(balance) || 0,
      referral_code,
      referred_by: referred_by || null,
      created_at: now(),
      isBlocked: 0,
      blocked_reason: null,
    };
    data.users.push(user);
    return [{ insertId: user.id, affectedRows: 1 }];
  }

  // Insert user variant with email and password (root index.js)
  if (
    s.startsWith(
      "INSERT INTO users (username, email, password, phone_number, telegram_id, referral_code, referred_by)"
    )
  ) {
    const [
      username,
      email,
      password,
      phone_number,
      telegram_id,
      referral_code,
      referred_by,
    ] = params;
    const user = {
      id: userAutoId++,
      username,
      email,
      password,
      phone_number,
      name: null,
      telegram_id: String(telegram_id),
      balance: 0,
      referral_code,
      referred_by: referred_by || null,
      created_at: now(),
      isBlocked: 0,
      blocked_reason: null,
    };
    data.users.push(user);
    return [{ insertId: user.id, affectedRows: 1 }];
  }

  // Select referred_by for user
  if (s === "SELECT referred_by FROM users WHERE id = ?") {
    const id = Number(params[0]);
    const user = data.users.find((u) => u.id === id);
    return [user ? [{ referred_by: user.referred_by }] : []];
  }

  // Referral settings selects
  if (
    s.startsWith(
      "SELECT bonus_percentage, min_deposit_amount FROM referral_settings WHERE id = 1"
    )
  ) {
    return [
      deepClone(
        data.referral_settings
          .filter((r) => r.id === 1)
          .map((r) => ({
            bonus_percentage: r.bonus_percentage,
            min_deposit_amount: r.min_deposit_amount,
          }))
      ),
    ];
  }
  if (
    s.startsWith(
      "SELECT fixed_reward_amount, earnings_enabled FROM referral_settings WHERE id = 1"
    )
  ) {
    return [
      deepClone(
        data.referral_settings
          .filter((r) => r.id === 1)
          .map((r) => ({
            fixed_reward_amount: r.fixed_reward_amount,
            earnings_enabled: r.earnings_enabled,
          }))
      ),
    ];
  }
  if (
    s.startsWith(
      "SELECT fixed_reward_amount FROM referral_settings WHERE id = 1"
    )
  ) {
    return [
      deepClone(
        data.referral_settings
          .filter((r) => r.id === 1)
          .map((r) => ({ fixed_reward_amount: r.fixed_reward_amount }))
      ),
    ];
  }

  // Transactions: count deposits
  if (
    s.includes(
      'SELECT COUNT(*) as count FROM transactions WHERE user_id = ? AND transaction_type = "deposit" AND status = "completed"'
    )
  ) {
    const userId = Number(params[0]);
    const count = data.transactions.filter(
      (t) =>
        t.user_id === userId &&
        t.transaction_type === "deposit" &&
        t.status === "completed"
    ).length;
    return [[{ count }]];
  }

  // Transactions: sum deposits
  if (
    s.includes(
      'SELECT SUM(amount) as total FROM transactions WHERE user_id = ? AND transaction_type = "deposit" AND status = "completed"'
    )
  ) {
    const userId = Number(params[0]);
    const total = data.transactions
      .filter(
        (t) =>
          t.user_id === userId &&
          t.transaction_type === "deposit" &&
          t.status === "completed"
      )
      .reduce((sum, t) => sum + Number(t.amount), 0);
    return [[{ total }]];
  }

  // Insert referral earning
  if (s.startsWith("INSERT INTO referral_earnings")) {
    const [referrer_id, referred_id, amount] = params;
    const record = {
      id: earningAutoId++,
      referrer_id: Number(referrer_id),
      referred_id: Number(referred_id),
      amount: Number(amount),
      status: "completed",
      created_at: now(),
      completed_at: now(),
    };
    data.referral_earnings.push(record);
    return [{ insertId: record.id, affectedRows: 1 }];
  }

  // Insert transaction
  if (s.startsWith("INSERT INTO transactions")) {
    const [user_id, amount, reference_id] = params;
    const record = {
      id: txnAutoId++,
      user_id: Number(user_id),
      transaction_type: "commission",
      amount: Number(amount),
      status: "completed",
      reference_id,
      created_at: now(),
      actual_status: "completed",
    };
    data.transactions.push(record);
    return [{ insertId: record.id, affectedRows: 1 }];
  }

  // Referral list join (return empty or basic mapping)
  if (
    s.includes(
      "FROM referral_earnings re JOIN users u ON re.referred_id = u.id"
    )
  ) {
    const referrerId = Number(params[0]);
    const rows = data.referral_earnings
      .filter((re) => re.referrer_id === referrerId)
      .map((re) => ({
        id: re.id,
        amount: re.amount,
        status: re.status,
        created_at: re.created_at,
        completed_at: re.completed_at,
        referred_username:
          data.users.find((u) => u.id === re.referred_id)?.username || "user",
      }));
    return [deepClone(rows)];
  }

  // Count referred users
  if (
    s.startsWith("SELECT COUNT(*) as count FROM users WHERE referred_by = ?")
  ) {
    const id = Number(params[0]);
    const count = data.users.filter((u) => u.referred_by === id).length;
    return [[{ count }]];
  }

  // Update user referral_code
  if (s.startsWith("UPDATE users SET referral_code = ? WHERE id = ?")) {
    const [code, id] = params;
    const user = data.users.find((u) => u.id === Number(id));
    if (user) user.referral_code = String(code);
    return [{ affectedRows: user ? 1 : 0 }];
  }

  console.warn("[db-fake] Unhandled SQL:", s, "params:", params);
  // Instead of crashing, return a safe empty result for selects, or a generic success for inserts/updates
  if (s.startsWith("SELECT")) {
    return [[]];
  }
  if (s.startsWith("INSERT")) {
    return [{ insertId: null, affectedRows: 0 }];
  }
  if (s.startsWith("UPDATE")) {
    return [{ affectedRows: 0 }];
  }
  if (s.startsWith("DELETE")) {
    return [{ affectedRows: 0 }];
  }
  // Default fallback
  return [[]];
}

function getConnection() {
  // Return a connection that shares the same execute and no-op transactions
  return Promise.resolve({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    execute,
    release: () => {},
  });
}

module.exports = { execute, getConnection };
