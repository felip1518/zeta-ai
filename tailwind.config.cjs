/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./src/renderer/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        base: "#080b12",
        panel: "#0f1420",
        card: "#151b28",
        line: "#263043",
        accent: "#ff8a3d"
      },
      boxShadow: {
        soft: "0 18px 70px rgba(0,0,0,0.35)"
      }
    }
  },
  plugins: []
};
