/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        paper: "var(--color-paper)",
        "paper-2": "var(--color-paper-2)",
        surface: "var(--color-surface)",
        ink: "var(--color-ink)",
        muted: "var(--color-muted)",
        line: "var(--color-line)",
        brand: {
          DEFAULT: "var(--color-brand)",
          600: "var(--color-brand-600)",
          400: "var(--color-brand-400)",
          50: "var(--color-brand-50)",
        },
        accent: {
          DEFAULT: "var(--color-accent)",
          600: "var(--color-accent-600)",
          50: "var(--color-accent-50)",
        },
        danger: {
          DEFAULT: "var(--color-danger)",
          50: "var(--color-danger-50)",
        },
        ok: {
          DEFAULT: "var(--color-ok)",
          50: "var(--color-ok-50)",
        },
        night: {
          DEFAULT: "var(--color-night)",
          2: "var(--color-night-2)",
          3: "var(--color-night-3)",
        },
        maha: {
          saffron: "#EA580C",
          navy: "#0F172A",
          blue: "#1E40AF",
          green: "#059669",
          dark: "#0F172A",
          light: "#F8FAFC",
          card: "#FFFFFF",
          border: "#E2E8F0",
        },
      },
      fontFamily: {
        display: ["var(--font-display)"],
        sans: ["var(--font-sans)"],
        mono: ['"IBM Plex Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
    },
  },
  plugins: [],
};
