# Architecture

Treatbee has two programs. `web/` is a Next.js app on Vercel. `server/` is an Express API on Render, with a MongoDB Atlas database.

## The way of a request

1. The browser calls `/api/...` on the web app. [web/proxy.js](../web/proxy.js) passes it to Express, and adds a secret and the address of the visitor.
2. Express checks the secret (on the live site) and, for every change, that the request came from our own website.
3. `requireUser` finds the user with the session cookie. `requireMember` checks that this user is in the group. If not, the answer is always "not found", so nobody can find out which groups exist.
4. A controller checks the input with Zod. A service applies the rules and saves the data.

## Data model

```mermaid
erDiagram
    USER |o--o{ MEMBER : "can be"
    USER ||--o{ SESSION : has
    GROUP ||--|{ MEMBER : has
    GROUP ||--o{ EXPENSE : has
    GROUP ||--o{ SETTLEMENT : has
    GROUP ||--|{ ACTIVITY : has
    MEMBER }|--o{ EXPENSE : "pays or shares"
    MEMBER }|--o{ SETTLEMENT : "pays or gets"
    MEMBER ||--o{ ACTIVITY : does

    USER {
        string name
        string email "unique"
        string googleId "only with Google"
    }
    GROUP {
        string name
        ObjectId ownerMemberId
        string inviteToken "unique"
        string status "active or closed"
        number version "goes up on every change"
    }
    MEMBER {
        string name "unique for active members"
        ObjectId userId "null: not joined"
        string status "active, left or merged"
        ObjectId mergedInto
    }
    EXPENSE {
        string title
        string date
        number amount "poisha"
        array payers "memberId, amount"
        string splitType "equal, shares, exact, treat"
        array splits "memberId, amount, weight"
        number version
        string requestId
        date deletedAt
    }
    SETTLEMENT {
        ObjectId from
        ObjectId to
        number amount "poisha"
        string method
        string status
        string requestId
    }
    ACTIVITY {
        string type
        ObjectId targetId
        mixed before
        mixed after
    }
    SESSION {
        string tokenHash "unique"
        date expiresAt
    }
```

A settlement is a payment between two people. Two more collections belong to no group: `LoginCode` (one document for each email) and `RateLimit` (counters). MongoDB deletes old sessions, codes and counters by itself.

## Joining with an invite link

```mermaid
sequenceDiagram
    actor F as Friend
    participant W as Web app
    participant A as API
    F->>W: opens /join/TOKEN
    W->>A: GET /api/join/TOKEN
    A-->>W: group name and the names in it, no bills
    F->>W: picks a name, or types a new one
    W->>A: POST /api/join/TOKEN
    opt Not signed in
        A-->>W: 401
        W->>W: keeps the choice in this browser tab
        F->>W: signs in with Google or an email code
        W->>A: POST /api/join/TOKEN with the same choice
    end
    alt The name is still free
        A-->>W: the id of the group
        W-->>F: opens the group with all old bills
    else Somebody else was faster
        A-->>W: 409 NAME_JUST_TAKEN
        W-->>F: shows the new list
    end
```

Taking a name is one step in the database: set `userId` only where it is still `null`. So two friends can never get the same name.

## The life of a payment

```mermaid
stateDiagram-v2
    [*] --> pending: the payer or the owner records it
    [*] --> confirmed: the receiver records it
    pending --> confirmed: the receiver says yes
    pending --> rejected: the receiver says no
    pending --> cancelled: the payer or the recorder takes it back
    confirmed --> cancelled: the receiver takes it back
    rejected --> [*]
    cancelled --> [*]
```

`pending` and `confirmed` count in the balance. `rejected` and `cancelled` do not. In a closed group, or if one of the two people has left, the status cannot change. Merging the two people of a payment cancels it if it counts.

## Main decisions

| Decision | Reason | Cost |
|---|---|---|
| Bills and payments point to a person in the group, not to an account | You can add friends before they join. Joining only connects an account to the name. | One friend can be in a group twice. So we need "merge" and "disconnect". |
| Balances are calculated and never saved | They always fit the bills and payments. There is no second number that can be wrong. | Opening a group reads all its bills and payments. |
| Money is stored in whole poisha | No rounding mistakes of decimal numbers. | Somebody must get the rest of a split. The web app shows the shares while you type, so the split code exists twice. Tests compare both. |
| Every change in a group first adds 1 to its `version`, in a transaction | Two changes at the same moment cannot mix. MongoDB runs one of them again with the new data. | Changes in one group wait for each other. MongoDB must be a replica set. |
| The browser gives each new bill and payment a `requestId` | A double tap or a second try after a lost answer never saves it twice. | One more unique index, and a special answer if the second try has other data. |
| The person who got the money confirms a payment | The person who should get the money has the last word. | A wrong payment counts until the receiver says no. |
| People who leave, and deleted bills, stay in the database | Old bills and the history stay right. A bill can be restored for 30 days. | Every query must think about `status` and `deletedAt`. Bills, payments and names are only erased together with the whole group. |
| Payers and shares are saved inside the bill | One bill is one document, so it is never half saved. | MongoDB does not check that a person exists. Our code does. |
| The API is behind the web app | The sign-in cookie belongs to one site. Only the web app knows the secret. | Every request has one more step. |
| The page asks for new data every 20 seconds | It is simple and needs no open connection. It stops when nobody touches the page for 2 minutes. | A change of a friend can arrive up to 20 seconds late. |
| No passwords: Google or an email code | There is no password to lose or to steal. We save only hashes of codes and session tokens. | Email codes depend on an email service. We stop at 90 emails in one day. |
