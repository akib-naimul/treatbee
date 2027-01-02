# Treatbee

A phone-first web app for friends to record shared costs and see who owes whom.

Live site: https://treatbee.vercel.app

[![CI](https://github.com/akib-naimul/treatbee/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/akib-naimul/treatbee/actions/workflows/ci.yml)

<p>
  <img src="docs/images/group.png" width="32%" alt="The page of a group: what you get back, and who gets and owes money">
  <img src="docs/images/add-expense.png" width="32%" alt="Adding an expense: the amount, who paid, and how to split it">
  <img src="docs/images/settle-up.png" width="32%" alt="Settle up: a short list of who pays whom">
</p>

The names and numbers in the pictures are made up.

## What it does

- Make a group by typing names. Friends can join later with an invite link or a QR code.
- Add a bill with one or more payers. Split it equally, by shares or with exact amounts, or mark it as a treat.
- See who gets money back, who owes money, and where every number comes from.
- Get a short list of payments that brings everybody to 0.
- Record a payment. The person who got the money confirms it. Treatbee itself never moves money.
- Edit, delete and restore bills. The history shows who changed what.
- Keep an unsaved bill on the phone when the connection is weak.

All amounts are in Bangladeshi taka.

## Tech stack

| Part | What we use |
|---|---|
| Web app | Next.js (App Router), React, Tailwind CSS |
| API | Node.js, Express, Zod |
| Database | MongoDB with Mongoose |
| Sign-in | Google, or a 6-digit code by email (Resend) |
| Tests | Node.js test runner, mongodb-memory-server |
| Hosting | Vercel, Render, MongoDB Atlas |

Everything is written in JavaScript.

## How it works

```mermaid
flowchart LR
    B[Browser] -- "pages and /api" --> N[Next.js on Vercel]
    N -- "/api" --> E[Express on Render]
    E --> M[(MongoDB Atlas)]
```

The browser only talks to the Next.js site. Next.js passes every `/api` request to Express. So the sign-in cookie belongs to one site.

More about the data model and the main decisions: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Interesting problems

- **People without an account.** A bill points to a person in the group, not to an account. So you can add friends by name today, and their old bills are already there when they join.
- **Balances that cannot get old.** Balances are never saved. The server calculates them from the bills and payments for every answer, and gives an error if they do not add up to 0.
- **Splitting without losing a poisha.** All money is stored in whole poisha (1 taka is 100 poisha). When an equal split leaves a small rest, another person gets it with each new bill.
- **Two sides to a payment.** A payment counts at once, so nobody is asked to pay twice. Only the person who got the money can confirm or reject it.
- **Merging two people.** Sometimes a friend joins as a new person, but the name was already on the list. Merging moves all bills and payments to one name in one transaction, and nobody else's balance changes.

## Run it on your computer

You need [Node.js](https://nodejs.org) 24 and a MongoDB database. The app uses transactions, so the database must be a replica set. A free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster is one.

1. Get the code.

   ```
   git clone https://github.com/akib-naimul/treatbee.git
   cd treatbee
   ```

2. Install the server and make your settings file.

   ```
   cd server
   npm ci
   cp .env.example .env
   ```

3. Open `server/.env`. Fill in `MONGODB_URI` and `CODE_SECRET`. The other values can stay as they are.

4. Start the server. It runs on port 4000.

   ```
   npm run dev
   ```

5. Open a second terminal in the `treatbee` folder. Start the web app.

   ```
   cd web
   npm ci
   npm run dev
   ```

6. Open http://localhost:3000 and sign in with any email address. No email is sent. The code is in the terminal of the server.

### Environment variables

These are in `server/.env`. The file [server/.env.example](server/.env.example) has an example for each one.

| Name | What it is | On your computer |
|---|---|---|
| `PORT` | The port of the server | 4000 |
| `MONGODB_URI` | The address of the database | Needed |
| `WEB_URL` | The address of the web app. Changes from other websites are blocked. | http://localhost:3000 |
| `CODE_SECRET` | A long random text. It protects the sign-in codes in the database. | Needed |
| `PROXY_SECRET` | The web app shows it to the server. On the live site, the server accepts only requests that have it. | Not needed |
| `RESEND_API_KEY` | The key of Resend, which sends the emails | Empty: the code is in the terminal |
| `EMAIL_FROM` | The sender of the emails | Not needed |
| `GOOGLE_CLIENT_ID` | For Google sign-in | Empty: only the email code works |
| `GOOGLE_CLIENT_SECRET` | For Google sign-in | Empty: only the email code works |

The web app needs no settings on your computer. On the live site it has two: `API_URL` is the address of the server, and `PROXY_SECRET` is the same text as on the server.

## Tests

```
cd server
npm test
```

The tests start the real API with a temporary MongoDB in memory. They need no `.env` file. The first run downloads MongoDB.

They test:

- splitting, balances and the list of payments, also with random bills and groups
- that the web app and the server calculate the same numbers
- who may do what, and that nobody can read the group of somebody else
- sign-in, invite links and the limits for too many requests
- the same request sent twice, and two people who change something at the same moment

For the web app:

```
cd web
npm run lint
npm run build
```

CI runs all of this for every pull request and every push to `main`.

## Project structure

```
treatbee/
  web/              the Next.js app
    app/            pages
    components/     parts of the pages
    lib/            loading data, forms, texts and money
    proxy.js        passes /api to the server
  server/           the Express API
    src/
      routes/       the addresses
      middleware/   checks before a route runs
      controllers/  read the request, send the answer
      services/     the rules of the app
      models/       the data in MongoDB
      lib/          small helpers, and the money code
    test/
  docs/             architecture and pictures
```

## Good to know

- The server runs on a free plan and sleeps when nobody uses it. The first visit can take about a minute.
- Email codes do not reach everybody yet. Please use Google sign-in on the live site.
