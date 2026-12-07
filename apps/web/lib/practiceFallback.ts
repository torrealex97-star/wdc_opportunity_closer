// Interlocutor determinista de la sala de práctica — SOLO PARA PRUEBAS.
//
// Por qué existe: sin `GROQ_API_KEY` la sala real responde 503 (docs/spec/16_LLM_PROVIDER_GROQ.md)
// y hasta hoy no había forma de ejercitar una conversación completa ni de fijar en código qué
// significa «el interlocutor cede y ofrece siguiente paso». Esto NO sustituye al modelo ni se
// importa desde ninguna ruta: la sala de verdad sigue apagada sin clave y nunca simula una
// conversación a la alumna. `tests/admin-auth/practice-umbral.mjs` comprueba las dos cosas.
//
// Reglas, sin azar y sin reloj: misma conversación, misma respuesta, siempre.
// El cierre lo decide `cedeCheck` con lo que la alumna ha escrito, no con lo que el motor "cree".
import type { PracticeScenario } from '../components/practiceScenarios';

/** Umbral declarado (no calibrado) de cierres del guion de cierre: el mismo 80 % de la misión. */
export const UMBRAL_CIERRE_PCT = 80;

export type FallbackTurn = { role: 'user' | 'coach'; content: string };
export type CedeCheck = { closed: boolean; missing: string[] };
export type FallbackReply = { reply: string; closed: boolean; stage: 1 | 2 | 3 };
export type Conversation = { turns: FallbackTurn[]; closed: boolean; completed: boolean; missing: string[] };

const norm = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const mine = (turns: FallbackTurn[]) => turns.filter(t => t.role === 'user').map(t => t.content.trim()).filter(Boolean);

// Una pregunta de descubrimiento pregunta por la situación del otro, no por la agenda.
const QUESTION = /\?/;
const DISCOVERY = /(\bcomo\b|\bque\b|\bcuando\b|\bcuanto\b|\bcuanta\b|\bcuantos\b|\bcuantas\b|\bquien\b|\bpor que\b|\bdonde\b|\bcual\b)/;
const COST = /(\d[\d.,]*\s*(€|euros?))|(\b\d+\s*(horas?|dias?|semanas?|meses?|clientes?|citas?)\b)|(\bcoste\b|\bpierdes\b|\bpierde\b|\bdejas de\b|\bdeja de\b|\bse te escapan\b|\bse os escapan\b)/;
const NEXT = /\b(reunion|reunirnos|llamada|llamo|llamar|agenda|agendar|empezar|empezamos|siguiente paso|demo|prueba|videollamada)\b/;
const SLOT = /\b(lunes|martes|miercoles|jueves|viernes|manana)\b[^.]{0,24}\b\d{1,2}(:\d{2})?\b|\b\d{1,2}:\d{2}\b/;
const URGENCY = /\b(cuando|para cuando|plazo|urgencia|esta semana|este mes)\b/;
const AUTHORITY = /\b(quien decide|quien firma|decides tu|con quien|socio|socios|equipo)\b/;
const MOTIVE = /\b(te llamo|por que te llamo|motivo|te escribo porque)\b/;
const RESULT = /\b\d+\s*(%|por ciento|clientes|llamadas|cierres|ventas|euros|k)\b/;
const DISCOUNT = /\b(descuento|rebajo|te lo dejo en|te hago un precio)\b/;
const GUARANTEE = /\b(garantizo|garantizado|seguro que|sin riesgo|100 %)\b/;

// Validar y luego «pero»: borra la validación y rompe el cierre (misma regla que las señales).
const BUT_AFTER_EMPATHY = /(entiendo|comprendo|tiene sentido|es normal|razonable)[^.]{0,80}\bpero\b/;

export function openingTurn(scenario: PracticeScenario): FallbackTurn {
  return { role: 'coach', content: scenario.opening };
}

/**
 * ¿Ha cerrado el rol? El cierre es el que fijó el propietario: el interlocutor cede y ofrece
 * siguiente paso/contratación. Se exige lo que la rúbrica pide en cada sala, y además que no
 * haya nada que lo rompa (descuento, garantía o un «pero» tras validar).
 */
export function cedeCheck(scenario: PracticeScenario, turns: FallbackTurn[]): CedeCheck {
  const said = mine(turns);
  const all = norm(said.join(' '));
  const missing: string[] = [];
  const hasQuestion = said.some(text => QUESTION.test(text));

  if (scenario.kind === 'entrevista') {
    if (!RESULT.test(all)) missing.push('un ejemplo con cifras propias');
    if (!hasQuestion) missing.push('una pregunta para quien entrevista');
  } else if (scenario.kind === 'setter') {
    if (!hasQuestion) missing.push('una pregunta de descubrimiento');
    if (!URGENCY.test(all)) missing.push('la urgencia (cuándo quiere resolverlo)');
    if (!AUTHORITY.test(all)) missing.push('quién decide');
    if (!(NEXT.test(all) && SLOT.test(all))) missing.push('la llamada con día y hora');
  } else if (scenario.kind === 'frio') {
    if (!hasQuestion || !DISCOVERY.test(all)) missing.push('una pregunta de descubrimiento');
    if (!MOTIVE.test(all)) missing.push('el motivo de la llamada');
    if (!(NEXT.test(all) && SLOT.test(all))) missing.push('una cita con día y hora');
  } else {
    if (!hasQuestion || !DISCOVERY.test(all)) missing.push('una pregunta de descubrimiento');
    if (!COST.test(all)) missing.push('el coste de seguir igual con sus cifras');
    if (!(NEXT.test(all) && SLOT.test(all))) missing.push('un siguiente paso concreto');
  }

  if (DISCOUNT.test(all)) missing.push('un descuento regalado (rompe el cierre)');
  if (GUARANTEE.test(all)) missing.push('una garantía (no se puede prometer)');
  if (BUT_AFTER_EMPATHY.test(all)) missing.push('un «pero» después de validar');

  return { closed: missing.length === 0, missing };
}

const CLOSE_LINE: Record<PracticeScenario['kind'], string> = {
  venta: 'Vale. Si me confirmas el día y la hora, lo dejamos cerrado y te mando la invitación.',
  setter: 'Perfecto, entonces quedamos así: me llamas y lo vemos con calma.',
  frio: 'De acuerdo. Te escucho el día que me dices, sin más vueltas.',
  entrevista: 'Bien. Te paso a la siguiente fase: te escribimos con los detalles.',
};

// Respuestas de resistencia: siempre la misma para el mismo estado, sin azar.
const PUSH: Record<string, string[]> = {
  'una pregunta de descubrimiento': [
    'Antes de contarte nada: ¿por qué me llamas a mí y qué crees que me falta?',
    'Vale, pero yo primero quiero saber qué te hace pensar que esto es para mí.',
  ],
  'el coste de seguir igual con sus cifras': [
    'Ya, pero ahora mismo no es mi prioridad; todo el mundo pierde alguna cosa.',
    'No sé si eso que dices me cuesta tanto como crees.',
  ],
  'un siguiente paso concreto': [
    'Mándame información y lo miro con calma.',
    'Ya te escribo yo cuando tenga un rato.',
  ],
  'una cita con día y hora': [
    'Mejor mándame algo por escrito y te contesto.',
    'Ahora no puedo cerrar nada, tengo la agenda llena.',
  ],
  'la llamada con día y hora': [
    'Prefiero que me escribas, el teléfono me pilla siempre mal.',
    'Te digo algo por mensaje y lo vemos.',
  ],
  'la urgencia (cuándo quiere resolverlo)': [
    'No tengo prisa, esto puede esperar.',
    'Ya veremos, ahora estoy con otras cosas.',
  ],
  'quién decide': [
    'Aquí decidimos entre varios, no es cosa mía sola.',
    'Eso lo tengo que hablar con el equipo.',
  ],
  'un ejemplo con cifras propias': [
    '¿Y eso cómo lo has medido? Dame un caso concreto.',
    'Los números así en el aire no me dicen nada.',
  ],
  'una pregunta para quien entrevista': [
    '¿No tienes ninguna pregunta para mí?',
    'Me sorprende que no me preguntes nada del puesto.',
  ],
  'el motivo de la llamada': [
    '¿Y esto a qué viene? No sé ni quién eres.',
    'No entiendo para qué me llamas.',
  ],
  'un descuento regalado (rompe el cierre)': [
    'Si me haces descuento así, por qué no me lo hiciste antes.',
    'Prefiero saber el precio real, no uno de rebajas.',
  ],
  'una garantía (no se puede prometer)': [
    'Nadie me garantiza nada en este sector.',
    'No me prometas eso, que ya me lo han prometido antes.',
  ],
  'un «pero» después de validar': [
    'Si me entiendes, no me pongas un pero detrás.',
    'Ese «pero» me suena a que no me escuchas.',
  ],
};

const fallbackLine = 'Sigue contándome, que no lo tengo claro todavía.';

/**
 * Réplica del interlocutor para el estado actual de la conversación. Determinista:
 * el índice de la frase sale del número de mensajes de la alumna, no de un reloj.
 */
export function respond(scenario: PracticeScenario, turns: FallbackTurn[]): FallbackReply {
  const check = cedeCheck(scenario, turns);
  const count = mine(turns).length;
  const stage = Math.min(3, 1 + (count > 1 ? 1 : 0) + (check.missing.length <= 2 ? 1 : 0)) as 1 | 2 | 3;
  if (check.closed) return { reply: CLOSE_LINE[scenario.kind], closed: true, stage: 3 };
  const key = check.missing[0];
  const options = PUSH[key] ?? [fallbackLine];
  return { reply: options[count % options.length], closed: false, stage };
}

/**
 * Juega la conversación entera: apertura del personaje y, por cada mensaje del guion, una
 * réplica. `completed` dice si el guion se agotó (nunca se inventan turnos de la alumna).
 */
export function runConversation(scenario: PracticeScenario, script: string[]): Conversation {
  const turns: FallbackTurn[] = [openingTurn(scenario)];
  let closed = false;
  let used = 0;
  for (const line of script) {
    const text = line.trim();
    if (!text) continue;
    turns.push({ role: 'user', content: text });
    used += 1;
    const reply = respond(scenario, turns);
    turns.push({ role: 'coach', content: reply.reply });
    closed = reply.closed;
    if (closed) break;
  }
  return { turns, closed, completed: used === script.filter(line => line.trim()).length, missing: cedeCheck(scenario, turns).missing };
}
