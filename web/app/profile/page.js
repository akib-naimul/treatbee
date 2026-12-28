import Profile from "@/components/Profile";

export const metadata = {
  title: "Your profile | Treatbee",
  robots: { index: false, follow: false }, // search engines must not show this page
};

export default function ProfilePage() {
  return <Profile />;
}
