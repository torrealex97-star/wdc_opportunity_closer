import { test, expect } from './stubs';

// Lo que gana al practicar es la diferencia real entre lo guardado antes y después, no una cifra prometida.
const progress = (done: boolean) => ({
  progress: { days: 90, sessions: 1, last_seen: null, truncated: false, practice: { count: 1, avg: 50, best: 50 }, training: { modules: [], lessons: [], examBest: null, examPassed: false, examAttempts: 0 }, streak: { current: 0, best: 0 }, weekly: [], axes: [], last_practice_at: new Date(Date.now() - 2 * 86_400_000).toISOString(), recent: [], lifetime: { practice: { count: 1, avg: 50, best: 50 }, training: { modules: [], lessons: [], examBest: null, examPassed: false, examAttempts: 0 }, achievements: [] } },
  metrics: { xp: { xp: done ? 137 : 120, level: 2, floor: 100, next: 250, parts: [] }, mastery: [{ ref: 'venta-fria', count: 1, avg: 50, best: done ? 72 : 50 }], applications: null },
  journey: { week: { sent: 0, target: 5, practiced: done ? 2 : 1, practice_target: 3, days: [] }, today: { picked: true, sent: false, practiced: done }, sent_total: 0, follow_up: null, milestones: [] }, retention: null,
});

for (const width of [1280, 390]) test(`al terminar ve lo que ha ganado y el paso para aplicar (${width})`, async ({ page }) => {
  let saved = false;
  await page.setViewportSize({ width, height: 844 });
  await page.route('**/api/backend/opportunities/search', route => route.fulfill({ json: { items: [], total: 0 } }));
  await page.route('**/api/student/progress*', route => route.fulfill({ json: progress(saved) }));
  await page.route('**/api/student/activity', route => { saved = true; return route.fulfill({ status: 201, json: { ok: true } }); });
  await page.route('**/api/student/applications', route => route.fulfill({ json: { applications: [{ id: 'a', status: 'draft', offer_title: 'Closer en remoto', offer_company: 'Acme' }] } }));
  await page.route('**/api/practice', route => route.fulfill({ json: route.request().method() === 'GET' ? { labels: {} } : route.request().postDataJSON().mode === 'debrief' ? { debrief: { summary: 'Bien.', focus: 'Cierra con día y hora.', strengths: ['a'], improvements: ['b'], score: 72, axes: [{ id: 'cierre', label: 'Cierre', score: 72, note: '', quote: '' }], next: 'Repite.' } } : { reply: 'Cuéntame más.' } }));
  await page.goto('/?tab=practica');
  const cast = page.getByTestId('cast');
  await expect(cast.getByRole('heading')).toHaveText('Has hablado con 1 de 13');
  await expect(cast).toContainText('1 de 3 prácticas esta semana');
  await expect(cast.getByRole('img', { name: '1 de 3 estrellas' })).toHaveCount(1);
  // La fila de personajes se desliza por dentro: no ensancha la pantalla ni saca «Empezar» de la vista.
  const start = await page.getByRole('button', { name: /^Empezar/ }).boundingBox();
  expect(start!.x + start!.width).toBeLessThanOrEqual(width);
  if (process.env.SHOTS) await page.screenshot({ fullPage: true, path: `${process.env.SHOTS}/cast-${width}.png` });
  await cast.getByRole('button').first().click();
  for (const i of [1, 2]) {
    await page.getByLabel('Tu respuesta').fill('¿Cómo gestionáis los seguimientos?');
    await page.getByRole('button', { name: 'Enviar respuesta' }).click();
    await expect(page.getByText('Cuéntame más.')).toHaveCount(i);
  }
  await page.getByRole('button', { name: 'Terminar y ver feedback' }).click();
  const reward = page.getByTestId('practice-reward');
  await expect(reward.getByRole('heading')).toHaveText('Tu mejor nota con Marta: 72');
  await expect(reward).toContainText('+17 puntos · antes, 50 · con 80 ganas otra estrella · 2 de 3 prácticas esta semana');
  await expect(reward.getByRole('img', { name: '2 de 3 estrellas' })).toBeVisible();
  await expect(reward.getByRole('link', { name: 'Enviar mi candidatura' })).toHaveAttribute('href', '/alumna');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/reward-${width}.png` });
});
