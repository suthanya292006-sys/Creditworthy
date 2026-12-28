/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        navy: '#10243a',
        teal: '#159b91',
        mist: '#f5f8fc'
      },
      fontFamily: {
        sans: ['DM Sans', 'sans-serif'],
        display: ['Manrope', 'sans-serif']
      },
      boxShadow: {
        card: '0 10px 35px rgba(27, 50, 77, .055)'
      }
    }
  },
  plugins: []
}
