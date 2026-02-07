/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx}",
    "./components/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      boxShadow: {
        glow: "0 0 60px rgba(168, 85, 247, 0.35)",
      },
      backgroundImage: {
        "mesh-gradient":
          "radial-gradient(circle at 20% 20%, rgba(168, 85, 247, 0.18), transparent 36%), radial-gradient(circle at 80% 10%, rgba(59, 130, 246, 0.18), transparent 42%), radial-gradient(circle at 10% 90%, rgba(16, 185, 129, 0.2), transparent 40%)",
      },
    },
  },
  plugins: [],
};
