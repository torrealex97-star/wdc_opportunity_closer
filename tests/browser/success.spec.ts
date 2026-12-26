import { test, expect } from './stubs';
import { storyOfTheWeek, SUCCESS_STORIES } from '../../apps/web/lib/successStories';

// La vista de alumna pide oportunidades al montar; aquí solo interesa el Salón del éxito.
const emptyCatalog = (route: import('@playwright/test').Route) => route.fulfill({ json: { items: [], total: 0 } });

// Las miniaturas son de YouTube: se simulan para que la prueba no dependa de internet (si fallan, la app enseña iniciales).
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mPMr/9fDwAFqgJ/rXnQ2wAAAABJRU5ErkJggg==', 'base64');
test.beforeEach(({ page }) => page.route('**/i.ytimg.com/**', route => route.fulfill({ contentType: 'image/png', body: pixel })));

test('el Salón del éxito muestra los trece casos y solo carga el vídeo que se abre', async ({ page }) => {
  await page.route('**/api/backend/opportunities/search', emptyCatalog);
  await page.goto('/');
  await page.getByRole('button', { name: 'Salón del éxito' }).click();

  await expect(page.getByRole('heading', { name: 'Ellas estaban donde tú estás.' })).toBeVisible();
  await expect(page.locator('.success-card')).toHaveCount(13);
  for (const name of ['Briana', 'Bea', 'Angy', 'Monica', 'Aranxa', 'Carla Segura', 'Yamila', 'Maitane', 'Jenifer', 'Lisette', 'Anahita', 'Noelia', 'Marta']) {
    await expect(page.locator('.success-card h2', { hasText: name })).toHaveCount(1);
  }
  // Cada caso enseña qué se aprende y su mensaje, no solo un vídeo.
  await expect(page.locator('.success-learn')).toHaveCount(13);
  await expect(page.locator('.success-message')).toHaveCount(13);
  await expect(page.locator('.success-card').filter({ has: page.getByRole('heading', { name: 'Briana' }) })).toContainText('confiar plenamente en el método');
  await expect(page.locator('.success-card').filter({ has: page.getByRole('heading', { name: 'Briana' }) })).toContainText('Romper la barrera del miedo inicial');

  // Cada tarjeta enseña la miniatura real del vídeo (imagen estática de YouTube), diferida.
  await expect(page.locator('.success-card .success-thumb')).toHaveCount(13);
  await expect(page.locator('.success-card').filter({ has: page.getByRole('heading', { name: 'Briana' }) }).locator('.success-thumb')).toHaveAttribute('src', 'https://i.ytimg.com/vi/dpdaZecblNk/hqdefault.jpg');
  await expect(page.locator('.success-card').filter({ has: page.getByRole('heading', { name: 'Briana' }) }).locator('.success-thumb')).toHaveAttribute('loading', 'lazy');

  // Nada de trece reproductores cargados de golpe: antes del clic no hay iframes.
  await expect(page.locator('iframe')).toHaveCount(0);
  const briana = page.locator('.success-card').filter({ has: page.getByRole('heading', { name: 'Briana' }) });
  await briana.getByRole('button', { name: 'Ver el vídeo de Briana' }).click();
  await expect(briana.locator('iframe')).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/dpdaZecblNk/);
  await expect(page.locator('iframe')).toHaveCount(1);

  // Abrir otro cierra el anterior: se mantiene un solo vídeo cargado.
  const marta = page.locator('.success-card').filter({ has: page.getByRole('heading', { name: 'Marta' }) });
  await marta.getByRole('button', { name: 'Ver el vídeo de Marta' }).click();
  await expect(page.locator('iframe')).toHaveCount(1);
  await expect(marta.locator('iframe')).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/WnVgKFSjm1M/);

  // Volver a otra sección no deja la página a medias.
  await page.getByRole('button', { name: 'Oportunidades' }).click();
  await expect(page.getByRole('heading', { name: 'Elige tu próxima oportunidad.' })).toBeVisible();
});

test('la historia de la semana lleva a la siguiente candidatura, con lo que ya ha enviado', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/backend/opportunities/search', emptyCatalog);
  await page.route('**/api/student/progress?*', route => route.fulfill({ json: { progress: null, journey: { sent_total: 3 } } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Salón del éxito' }).click();
  const featured = page.locator('.success-card').first();
  await expect(featured.getByRole('heading')).toHaveText(storyOfTheWeek().name);
  await expect(featured.getByText('Tú ya has enviado 3. La siguiente es la 4.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await featured.getByRole('button', { name: 'Elegir mi siguiente oferta' }).click();
  await expect(page.getByRole('heading', { name: 'Elige tu próxima oportunidad.' })).toBeVisible();
});

test('cada semana hay una historia distinta delante y en trece semanas salen todas', () => {
  const day = (n: number) => new Date(Date.UTC(2026, 11, 21 + n, 12));
  expect(new Set(Array.from({ length: 7 }, (_, i) => storyOfTheWeek(day(i)).id)).size).toBe(1);
  expect(new Set(Array.from({ length: 13 }, (_, i) => storyOfTheWeek(day(i * 7)).id)).size).toBe(SUCCESS_STORIES.length);
});
