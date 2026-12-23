import type { Metadata } from "next";
import { Inter } from "next/font/google";

import "./plotwise.css";

// Inter is downloaded once at build time and served from your own site (no Google call from the browser).
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const metadata: Metadata = {
  title: "Plotwise",
  description: "From plot to plan, in minutes.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
