// A rule of the app was broken, like "this name is taken". The user may see the
// message. Throwing it inside a transaction also undoes the transaction.
class RuleError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

module.exports = RuleError;
