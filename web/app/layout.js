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

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${anek.variable} ${inter.variable}`}>
      <body className="bg-ground font-body text-ink antialiased">{children}</body>
    </html>
  );
}