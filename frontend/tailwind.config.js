/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Noto Sans Devanagari', 'Arial', 'sans-serif'],
        serif: ['Merriweather', 'Georgia', 'serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        // Classic Indian Government Portal palette (mapped to semantic ops tokens for full-app consistency)
        gov: {
          navy: '#0b3d6d',
          navyDark: '#072a4b',
          navyLight: '#14538e',
          saffron: '#ff9933',
          saffronDark: '#d97706',
          green: '#138808',
          cream: '#fff8ec',
          strip: '#e8eef5',
        },
        ops: {
          bg: '#f2f5f9',
          surface: '#ffffff',
          card: '#f8fafc',
          elevated: '#ebf1f7',
          border: '#cbd5e1',
          borderStrong: '#94a3b8',
          muted: '#475569',
          text: '#0f172a',
        },
        risk: {
          safe: '#138808',
          moderate: '#b45309',
          high: '#c2410c',
          critical: '#b91c1c',
          info: '#0b3d6d',
        },
      },
    },
  },
  plugins: [],
}
