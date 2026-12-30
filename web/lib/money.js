// All money is whole poisha (1 taka = 100 poisha). Never use decimals to calculate.
// This is the only file in the web app that writes the taka sign.

export const TAKA_SIGN = "৳";
export const MAX_AMOUNT = 1000000000; // poisha. This is 1 crore taka, the same as on the server.

const BANGLA_DIGITS = "০১২৩৪৫৬৭৮৯";

// Poisha to text without the sign: 125000 -> "1,250", 1050 -> "10.50".
// The decimals are only for reading. We never calculate with them.
export function formatNumber(amount) {
  const decimals = amount % 100 === 0 ? 0 : 2;
  const number = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return number.format(amount / 100);
}

// Poisha to text: 125000 -> "৳1,250", 1050 -> "৳10.50".
export const formatTaka = (amount) => `${TAKA_SIGN}${formatNumber(amount)}`;

// With + or a real minus sign, which is longer than "-": "+1,270", "−470". 0 has no sign.
export function signedNumber(amount) {
  if (amount === 0) return "0";
  return (amount > 0 ? "+" : "−") + formatNumber(Math.abs(amount));
}

// Text to whole poisha: "1,250" -> 125000, "10.5" -> 1050, "১২৫০" -> 125000.
// Gives back null if it is not an amount.
export function parseTaka(text) {
  const typed = text.trim().replace(/[০-৯]/g, (digit) => BANGLA_DIGITS.indexOf(digit));
  // The part before the dot: only digits, or digits with commas like 1,250 or 1,00,000.
  // After the last comma there must be 3 digits, so "10,50" is not read as 1050.
  const match = /^(\d*|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.(\d{0,2}))?$/.exec(typed);
  if (!match || !/\d/.test(typed)) return null;

  const [, whole, decimals = ""] = match;
  // Taka and poisha are two whole numbers, so there is no decimal math: "5" -> "50" poisha.
  const amount = Number(whole.replaceAll(",", "")) * 100 + Number(decimals.padEnd(2, "0"));
  return Number.isSafeInteger(amount) ? amount : null;
}

// Poisha to the text in an amount input: 125000 -> "1250", 1050 -> "10.50". No commas,
// because "1,250" is not an amount any more when the user types one more digit.
export function amountText(amount) {
  const taka = Math.floor(amount / 100);
  const poisha = amount % 100;
  return poisha === 0 ? String(taka) : `${taka}.${String(poisha).padStart(2, "0")}`;
}

// The same code as in server/src/lib/money.js. If you change one, change both.
// server/test/webMoney.test.js checks that they give the same result.
//
// Split `total` between people. weight 1 for everyone = equal split.
// Whole-taka bills are split in whole taka, because nobody pays poisha by hand.
export function splitAmount(total, people, seed = 0) {
  const unit = total % 100 === 0 ? 100 : 1;
  const units = total / unit;
  const weightSum = people.reduce((sum, p) => sum + p.weight, 0);
  const rows = people.map((p, i) => {
    const exactTop = units * p.weight;             // numerator, stays an integer
    return {
      memberId: p.memberId,
      units: Math.floor(exactTop / weightSum),
      left: exactTop % weightSum,
      turn: (i - (seed % people.length) + people.length) % people.length,
    };
  });
  let extra = units - rows.reduce((sum, r) => sum + r.units, 0);
  // Biggest leftover first. `turn` changes who gets the extra taka each time.
  const order = [...rows].sort((a, b) => b.left - a.left || a.turn - b.turn);
  for (let i = 0; i < extra; i++) order[i].units += 1;
  return rows.map((r) => ({ memberId: r.memberId, amount: r.units * unit }));
}
