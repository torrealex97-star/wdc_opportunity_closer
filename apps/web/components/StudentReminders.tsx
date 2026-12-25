'use client';
import EmailSwitch from './EmailSwitch';

// Recordatorios de práctica: también se retiran desde el enlace firmado de cualquier recordatorio.
export default function StudentReminders({ onLost }: { onLost: () => void }) {
  return <EmailSwitch testId="student-reminders" title="Recordatorios para practicar" label="Quiero recibir recordatorios de práctica en mi email de acceso." path="/api/student/reminders" method="POST" field="enabled" onLost={onLost}>
    {() => <p>Te escribimos cuando lleves unos días sin entrar. Cada correo trae un enlace para darte de baja sin iniciar sesión.</p>}
  </EmailSwitch>;
}
