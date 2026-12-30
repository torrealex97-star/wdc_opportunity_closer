import { test, expect } from './stubs';

// Ofertas con títulos en mayúsculas o en inglés y pagos en inglés, tal como llegan del catálogo.
// La tarjeta, el detalle y el borrador de candidatura deben mostrar el texto normalizado en español.
const now = new Date().toISOString();
const base = {
  role: 'closer', role_label: 'Closer', company: 'Empresa de prueba', modality: 'Presencial',
  location: 'España', language: 'Anuncio en español', experience: 'Experiencia: 2 años en ventas.',
  schedule: 'Jornada: tiempo completo.', contract: 'Contrato: freelance.',
  description: 'Buscamos una closer para nuestro equipo de ventas. Trabajo presencial en oficina.',
  published_at: now, expires_at: new Date(Date.now() + 864000000).toISOString(),
  source_name: 'Portal de empleo', source_url: 'https://example.com/job', starred: false,
};
const capsOffer = { ...base, id: 'offer-caps', original_title: 'CLOSER - EXECUTIVO(A) DE VENTAS Remote', compensation: 'Base Salary: Starting around $1,000 USD/month.' };
const englishOffer = { ...base, id: 'offer-en', original_title: 'High-Ticket Sales Closer', compensation: '1,500 - 2,000 USD per month + uncapped commissions' };
const dumpOffer = { ...base, id: 'offer-dump', original_title: 'SDR B2B - CLOSER HIGH TICKET', compensation: 'We are a fast growing company. You will join a team of closers and receive leads every day. Benefits include gym, snacks and a great culture. Send us your CV.' };
const bizDevOffer = { ...base, id: 'offer-bizdev', original_title: 'German Speaking Business Developer (on-site)', compensation: 'Base Salary: Starting around $1,200 USD/month.' };
const offers = [capsOffer, englishOffer, bizDevOffer, dumpOffer];

test('tarjeta, detalle y borrador muestran el título y el pago normalizados', async ({ page }) => {
  await page.route('**/api/backend/opportunities/search', route => route.fulfill({ json: { items: offers, total: offers.length, selection_total: offers.length } }));
  await page.route('**/api/backend/jobs/*/star', route => route.fulfill({ json: { ok: true } }));

  // Tarjeta: título y pago normalizados; el volcado de descripción no se muestra como pago.
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Closer – ejecutivo(a) de ventas (remoto)', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Closer de high ticket', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Closer comercial B2B con alemán (presencial)', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'SDR B2B – closer de high ticket', exact: true })).toBeVisible();
  await expect(page.getByText('Salario base: desde unos 1.000 USD/mes.', { exact: true })).toBeVisible();
  await expect(page.getByText('1.500 – 2.000 USD/mes + comisiones sin límite', { exact: true })).toBeVisible();
  await expect(page.getByText('Salario base: desde unos 1.200 USD/mes.', { exact: true })).toBeVisible();
  await expect(page.getByText('La empresa no publica importe', { exact: true })).toBeVisible();
  for (const raw of ['CLOSER - EXECUTIVO(A) DE VENTAS Remote', 'High-Ticket Sales Closer', 'SDR B2B - CLOSER HIGH TICKET', 'German Speaking Business Developer', 'Base Salary', 'uncapped']) {
    await expect(page.getByText(raw, { exact: false })).toHaveCount(0);
  }

  // Detalle: el mismo título y pago normalizados dentro del diálogo.
  await page.locator('.opportunity-card').first().getByRole('button', { name: /Ver oportunidad/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Closer – ejecutivo(a) de ventas (remoto)', exact: true })).toBeVisible();
  await expect(dialog.getByText('Salario base: desde unos 1.000 USD/mes.', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Base Salary')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();

  // Borrador de candidatura: el servidor guarda el título y el mensaje ya normalizados; el tablero
  // los muestra tal cual, sin mayúsculas ni inglés del anuncio original.
  const app = {
    id: '11111111-1111-4111-8111-111111111111', offer_ref: 'ext-11111111-1111-4111-8111-111111111111',
    offer_title: 'Closer – ejecutivo(a) de ventas (remoto)', offer_company: 'Empresa de prueba',
    offer_url: 'https://example.com/job', status: 'draft',
    cover_message: 'Hola, equipo de Empresa de prueba:\n\nMe llamo Ana Pérez y me interesa el puesto de Closer – ejecutivo(a) de ventas (remoto).\n\nCierro llamadas de 5.000 €.',
    notes: '', created_at: now, updated_at: now, applied_at: null,
  };
  await page.route('**/api/student/session', route => route.fulfill({ json: { authenticated: true, email: 'ana@ejemplo.com' } }));
  await page.route('**/api/student/profile', route => route.fulfill({ json: { profile: { full_name: 'Ana Pérez', city: 'Sevilla', target_roles: ['closer'], languages: ['es'], availability: null, video_url: null, consent_at: now } } }));
  await page.route('**/api/student/matches', route => route.fulfill({ json: { ready: true, matches: offers.map((o, i) => ({ opportunity: o, score: 90 - i, reasons: ['Puesto de closer'], unknowns: [] })) } }));
  await page.route('**/api/student/application-profile', route => route.fulfill({ json: { profile: null, completeness: { pct: 10, missing: [] }, options: { work_authorization: {}, levels: {}, contracts: {}, answers: {} }, base_consent: true } }));
  await page.route('**/api/student/applications*', route => route.fulfill({ json: { applications: [app], copy: [], assisted_only: true } }));

  await page.goto('/alumna');
  await expect(page.getByTestId('applications').getByText('Closer – ejecutivo(a) de ventas (remoto)', { exact: true })).toBeVisible();
  await page.getByText('Mensaje de candidatura').click();
  const message = page.locator('textarea[id^="msg-"]');
  await expect(message).toHaveValue(/puesto de Closer – ejecutivo\(a\) de ventas \(remoto\)\./);
  await expect(message).not.toHaveValue(/EXECUTIVO|CLOSER -|Remote/);
  // Las ofertas recomendadas del tablero también salen normalizadas.
  await page.getByText('Más ofertas para ti').click();
  await expect(page.getByTestId('matches').getByRole('heading', { name: 'Closer – ejecutivo(a) de ventas (remoto)', exact: true })).toBeVisible();
  await expect(page.getByTestId('matches').getByRole('heading', { name: 'Closer de high ticket', exact: true })).toBeVisible();
  await expect(page.getByTestId('matches').getByRole('heading', { name: 'Closer comercial B2B con alemán (presencial)', exact: true })).toBeVisible();
  await expect(page.getByTestId('matches').getByText('La empresa no publica importe', { exact: true })).toBeVisible();
});
