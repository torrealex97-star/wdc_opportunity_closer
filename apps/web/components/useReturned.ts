import { useEffect, useRef } from 'react';
// Avisa cuando ella vuelve a esta pestaña después de salir a la web de la empresa. `armed` se activa al abrir el anuncio.
export function useReturned(armed: boolean, onReturn: () => void) {
  const call = useRef(onReturn); call.current = onReturn;
  useEffect(() => {
    if (!armed) return;
    let left = document.visibilityState === 'hidden';
    const check = () => { if (document.visibilityState === 'hidden') left = true; else if (left) { left = false; call.current(); } };
    const blur = () => { left = true; };
    document.addEventListener('visibilitychange', check); window.addEventListener('blur', blur); window.addEventListener('focus', check);
    return () => { document.removeEventListener('visibilitychange', check); window.removeEventListener('blur', blur); window.removeEventListener('focus', check); };
  }, [armed]);
}
