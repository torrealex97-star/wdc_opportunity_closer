const format = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' });
export const madridDay = (value: string | Date) => format.format(new Date(value));
/** Semana en curso (lunes, Madrid) para el navegador: la misma cuenta que hace el servidor en `studentActivity`. */
export function madridWeek(now = new Date()): { day: (iso: string) => string; monday: string } {
  const day = (value: string | Date) => format.format(new Date(value)), today = new Date(`${day(now)}T00:00:00Z`);
  return { day, monday: new Date(today.getTime() - (today.getUTCDay() + 6) % 7 * 86_400_000).toISOString().slice(0, 10) };
}
