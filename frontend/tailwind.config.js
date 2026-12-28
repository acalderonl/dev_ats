/** @type {import('tailwindcss').Config} */

// Paleta de la Academia Naval Almirante Illingworth, tomada de los colores reales de
// anai.edu.ec (no estimados de una captura):
//
//   #0064b4  azul institucional, el dominante del sitio  -> brand-600
//   #003462  azul oscuro de las franjas                  -> brand-900
//   #1ea7fd  celeste de los acentos                      -> brand-400
//   #aad6ff  azul claro de los botones                   -> brand-200
//   #ebf5ff  fondo muy claro                             -> brand-50
//   #20395f  azul del escudo (del propio SVG)            -> escudo
//
// El azul institucional se coloca en el 600 a propósito: toda la interfaz ya usaba
// `brand-600` para botones y acentos, así que la aplicación entera queda con el color
// de la institución sin tocar cada clase una por una.

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#ebf5ff',
          100: '#d6e9ff',
          200: '#aad6ff',
          300: '#7cc3fe',
          400: '#1ea7fd',
          500: '#0d85d6',
          600: '#0064b4',
          700: '#00529b',
          800: '#004480',
          900: '#003462',
          950: '#002241',
        },
        escudo: '#20395f',
      },
      keyframes: {
        // Sube desde donde está el botón y crece: da la sensación de que el panel
        // sale del propio botón en vez de aparecer de la nada.
        desplegarArriba: {
          '0%': { opacity: '0', transform: 'translateY(8px)', maxHeight: '0' },
          '100%': { opacity: '1', transform: 'translateY(0)', maxHeight: '28rem' },
        },
        // Entrada de la landing pública: cada tarjeta/bloque sube un poco mientras
        // aparece, en vez de aparecer de golpe.
        apareceArriba: {
          '0%': { opacity: '0', transform: 'translateY(18px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        // Las formas decorativas del encabezado de la landing: deriva lenta, no un
        // rebote — es fondo, no debe competir por la atención.
        flotar: {
          '0%, 100%': { transform: 'translate(0, 0)' },
          '50%': { transform: 'translate(0, -18px)' },
        },
        // El veredicto del certificado de título (`ValidadorDeTitulo`).
        escanear: {
          '0%, 100%': { transform: 'translateY(4px)' },
          '50%': { transform: 'translateY(58px)' },
        },
        sello: {
          '0%': { transform: 'scale(0.6)', opacity: '0' },
          '60%': { transform: 'scale(1.12)', opacity: '1' },
          '100%': { transform: 'scale(1)' },
        },
        sacudir: {
          '0%, 100%': { transform: 'translateX(0)' },
          '20%, 60%': { transform: 'translateX(-6px)' },
          '40%, 80%': { transform: 'translateX(6px)' },
        },
      },
      animation: {
        'desplegar-arriba': 'desplegarArriba 220ms ease-out',
        'aparece-arriba': 'apareceArriba 600ms ease-out both',
        escanear: 'escanear 1.6s ease-in-out infinite',
        sello: 'sello 500ms ease-out both',
        sacudir: 'sacudir 450ms ease-in-out 700ms both',
        flotar: 'flotar 9s ease-in-out infinite',
        'flotar-lento': 'flotar 13s ease-in-out infinite',
      },
    },
  },
  plugins: [],
}
