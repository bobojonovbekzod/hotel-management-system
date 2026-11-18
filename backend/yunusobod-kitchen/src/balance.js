const { query } = require('./db');
const { OWNER_DIRECT_METHODS } = require('./paymentMethods');

// Kassadagi naqd = naqd savdo − sotuvchining kassadan xarajati − owner olib ketgan pul ± kassani sanashdagi farq.
// Terminal, QR va kartadan kartaga savdo kassaga kirmaydi — to'g'ridan-to'g'ri ownerga tushadi.
async function getCashBalance() {
  const [salesRes, payoutRes, expenseRes, countRes, directRes, lastCountRes] = await Promise.all([
    query("SELECT COALESCE(SUM(total_amount), 0) AS total FROM orders WHERE payment_method = 'cash'"),
    query("SELECT COALESCE(SUM(amount), 0) AS total FROM payouts WHERE status = 'confirmed'"),
    query('SELECT COALESCE(SUM(amount), 0) AS total FROM cash_expenses'),
    query('SELECT COALESCE(SUM(difference), 0) AS total FROM cash_counts'),
    query('SELECT COALESCE(SUM(total_amount), 0) AS total FROM orders WHERE payment_method = ANY($1)', [OWNER_DIRECT_METHODS]),
    query('SELECT * FROM cash_counts ORDER BY created_at DESC LIMIT 1'),
  ]);

  const cashSales = parseFloat(salesRes.rows[0].total);
  const totalPayouts = parseFloat(payoutRes.rows[0].total);
  const totalExpenses = parseFloat(expenseRes.rows[0].total);
  const countDifference = parseFloat(countRes.rows[0].total);

  return {
    cash_sales: cashSales,
    total_payouts: totalPayouts,
    total_expenses: totalExpenses,
    count_difference: countDifference,
    owner_direct_sales: parseFloat(directRes.rows[0].total),
    cash_in_register: cashSales - totalExpenses - totalPayouts + countDifference,
    last_count: lastCountRes.rows[0] || null,
  };
}

module.exports = { getCashBalance };
