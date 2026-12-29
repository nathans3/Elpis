import type { Metadata } from "next";
import { Hanken_Grotesk, IBM_Plex_Mono } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n/context";
import { getServerLocale } from "@/lib/i18n/server";

/*
 * Interface type: Hanken Grotesk (headlines at 500, tight; text 400/500)
 * and IBM Plex Mono for small labels and buttons. "font-serif" in the markup
 * is the headline style; the letter keeps its own faces below.
 */
const display = Hanken_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-serif",
  display: "swap",
});

/**
 * The petition letter's own typefaces: the same files the PDF and DOCX embed
 * (Crimson Text for text, Abril Fatface for pull quotes; both SIL OFL), so the
 * on-screen preview looks like the exported letter.
 */
const letter = localFont({
  src: [
    { path: "../../assets/fonts/CrimsonText-Regular.ttf", weight: "400", style: "normal" },
    { path: "../../assets/fonts/CrimsonText-Italic.ttf", weight: "400", style: "italic" },
    { path: "../../assets/fonts/CrimsonText-Bold.ttf", weight: "700", style: "normal" },
    { path: "../../assets/fonts/CrimsonText-BoldItalic.ttf", weight: "700", style: "italic" },
  ],
  variable: "--font-letter",
  display: "swap",
});

const letterDisplay = localFont({
  src: "../../assets/fonts/AbrilFatface-Regular.ttf",
  variable: "--font-letter-display",
  display: "swap",
});

const sans = Hanken_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-sans",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Elpis — EB-1A Petition Builder",
  description:
    "Self-service tool that helps researchers assemble an EB-1A immigration petition.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = getServerLocale();

  return (
    <html
      lang={locale}
      className={`${display.variable} ${sans.variable} ${mono.variable} ${letter.variable} ${letterDisplay.variable}`}
    >
      <body className="font-sans">
        <I18nProvider initialLocale={locale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
