/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.js'],
    theme: {
        extend: {
            fontFamily: {
                sans: ['Inter', 'sans-serif'],
                serif: ['Lora', 'serif'],
            },
            colors: {
                parchment: {
                    50: 'rgb(var(--c-surface-50) / <alpha-value>)',
                    100: 'rgb(var(--c-surface-100) / <alpha-value>)',
                    200: 'rgb(var(--c-surface-200) / <alpha-value>)',
                    300: 'rgb(var(--c-surface-300) / <alpha-value>)',
                    800: 'rgb(var(--c-ink-800) / <alpha-value>)',
                    900: 'rgb(var(--c-ink-900) / <alpha-value>)',
                },
                wood: {
                    600: 'rgb(var(--c-accent-600) / <alpha-value>)',
                    700: 'rgb(var(--c-accent-700) / <alpha-value>)',
                    800: 'rgb(var(--c-accent-800) / <alpha-value>)',
                }
            }
        }
    }
};
