// Imprime los portales que verá el panel (completos) para que la prueba de Python compruebe la unión real de
// `lib/apifyCatalog.ts`, no solo el módulo generado. Sin red: el catálogo es estático.
//
// Con `APIFY_FILL_ITEMS=<n>` cada receta trae además `input`: su plantilla rellenada con `fillTemplate` + `varsFor`, es decir,
// exactamente la entrada que enviaría `startRun`. Así `scripts/apify_trial.py` no reimplementa los huecos (ni puede desviarse
// de la app cuando cambie un `{{hueco}}`).
import { PORTALS } from '../apps/web/lib/apifyCatalog.ts';
import { fillTemplate, varsFor } from '../apps/web/lib/apify.ts';

const items = Number(process.env.APIFY_FILL_ITEMS ?? '');
const withInput = recipe => (items > 0 && recipe.inputTemplate
  ? { ...recipe, input: fillTemplate(recipe.inputTemplate, varsFor({ max_items: items })) }
  : recipe);
console.log(JSON.stringify(PORTALS.map(p => ({ ...p, recipes: p.recipes.map(withInput) }))));
