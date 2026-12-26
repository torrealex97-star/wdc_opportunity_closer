import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { authenticate } from '../../../lib/adminAuth';
import StudentOpportunities from '../../../components/StudentOpportunities';

// Vista previa de alumna desde el panel: misma pantalla y misma búsqueda permitida que ve una alumna,
// sin pedir su contraseña. Solo entra un operador con sesión en el panel; `/` sigue exigiendo sesión de alumna.
export const metadata = { title: 'Ver como alumna · Women Digital Closer' };
export const dynamic = 'force-dynamic';

export default async function Page() {
  const jar = await cookies();
  const h = await headers();
  const auth = await authenticate({
    cookies: { get: (name: string) => jar.get(name) },
    headers: { get: (name: string) => h.get(name) },
  });
  if (!auth.ok) redirect('/admin');
  return <StudentOpportunities hosted={Boolean(process.env.CAREER_ENGINE_URL)} preview />;
}
