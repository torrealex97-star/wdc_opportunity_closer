#!/usr/bin/env node
// Ningún host se compara por subcadena: `host.includes('facebook.com')` acepta `evilfacebook.com`,
// `host.startsWith('youtu.be')` acepta `youtu.be.evil.com` y `host.endsWith('youtu.be')` acepta
// `notyoutu.be`. Es el fallo de CodeQL que ya volvió una vez (2026-12-14). Este test lee el código de
// producción y falla si aparece otra comparación así.
// Uso: node tests/admin-auth/urlsubstring.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const DIRS = ['apps/web', 'apps/api', 'sites/engine', 'sites/cron', 'packages'];
const EXT = /\.(ts|tsx|js|mjs|py)$/;
const SKIP = /(^|\/)(node_modules|\.next[^/]*|dist|build|\.venv|tests?|docs|scripts|spikes)(\/|$)/;
// Nombres de variable que guardan una URL o un host. `source` o `code` no entran: son códigos de fuente.
const HOSTISH = /^(url|href|link|host|hostname|origin|target|canonical|endpoint|website|domain|netloc|location|referer|referrer|redirect|callback|next|returnTo|source_url|application_url)$/i;

const files = [];
const walk = dir => {
  for (const name of readdirSync(dir)) {
    if (/ \d+\./.test(name)) continue; // copias locales («route 2.ts»), no producción
    const path = join(dir, name);
    const rel = relative(ROOT, path);
    if (SKIP.test(rel)) continue;
    if (statSync(path).isDirectory()) walk(path);
    else if (EXT.test(name)) files.push(path);
  }
};
for (const dir of DIRS) { try { walk(join(ROOT, dir)); } catch { /* carpeta ausente */ } }

const findings = [];
// Un literal de dominio: letras y un punto, y no una ruta, un ancla ni un sufijo que empieza por punto
// (`.local`, `.ejemplo.com`), que es la forma segura de `endsWith`.
const isDomain = text => {
  const value = text.trim();
  return /[A-Za-z]/.test(value) && value.includes('.') && !/^[./#?]/.test(value);
};
const report = (file, line, code) => findings.push(`${relative(ROOT, file)}:${line} — ${code.trim()}`);

for (const file of files) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, index) => {
    if (file.endsWith('.py')) {
      for (const m of line.matchAll(/([A-Za-z_]\w*)\s*\.\s*startswith\(\s*(['"])([^'"\n]*)\2/g)) {
        if (HOSTISH.test(m[1]) && isDomain(m[3])) report(file, index + 1, line);
      }
      for (const m of line.matchAll(/(['"])([^'"\n]*)\1\s+in\s+([A-Za-z_]\w*)/g)) {
        if (HOSTISH.test(m[3]) && isDomain(m[2])) report(file, index + 1, line);
      }
    } else {
      for (const m of line.matchAll(/([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\.\s*(includes|startsWith|endsWith)\(\s*(['"])([^'"\n]*)\3/g)) {
        const receiver = m[1].split('.').pop();
        if (HOSTISH.test(receiver) && isDomain(m[4])) report(file, index + 1, line);
      }
    }
  });
}

if (findings.length) {
  console.log(`FAIL ${findings.length} comparación(es) de host por subcadena:`);
  for (const finding of findings) console.log(`  ${finding}`);
  console.log('\nCompara el host exacto: `host === "ejemplo.com"` o `host.endsWith(".ejemplo.com")` (con punto inicial).');
  process.exit(1);
}
console.log(`PASS ${files.length} archivos de producción sin comparar hosts por subcadena`);
