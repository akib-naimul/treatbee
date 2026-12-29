import { Anek_Bangla, Inter } from "next/font/google";
import "./globals.css";

// Headings and numbers. The "bengali" part has the taka sign.
const anek = Anek_Bangla({
  subsets: ["latin", "bengali"],
  variable: "--font-anek",
});

// Normal text.
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

export const metadata = {
  title: "Treatbee",
  description: "Split bills with friends.",
};

// "cover" lets a page use the whole screen of a phone, also next to the notch. Without it, the
// browser says that the notch and the home bar are 0 wide (env(safe-area-inset-...) in globals.css).
export const viewport = { viewportFit: "cover" };

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${anek.variable} ${inter.variable}`}>
      <body className="bg-ground font-body text-ink antialiased">{children}</body>
    </html>
  );
}