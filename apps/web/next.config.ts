import type { NextConfig } from 'next';

// Cabeceras de seguridad para todo el sitio. Sin CSP estricta: Next inyecta scripts en línea y exigiría nonces.
const headers = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // `microphone=(self)`: con `()` la política bloquea también el origen propio y la Web Speech API
  // (dictado de la sala de práctica) falla con `not-allowed` antes de pedir permiso. Cámara, ubicación
  // y pagos siguen desactivados para todos.
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(), payment=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  // Permite aislar el servidor de las pruebas E2E (`.next-e2e`) del `next dev` del operador sin
  // compartir caché de compilación. En un despliegue normal no se define y queda `.next`.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  async headers() { return [{ source: '/:path*', headers }]; },
};
export default config;
