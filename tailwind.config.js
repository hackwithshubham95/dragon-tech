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
        maha: {
          saffron: "#FF9933",
          navy: "#0A2540",
          blue: "#1E40AF",
          green: "#138808",
          dark: "#0F172A",
          light: "#F8FAFC",
          card: "#FFFFFF",
          border: "#E2E8F0",
        },
        civic: {
          green: "#16A34A",
          yellow: "#CA8A04",
          red: "#DC2626",
          purple: "#7C3AED",
          blue: "#2563EB",
        }
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};

