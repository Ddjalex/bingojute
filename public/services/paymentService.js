const axios = require("axios");
const db = require("../config/db");

const VALIDATION_API_BASE_URL = "http://196.189.61.138:5000";

// Get active payment settings for a specific payment method
const getPaymentSettings = async (paymentMethod) => {
  const [settings] = await db.execute(
    "SELECT * FROM payment_settings WHERE payment_method = ? AND is_active = TRUE LIMIT 1",
    [paymentMethod]
  );

  return settings.length > 0 ? settings[0] : null;
};

// Get all active payment settings
const getAllPaymentSettings = async () => {
  const [settings] = await db.execute(
    "SELECT * FROM payment_settings WHERE is_active = TRUE"
  );

  return settings;
};

// Create a transaction record
const createTransaction = async (
  userId,
  type,
  paymentMethod,
  amount,
  txnNumber = null
) => {
  const [result] = await db.execute(
    `INSERT INTO transactions 
     (user_id, transaction_type, payment_method, amount, transaction_number) 
     VALUES (?, ?, ?, ?, ?)`,
    [userId, type, paymentMethod, amount, txnNumber]
  );

  return result.insertId;
};

// Update user balance
const updateUserBalance = async (userId, amount) => {
  await db.execute("UPDATE users SET balance = balance + ? WHERE id = ?", [
    amount,
    userId,
  ]);

  // Get updated balance
  const [rows] = await db.execute("SELECT balance FROM users WHERE id = ?", [
    userId,
  ]);

  return rows[0]?.balance || 0;
};

// Validate Telebirr transaction
const validateTelebirrTransaction = async (transactionNumber) => {
  try {
    const response = await axios.post(
      `${VALIDATION_API_BASE_URL}/api/validate/telebirr/${transactionNumber}`
    );

    return {
      success: response.data.success,
      message: response.data.message,
      transactionDetails: response.data.transactionDetails,
    };
  } catch (error) {
    if (error.response && error.response.data) {
      return {
        success: false,
        message: error.response.data.message,
        transactionDetails: error.response.data.transactionDetails,
      };
    }

    return {
      success: false,
      message: error.message || "Failed to validate transaction",
      error: error,
    };
  }
};

// Validate CBE transaction
const validateCBETransaction = async (transactionNumber) => {
  try {
    const response = await axios.post(
      `${VALIDATION_API_BASE_URL}/api/validate/cbe/${transactionNumber}`
    );

    return {
      success: response.data.success,
      message: response.data.message,
      transactionDetails: response.data.transactionDetails,
    };
  } catch (error) {
    if (error.response && error.response.data) {
      return {
        success: false,
        message: error.response.data.message,
        transactionDetails: error.response.data.transactionDetails,
      };
    }

    return {
      success: false,
      message: error.message || "Failed to validate transaction",
      error: error,
    };
  }
};

// Process deposit transaction
const processDeposit = async (
  userId,
  paymentMethod,
  amount,
  transactionNumber
) => {
  try {
    // Check if transaction already exists to prevent duplicates
    const [existingTxn] = await db.execute(
      'SELECT id FROM transactions WHERE transaction_number = ? AND transaction_type = "deposit"',
      [transactionNumber]
    );

    if (existingTxn.length > 0) {
      return {
        success: false,
        message: "This transaction has already been processed",
      };
    }

    // Validate transaction
    let validationResult;
    if (paymentMethod === "telebirr") {
      validationResult = await validateTelebirrTransaction(transactionNumber);
    } else if (paymentMethod === "cbe") {
      validationResult = await validateCBETransaction(transactionNumber);
    } else {
      return {
        success: false,
        message: "Invalid payment method",
      };
    }

    if (!validationResult.success) {
      return validationResult;
    }

    // Begin transaction
    const connection = await db.getConnection();
    await connection.beginTransaction();

    try {
      // Create transaction record
      const transactionId = await createTransaction(
        userId,
        "deposit",
        paymentMethod,
        amount,
        transactionNumber
      );

      // Update transaction with response data
      await connection.execute(
        "UPDATE transactions SET status = ?, response_data = ? WHERE id = ?",
        [
          "completed",
          JSON.stringify(validationResult.transactionDetails),
          transactionId,
        ]
      );

      // Update user balance
      const newBalance = await updateUserBalance(userId, amount);

      await connection.commit();

      return {
        success: true,
        message: "Deposit processed successfully",
        transactionId: transactionId,
        newBalance: newBalance,
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("Error processing deposit:", error);
    return {
      success: false,
      message: "Failed to process deposit",
      error: error.message,
    };
  }
};

// Create withdrawal request
const createWithdrawalRequest = async (
  userId,
  amount,
  paymentMethod,
  accountNumber,
  accountName
) => {
  try {
    // Check if user has sufficient balance
    const [user] = await db.execute("SELECT balance FROM users WHERE id = ?", [
      userId,
    ]);

    if (!user.length || user[0].balance < amount) {
      return {
        success: false,
        message: "Insufficient balance",
      };
    }

    // Begin transaction
    const connection = await db.getConnection();
    await connection.beginTransaction();

    try {
      // Create transaction record (pending)
      const transactionId = await createTransaction(
        userId,
        "withdrawal",
        paymentMethod,
        -amount
      );

      // Create withdrawal request
      const [result] = await connection.execute(
        `INSERT INTO withdrawal_requests 
         (user_id, amount, payment_method, account_number, account_name, transaction_id) 
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          userId,
          amount,
          paymentMethod,
          accountNumber,
          accountName,
          transactionId,
        ]
      );

      // Reserve the amount (deduct from balance)
      await connection.execute(
        "UPDATE users SET balance = balance - ? WHERE id = ?",
        [amount, userId]
      );

      await connection.commit();

      // Get updated balance
      const [updatedUser] = await db.execute(
        "SELECT balance FROM users WHERE id = ?",
        [userId]
      );

      return {
        success: true,
        message: "Withdrawal request submitted successfully",
        requestId: result.insertId,
        newBalance: updatedUser[0].balance,
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("Error creating withdrawal request:", error);
    return {
      success: false,
      message: "Failed to create withdrawal request",
      error: error.message,
    };
  }
};

// Get user transactions
const getUserTransactions = async (userId, limit = 10) => {
  try {
    const [transactions] = await db.execute(
      `SELECT t.id, t.transaction_type, t.payment_method, t.amount, 
              t.transaction_number, t.status, t.created_at,
              CASE 
                WHEN t.transaction_type = 'withdrawal' AND t.status = 'pending' THEN 
                  (SELECT wr.status FROM withdrawal_requests wr WHERE wr.transaction_id = t.id)
                ELSE t.status
              END AS actual_status
       FROM transactions t
       WHERE t.user_id = ? AND t.transaction_type IN ('deposit', 'withdrawal', 'manual_deposit')
       ORDER BY t.created_at DESC
       LIMIT ?`,
      [userId, limit]
    );

    return transactions;
  } catch (error) {
    console.error("Error fetching user transactions:", error);
    throw error;
  }
};

// Get user withdrawal requests
const getUserWithdrawalRequests = async (userId, limit = 10) => {
  try {
    const [requests] = await db.execute(
      `SELECT wr.id, wr.amount, wr.payment_method, wr.account_number, 
              wr.status, wr.created_at, wr.admin_transaction_number
       FROM withdrawal_requests wr
       WHERE wr.user_id = ?
       ORDER BY wr.created_at DESC
       LIMIT ?`,
      [userId, limit]
    );

    return requests;
  } catch (error) {
    console.error("Error fetching withdrawal requests:", error);
    throw error;
  }
};

// Process manual deposit by admin
const processManualDeposit = async (userId, adminId, amount, note) => {
  try {
    // Begin transaction
    const connection = await db.getConnection();
    await connection.beginTransaction();

    try {
      // Create transaction record
      const transactionId = await connection.execute(
        `INSERT INTO transactions 
         (user_id, transaction_type, payment_method, amount, status, reference_number) 
         VALUES (?, ?, ?, ?, ?, ?)`,
        [userId, "manual_deposit", "system", amount, "completed", note]
      );

      // Update user balance
      await connection.execute(
        "UPDATE users SET balance = balance + ? WHERE id = ?",
        [amount, userId]
      );

      await connection.commit();

      // Get updated balance
      const [updatedUser] = await db.execute(
        "SELECT balance FROM users WHERE id = ?",
        [userId]
      );

      return {
        success: true,
        message: "Manual deposit processed successfully",
        transactionId: transactionId.insertId,
        newBalance: updatedUser[0].balance,
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("Error processing manual deposit:", error);
    return {
      success: false,
      message: "Failed to process manual deposit",
      error: error.message,
    };
  }
};

module.exports = {
  getPaymentSettings,
  getAllPaymentSettings,
  validateTelebirrTransaction,
  validateCBETransaction,
  processDeposit,
  createWithdrawalRequest,
  getUserTransactions,
  getUserWithdrawalRequests,
  processManualDeposit,
};
