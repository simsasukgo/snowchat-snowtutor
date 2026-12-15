import type { Metadata } from "next";
import { Outfit } from "next/font/google";
import "./globals.css";

const outfit = Outfit({ subsets: ["latin"], weight: ["400", "800"], variable: "--font-outfit", display: "swap" });

export const metadata: Metadata = {
  title: "SNOWTUTOR",
  description: "과제 문제를 넣으면 학생에게 정답 대신 한 단계씩 질문하는 SNOWCHAT 과목 튜터를 만들어 줍니다",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={outfit.variable} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
