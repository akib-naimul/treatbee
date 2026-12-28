// Send the sign-in code. Throws an error if the email could not be sent.
async function sendCodeEmail(email, code) {
  const { RESEND_API_KEY, EMAIL_FROM, NODE_ENV } = process.env;

  // On our own computer we can work without Resend. Never print a code in production.
  if (!RESEND_API_KEY && NODE_ENV !== "production") {
    console.log(`Sign-in code for ${email}: ${code}`);
    return;
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: email,
      subject: `${code} is your Treatbee code`,
      text: [
        "Hi!",
        `Your Treatbee code is ${code}. It works for 10 minutes.`,
        "If you did not ask for this code, you can ignore this email.",
      ].join("\n\n"),
    }),
    signal: AbortSignal.timeout(10000), // stop waiting after 10 seconds
  });

  // Only the status goes in the error, so a code can never get into the logs.
  if (!res.ok) throw new Error(`Resend answered with status ${res.status}`);
}

module.exports = { sendCodeEmail };
