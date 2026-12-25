// Registro de actividad de la alumna desde el navegador. Nunca lanza ni bloquea la pantalla: sin sesión (la vista de
// oportunidades puede estar abierta) o sin tabla, el ejercicio se hace igual y simplemente no queda en su progreso.
export type ActivityBody =
  | { kind: 'training_review'; ref: string; detail: { met: number; total: number; missed?: string[]; lesson?: string } }
  | { kind: 'training_exam'; ref: 'final'; detail: { answers: Record<string, string> } }
  | { kind: 'practice'; ref: string; score: number; detail?: { axes?: Record<string, number>; difficulty?: string; mode?: 'texto' | 'voz'; duration_s?: number } };

export async function logActivity(body: ActivityBody, retry = true): Promise<{ saved: boolean; status: number }> {
  try {
    const response = await fetch('/api/student/activity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    // Un corte momentáneo no debe borrar una práctica del progreso: se reintenta una vez.
    if (response.status < 500 || !retry) return { saved: response.ok, status: response.status };
  } catch { if (!retry) return { saved: false, status: 0 }; }
  await new Promise(resolve => setTimeout(resolve, 1500));
  return logActivity(body, false);
}
