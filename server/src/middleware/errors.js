// No route matched.
function notFound(req, res) {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "This address does not exist." } });
}

// Something went wrong. Express knows this is an error handler because it has 4 inputs.
function handleError(error, req, res, next) {
  // Part of the answer was already sent, so let Express close the connection.
  if (res.headersSent) return next(error);

  // express.json() gives this type when it cannot read the JSON.
  if (error.type === "entity.parse.failed") {
    return res.status(400).json({
      error: { code: "BAD_REQUEST", message: "We could not read this request." },
    });
  }

  console.error(error); // details are only for us, on the server
  res.status(500).json({
    error: { code: "SERVER_ERROR", message: "Something went wrong. Please try again." },
  });
}

module.exports = { notFound, handleError };
