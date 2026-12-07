import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Briefing Studio — Personalized Daily Newsletter",
  description:
    "Configure a fact-checked daily markets, sector, and culture briefing delivered to your inbox on your schedule—passwordless sign-in, zero setup required.",
};

const THEME_INIT_SCRIPT = `
(function() {
  try {
    var saved = localStorage.getItem('briefing_studio_theme');
    if (saved === 'dark') {
      document.documentElement.classList.add('dark');
    } else if (saved === 'light') {
      document.documentElement.classList.remove('dark');
    }
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-white text-[#111111] dark:bg-[#0A0A0A] dark:text-[#FAFAFA] font-sans antialiased selection:bg-[#111111] selection:text-white dark:selection:bg-[#FAFAFA] dark:selection:text-[#0A0A0A] transition-colors">
        {children}
      </body>
    </html>
  );
}
