import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";
import "@fontsource/open-runde/400.css";
import "@fontsource/open-runde/500.css";
import "@fontsource/open-runde/600.css";
import "@fontsource/open-runde/700.css";
import "./globals.css";

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "mcpX | Browser Automation for AI agents",
  description:
    "Connect AI apps to your browser to automate tests and tasks with Browser MCPX.",
  metadataBase: new URL("https://mcpx.rudrx.cloud"),
  openGraph: {
    title: "Browser MCPX",
    description:
      "Connect AI apps to your browser to automate tests and tasks with Browser MCPX.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${geistMono.variable} antialiased`}>{children}</body>
    </html>
  );
}
