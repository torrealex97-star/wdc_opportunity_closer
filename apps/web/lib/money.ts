// Formatos de dinero compartidos: el marcador por fuente y el gasto por proveedor pintan las mismas
// cifras, así que la definición vive en un solo sitio. Un hueco se pinta «—», nunca 0.
const eur = new Intl.NumberFormat('es', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
const eurUnit = new Intl.NumberFormat('es', { style: 'currency', currency: 'EUR', maximumFractionDigits: 4 });
const usdFmt = new Intl.NumberFormat('es', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });

/** Euros con céntimos. */
export const money = (value: number | null) => value === null ? '—' : eur.format(value);
/** Coste de una fuente o proveedor: un gasto por debajo de un céntimo se declara, no se pinta como 0,00 €. */
export const cost = (value: number | null) => value === null ? '—' : value > 0 && value < 0.01 ? '< 0,01 €' : eur.format(value);
/** Euros con cuatro decimales, para costes unitarios pequeños (por envío, por entrevista). */
export const unit = (value: number | null) => value === null ? '—' : eurUnit.format(value);
/** Dólares con hasta cuatro decimales: es la moneda en la que se registra el gasto. */
export const usd = (value: number | null) => value === null ? '—' : usdFmt.format(value);
