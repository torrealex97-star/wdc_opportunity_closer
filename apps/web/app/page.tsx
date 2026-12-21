import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import StudentOpportunities from '../components/StudentOpportunities';
import { authenticateStudent, operatorPreview, studentLoginRequired } from '../lib/studentAuth';

export const dynamic = 'force-dynamic';
// Con CAREER_ENGINE_URL (Vercel/hosted) la alumna guarda en SU navegador
// (sin mutación del catálogo compartido — fix audit run-1 finding 2); el modo
// local de preview mantiene el marcador compartido del operador.
// Con STUDENT_LOGIN_REQUIRED=true la vista exige sesión de alumna (si no, redirige a /alumna).
// Un operador con sesión de panel entra en vista previa (misma pantalla, aviso visible, sin datos de alumnas).
export default async function Page() {
  if (studentLoginRequired()) {
    const jar = await cookies();
    const h = await headers();
    const reader = { cookies: { get: (n: string) => jar.get(n) }, headers: { get: (n: string) => h.get(n) } };
    const auth = await authenticateStudent(reader);
    if (!auth.ok) {
      const preview = auth.status === 401 || auth.status === 503 ? await operatorPreview(reader) : null;
      if (preview) return <StudentOpportunities hosted={Boolean(process.env.CAREER_ENGINE_URL)} preview />;
      redirect('/alumna');
    }
  }
  return <StudentOpportunities hosted={Boolean(process.env.CAREER_ENGINE_URL)} />;
}
