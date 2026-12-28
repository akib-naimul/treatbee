// Poisha to text for messages: 5000 -> "৳50", 50 -> "৳0.50", 10000000 -> "৳1,00,000".
// The decimals are only for reading. We never calculate with them.
function formatTaka(amount) {
  const decimals = amount % 100 === 0 ? 0 : 2;
  const number = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `৳${number.format(amount / 100)}`;
}

module.exports = formatTaka;
