// Un solo formato para toda la app: enteros con punto de millares («1.234»), decimales con coma («3,5»),
// dólares «0,30 US$», euros «1.234,56 €», porcentajes «85 %», fechas y un hueco siempre «—», nunca 0.
//
// Se apoya en las dos piezas que ya existían: `formatInt` para los enteros (en «es», `toLocaleString` escribe
// 1000 sin punto y el objetivo se lee «1.000») y `money` para el dinero, que es donde vive el símbolo y la
// precisión del gasto. Antes cada pantalla traía su formateador (`nf`, `num`, `int`, `usd`, `fmt`), así que la
// misma cifra salía «1.000» en un panel y «1000» en otro, y un coste «0,03 US$» o «0.03 USD» según dónde se mirara.

import { fmtInt } from './formatInt';
import { money as eurMoney, unit as eurUnit, usd as usdMoney } from './money';

/** Hueco: lo que no se pudo leer no es un cero. */
export const MISSING = '—';

type Num = number | null | undefined;
const valid = (v: Num): v is number => typeof v === 'number' && Number.isFinite(v);

const fixed = new Map<string, Intl.NumberFormat>();
const dates = new Map<string, Intl.DateTimeFormat>();

/** Formato con exactamente `digits` decimales (memoizado: se reutiliza en tablas grandes). */
const withDigits = (digits: number): Intl.NumberFormat => {
  const key = `d${digits}`;
  let f = fixed.get(key);
  if (!f) { f = new Intl.NumberFormat('es', { minimumFractionDigits: digits, maximumFractionDigits: digits }); fixed.set(key, f); }
  return f;
};

const clock = (key: string, options: Intl.DateTimeFormatOptions, timeZone?: string): Intl.DateTimeFormat => {
  const id = `${key}|${timeZone ?? ''}`;
  let f = dates.get(id);
  if (!f) { f = new Intl.DateTimeFormat('es', timeZone ? { ...options, timeZone } : options); dates.set(id, f); }
  return f;
};

const at = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

/** Entero con punto de millares siempre («1.000»). */
export const int = (value: Num): string => valid(value) ? fmtInt(value) : MISSING;

/** Decimal con coma, redondeado a `digits` («3,5»). */
export const dec = (value: Num, digits = 1): string => valid(value) ? withDigits(digits).format(value) : MISSING;

/** Porcentaje: el número y su signo, ambos del mismo sitio («85 %»). */
export const pct = (value: Num, digits = 0): string => valid(value) ? `${withDigits(digits).format(value)} %` : MISSING;

/**
 * Dólares, la moneda en la que se registra el gasto. Con 2 decimales usa el formato de `money`; con 3 o 4
 * (costes unitarios) mantiene los decimales que se mostraban antes, para no redondear un gasto a cero.
 */
export const usd = (value: Num, digits = 2): string => {
  if (!valid(value)) return MISSING;
  if (digits === 2) return usdMoney(value);
  return `${withDigits(digits).format(value)} US$`;
};

/** Euros; con 4 decimales, el formato unitario de `money`. */
export const eur = (value: Num, digits = 2): string => {
  if (!valid(value)) return MISSING;
  return digits === 4 ? eurUnit(value) : eurMoney(value);
};

/** Día y mes cortos («4 dic»). `timeZone` fijo cuando la pantalla cuenta días de un calendario concreto. */
export const date = (iso: string | null | undefined, timeZone?: string): string => {
  const t = at(iso);
  return t === null ? MISSING : clock('dm', { day: 'numeric', month: 'short' }, timeZone).format(t);
};

/** Día, mes y año («4 dic 2026»). */
export const dateYear = (iso: string | null | undefined, timeZone?: string): string => {
  const t = at(iso);
  return t === null ? MISSING : clock('dmy', { day: 'numeric', month: 'short', year: 'numeric' }, timeZone).format(t);
};

/** Mes largo («diciembre»), para «desde …» sin día. */
export const month = (iso: string | null | undefined, timeZone?: string): string => {
  const t = at(iso);
  return t === null ? MISSING : clock('m', { month: 'long' }, timeZone).format(t);
};

/** Día, mes y hora («4 dic, 14:46»). */
export const dateTime = (iso: string | null | undefined, timeZone?: string): string => {
  const t = at(iso);
  return t === null ? MISSING : clock('dmhm', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }, timeZone).format(t);
};
