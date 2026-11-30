import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SNOW 튜터랩",
  description: "과제 문제를 넣으면 학생에게 정답 대신 한 단계씩 질문하는 SNOWCHAT 과목 튜터를 만들어 줍니다",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
