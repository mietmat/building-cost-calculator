import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kalkulator kosztów budowy i energii",
  description: "Wgraj PDF projektu domu i policz koszt budowy, zapotrzebowanie na energię i koszty eksploatacji.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pl">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
