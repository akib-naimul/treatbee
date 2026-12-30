import Activity from "@/components/Activity";

export const metadata = {
  title: "Activity | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default function ActivityPage() {
  return <Activity />;
}
