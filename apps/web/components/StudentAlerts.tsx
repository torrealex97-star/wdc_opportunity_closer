'use client';
import EmailSwitch from './EmailSwitch';

// Avisos rápidos por email: permiso propio, separado del perfil y revocable. Lo que se acepta es el texto que se muestra aquí
// (lib/legal.ts → ALERTS_CONSENT_TEXT, borrador pendiente de revisión legal), siempre a la vista junto al interruptor.
export default function StudentAlerts({ onLost }: { onLost: () => void }) {
  return <EmailSwitch testId="student-alerts" title="Ofertas nuevas para ti" label="Quiero recibir estos avisos en mi email de acceso." path="/api/student/alerts" method="PUT" field="opt_in" onLost={onLost}>
    {data => <><ul>{data.consent_text?.map(line => <li key={line}>{line}</li>)}</ul><p><em>(Texto provisional, pendiente de revisión legal.)</em></p></>}
  </EmailSwitch>;
}
