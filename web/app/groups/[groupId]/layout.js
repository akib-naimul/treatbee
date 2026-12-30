// The pages of a group have no private data in them: the browser loads that from our API. So the
// server builds each page only once and keeps it. Then Next.js can load a page before the tap, and
// it opens at once. We do not know the groups when we build the app, so we give one example. Without
// an example, Next.js does not load these pages before the tap.
export function generateStaticParams() {
  return [{ groupId: "example" }];
}

export default function GroupLayout({ children }) {
  return children;
}
