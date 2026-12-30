import PickGroup from "@/components/PickGroup";

export const metadata = {
  title: "Which group? | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default function PickGroupPage() {
  return <PickGroup />;
}
