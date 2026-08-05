/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          "'Segoe UI'",
          "Roboto",
          "'Helvetica Neue'",
          "Arial",
          "sans-serif",
        ],
        serif: [
          "'Cormorant Garamond'",
          "'Playfair Display'",
          "Georgia",
          "'Times New Roman'",
          "serif",
        ],
      },
    },
  },
  plugins: [],
};
