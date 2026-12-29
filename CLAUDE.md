# Treatbee

A phone-first web app for friends to record shared costs and see who owes whom.

- `web/`: Next.js (App Router), Tailwind. Deployed on Vercel.
- `server/`: Express, MongoDB with Mongoose. Deployed on Render.
- The browser calls `/api/*` on the web app. Next.js passes it to Express.

## Rules

- JavaScript only. No TypeScript.
- Write simple code with short comments. The owner must be able to explain every line.
- Do only the task asked. Do not change other files.
- Do not add a library without asking first and giving the reason.
- Never run `git commit` or `git push`. The owner does this.
- Never open or print `.env` files.
- The terminal is Windows PowerShell. Do not chain commands with `&&`.
- Store money as whole poisha (1 taka = 100 poisha). Never use decimals.
- Design: white background, ink text, no grey text. Use the colours in `web/app/globals.css`.
- Every new page must work at 320, 390, 768, 1024, 1366 and 1920px, and on a phone on its side.
- Explain changes in simple, plain English.