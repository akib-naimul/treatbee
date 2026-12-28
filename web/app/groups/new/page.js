import NewGroup from "@/components/NewGroup";

export const metadata = {
  title: "New group | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default function NewGroupPage() {
  return <NewGroup />;
}
