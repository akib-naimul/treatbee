export const metadata = { title: "Privacy | Treatbee" };

// One heading with its text below.
function Section({ title, children }) {
  return (
    <section className="mt-8">
      <h2 className="font-display text-2xl font-bold">{title}</h2>
      <div className="mt-2 space-y-3">{children}</div>
    </section>
  );
}

// Keep this page true. When the app starts to save something new, change it here too.
export default function PrivacyPage() {
  return (
    <main className="page">
      <h1 className="page-title">Privacy</h1>
      <p className="mt-2">Last updated: 1 January 2027</p>

      <Section title="What we keep">
        <p>Your name and your email.</p>
        <p>If you use Google, also the link to your photo and your Google account id.</p>
        <p>
          The names of your groups, the names you type for other people, the bills, the payments,
          and a history of what happened in each group. For each bill we keep the title, the amount, the
          date, the note, who paid and each person&apos;s share. Only people in a group can see all
          of it.
        </p>
        <p>
          For each payment you record, we keep who paid whom, the amount, how it was paid, the day,
          the note, who recorded it and who confirmed it. We keep it also after someone takes it
          back or rejects it.
        </p>
        <p>
          When someone changes a bill, we keep the old and the new values, who changed it and when.
          A deleted bill is hidden, not erased. It can be restored for 30 days, and we keep it after
          that too, as long as the group is there.
        </p>
        <p>
          The history also says who made, renamed, closed or opened the group, who added, renamed,
          disconnected, removed or brought back a person, who merged two people, who joined, left or
          came back, who takes care of the group, who made a new invite link, and when. Everybody in the group can read it
          on the page &quot;Activity&quot;.
        </p>
        <p>
          If you leave a group, or somebody removes you, you cannot see it any more. Your name stays
          in its old bills and its history, because the numbers of the others need it. We also
          remember that it was you, so you can come back with the invite link.
        </p>
        <p>
          If one person is in a group twice, the person who takes care of the group can merge the two
          names. Then all bills and payments, and the account if there is one, move to the name that
          stays. The other name stays in the history.
        </p>
        <p>
          A closed group stays here, and the people in it can still read it. The person who takes
          care of a group can also delete it, if nobody else has joined. Then we erase the group
          with the names in it, its bills, its payments and its history.
        </p>
        <p>
          Anyone with a group&apos;s invite link can see the name of the group, the names in it, who
          started it and who has joined. They cannot see the bills or the payments.
        </p>
      </Section>

      <Section title="Why we keep it">
        <p>
          To sign you in, to show each group with its bills and payments to the people in it, and to
          help friends with the invite link find their name.
        </p>
      </Section>

      <Section title="Cookies">
        <p>We use only two cookies:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>One keeps you signed in for up to 30 days.</li>
          <li>One is used during Google sign-in, for up to 10 minutes.</li>
        </ul>
        <p>We have no ads and no tracking cookies.</p>
      </Section>

      <Section title="Sign-in codes">
        <p>
          We never save your code as plain text. We delete the record of a code about 1 hour after
          the last one you asked for.
        </p>
        <p>We keep your email in this browser tab for up to 10 minutes while you sign in.</p>
      </Section>

      <Section title="Stopping abuse">
        <p>
          We count how often one internet address asks for a code, tries a code, opens an invite link
          or joins a group. This stops programs that do it thousands of times.
        </p>
        <p>
          We do not save the address itself, only a scrambled form of it. We delete it after about 1
          hour at most.
        </p>
      </Section>

      <Section title="Joining a group">
        <p>
          We keep the name you picked in this browser tab for up to 30 minutes while you join.
        </p>
      </Section>

      <Section title="Unsaved bills">
        <p>
          A bill that you have not saved yet stays on this phone for up to 7 days, so a weak
          connection does not lose it. We remove it when you save the bill, leave or delete the group,
          or sign out. If it is older than 7 days, we remove it the next time you open your groups.
        </p>
      </Section>

      <Section title="What is new for you">
        <p>
          To mark what is new, this phone keeps when you last opened &quot;Activity&quot;: the time
          of the newest line you saw there. It keeps only this time, no names and no amounts. We
          remove it when you sign out.
        </p>
      </Section>

      <Section title="Companies that help us">
        <p>These companies help us run Treatbee:</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>Vercel: the website</li>
          <li>Render: the server</li>
          <li>MongoDB Atlas: the database</li>
          <li>Resend: the emails</li>
          <li>Google: sign-in with Google</li>
        </ul>
        <p>The server and the database are in Singapore.</p>
      </Section>

      <Section title="What we never do">
        <p>We do not sell your data.</p>
        <p>We never ask for a bKash PIN, a card number or an OTP from your bank.</p>
      </Section>

      <Section title="See or delete your data">
        <p>
          You can ask to see or delete your data. If someone added your name to a group and you want
          it removed, tell us too.
        </p>
        <p>Send an email to:</p>
        <a href="mailto:akibnaimul2000@gmail.com" className="text-link wrap-anywhere">
          akibnaimul2000@gmail.com
        </a>
      </Section>
    </main>
  );
}
