import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SNOW 튜터랩",
  description: "교수자의 수업 의도대로 동작하는 AI 튜터를 설계하고 검증하는 도구",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
