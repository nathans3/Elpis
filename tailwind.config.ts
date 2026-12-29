import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/features/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eef6f3",
          100: "#d5ebe3",
          200: "#add7c8",
          300: "#7bbba6",
          400: "#4d987f",
          500: "#2f7a63",
          600: "#1f5f4d",
          700: "#184c3e",
          800: "#163e34",
          900: "#13332c",
        },
        ink: {
          DEFAULT: "#141414",
          soft: "#4a4a47",
          faint: "#86857f",
        },
        paper: {
          DEFAULT: "#f6f6f3",
          raised: "#ffffff",
        },
        night: {
          DEFAULT: "#07090a",
          800: "#0d1112",
          700: "#141a1b",
          600: "#1c2426",
        },
        glow: "#34d399",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        serif: ["var(--font-serif)", "Georgia", "serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
        // The petition letter (preview matches the exported PDF/DOCX).
        letter: ["var(--font-letter)", "Georgia", "serif"],
        "letter-display": ["var(--font-letter-display)", "var(--font-letter)", "Georgia", "serif"],
      },
      letterSpacing: {
        tightest: "-0.035em",
      },
      // Text people read is 15px or more; nothing under 13px.
      fontSize: {
        xs: ["13px", { lineHeight: "18px" }],
        sm: ["15px", { lineHeight: "22px" }],
      },
      // Text weights are 400 and 500 only (the letter preview keeps real bold).
      fontWeight: {
        semibold: "500",
      },
      boxShadow: {
        card: "0 1px 0 rgba(255,255,255,0.8) inset, 0 1px 2px rgba(21,20,19,0.04), 0 12px 32px -12px rgba(19,51,44,0.14)",
        lift: "0 1px 0 rgba(255,255,255,0.8) inset, 0 24px 48px -16px rgba(19,51,44,0.22)",
        "lift-lg": "0 40px 80px -24px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.06)",
        glow: "0 0 0 1px rgba(52,211,153,0.35), 0 0 24px rgba(52,211,153,0.35)",
      },
      keyframes: {
        scan: {
          "0%": { top: "0%", opacity: "0" },
          "8%": { opacity: "1" },
          "92%": { opacity: "1" },
          "100%": { top: "100%", opacity: "0" },
        },
        float: {
          "0%,100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-8px)" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
      },
      animation: {
        scan: "scan 2.2s cubic-bezier(0.65,0,0.35,1) forwards",
        float: "float 6s ease-in-out infinite",
        shimmer: "shimmer 2.5s linear infinite",
      },
    },
  },
  plugins: [],
};

export default config;
