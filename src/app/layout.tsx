import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "FreeLLM Chat • GPT-OSS 120B",
  description: "Chat UI connected to your local FreeLLM gateway",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🤖</text></svg>" />
      </head>
      <body>{children}</body>
    </html>
  );
}
