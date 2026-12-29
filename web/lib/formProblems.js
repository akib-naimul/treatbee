// What can be wrong in a field. The bill form and the payment form use the same checks.
// Every function gives back a message, or "" if the field is fine.
import { MAX_AMOUNT, formatTaka, parseTaka } from "@/lib/money";

export const WRONG_NUMBER = "Please enter a number, like 1250 or 10.50.";

export function amountProblem(text) {
  if (text.trim() === "") return "Please enter the amount.";
  const amount = parseTaka(text);
  if (amount === null) return WRONG_NUMBER;
  if (amount === 0) return "The amount must be more than 0.";
  if (amount > MAX_AMOUNT) return `The amount can be at most ${formatTaka(MAX_AMOUNT)}.`;
  return "";
}

export const dateProblem = (date) => (date === "" ? "Please choose a date." : "");
