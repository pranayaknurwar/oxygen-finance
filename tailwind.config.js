/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './public/**/*.html',
    './public/js/**/*.js'
  ],
  theme: {
    extend: {
      colors: {
        emerald: {
          50: '#ecfdf5',
          100: '#d1fae5',
          200: '#a7f3d0',
          300: '#6ee7b7',
          400: '#34d399',
          500: '#10b981',
          600: '#059669',
          700: '#047857',
          800: '#065f46',
          900: '#064e3b',
          950: '#022c22'
        },
        navy: {
          950: '#060a14',
          900: '#0b1120',
          850: '#0f172a',
          800: '#131d33',
          700: '#1e293b',
          600: '#334155'
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif']
      },
      boxShadow: {
        'glow': '0 0 24px -6px rgba(16, 185, 129, 0.35)',
        'card': '0 4px 20px -4px rgba(2, 6, 23, 0.25)',
        'card-light': '0 4px 20px -4px rgba(15, 23, 42, 0.08)'
      }
    }
  },
  plugins: []
};
