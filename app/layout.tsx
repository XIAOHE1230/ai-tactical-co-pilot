import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'AI 战术协同副官 | AI Tactical Co-Pilot',
  description: '网易游戏交互设计笔试演示 —— AI 如何重构游戏局内战术协同体验',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh">
      <body className="bg-[#080c14] overflow-hidden">{children}</body>
    </html>
  )
}
