// Reparto: qué voz de ElevenLabs hace de cada personaje. Todas son de España y se eligieron por la edad y el carácter del papel.
// El propietario puede cambiar cualquiera en Voz; si una deja de estar disponible, la llamada sigue con una voz de serie.
export type CastVoice = { id: string; name: string; gender: 'mujer' | 'hombre' };
const V = {
  gabriela: { id: 'ERYLdjEaddaiN9sDjaMX', name: 'Gabriela', gender: 'mujer' }, vega: { id: 'RN21UDW82pAS9bWvJkGP', name: 'Vega', gender: 'mujer' },
  carolina: { id: 'UOIqAnmS11Reiei1Ytkc', name: 'Carolina', gender: 'mujer' }, ruiz: { id: 'h2cd3gvcqTp3m65Dysk7', name: 'Carolina Ruiz', gender: 'mujer' },
  susana: { id: 'N4QRhgZ7ZDNlSKHK9TCR', name: 'Susana', gender: 'mujer' }, itziar: { id: 'EYsgjI5J4tfkfjtgnlrF', name: 'Itziar', gender: 'mujer' },
  nerea: { id: 'cJ9DlPzdKzPVRkzaS9eY', name: 'Nerea', gender: 'mujer' }, carola: { id: 'MRt19tD6rMokUrV2rr6Z', name: 'Carola', gender: 'mujer' },
  sofia: { id: 'eZxqQzb5CuYo3Kl6EXfZ', name: 'Sofía', gender: 'mujer' }, ines: { id: 'nH81SxhcPaX89XdDlp2m', name: 'Inés', gender: 'mujer' },
  gloria: { id: 'Xj1OOa85CcJ7mNrqTmBx', name: 'Gloria', gender: 'mujer' }, carmen: { id: '9oWKy782oltLmeuOUdq7', name: 'Carmen', gender: 'mujer' },
  marta: { id: 'F0l0zg5A8H7I6s7HBQb9', name: 'Marta', gender: 'mujer' },
  martin: { id: 'j1FA2WmkBpQd2hSw1caE', name: 'Martín', gender: 'hombre' }, ernesto: { id: 'y61xxgIMVdoS4fQJ9kHP', name: 'Ernesto', gender: 'hombre' },
  javi: { id: 'gQLV6zBnMa9rDESaeDz9', name: 'Javi', gender: 'hombre' }, rafa: { id: 'Zb72NBThGN2Rv3y1RSTT', name: 'Rafa', gender: 'hombre' },
  sergio: { id: 'ZuNHfpyi4bYijcaU4jqR', name: 'Sergio', gender: 'hombre' }, nil: { id: 'xuWkhjhJVDpt7iU0oRDd', name: 'Nil', gender: 'hombre' },
  oscar: { id: 'vKrijaqLdcKyhGkrmwQM', name: 'Óscar', gender: 'hombre' }, milo: { id: 'v4b4rQBhckrIsOHsrbub', name: 'Milo', gender: 'hombre' },
  hugo: { id: 'MW0LBphjVXELkIY7lnfu', name: 'Hugo', gender: 'hombre' }, alvaro: { id: '3xATW5paiEuC6JI5e3fg', name: 'Álvaro', gender: 'hombre' },
} satisfies Record<string, CastVoice>;

/** Si la voz de un personaje deja de estar disponible, sigue otra también de España: nunca una con acento de fuera. */
const RESERVE = { mujer: [V.gabriela, V.susana], hombre: [V.martin, V.hugo] };
export const reserveVoice = (scenarioId: string): CastVoice => {
  const cast = CAST[scenarioId], [first, second] = RESERVE[cast?.gender ?? 'mujer'];
  return first.id === cast?.id ? second : first;
};
// Una cuenta gratuita de ElevenLabs no puede usar por API las voces de su biblioteca, y las de España lo son. Le quedan las «Default»,
// con acento de fuera, y ElevenLabs las retira el 31-12-2026. Desde entonces, sin plan de pago no hay voz.
export const DEFAULT_VOICES_END = Date.UTC(2027, 0, 1);
const DEFAULT_VOICE = { mujer: '21m00Tcm4TlvDq8ikWAM', hombre: 'cjVigY5qzO86Huf0OWal' } as const;
/** Voz para una cuenta gratuita; `null` cuando ya no le queda ninguna. */
export const freePlanVoice = (scenarioId: string, now = Date.now()) => now < DEFAULT_VOICES_END ? DEFAULT_VOICE[CAST[scenarioId]?.gender ?? 'mujer'] : null;

export const CAST: Record<string, CastVoice> = {
  'venta-fria': V.itziar, 'closer-descubrimiento': V.hugo, 'objeciones-precio': V.martin, 'venta-pensarlo': V.carolina, 'venta-pareja': V.ernesto, 'venta-cerrada': V.susana,
  'entrevista-closer': V.gabriela, 'entrevista-setter': V.javi, 'entrevista-experiencia': V.gloria, 'entrevista-rrhh': V.ines, 'entrevista-head-sales': V.oscar,
  'perfil-directo': V.rafa, 'perfil-esceptico': V.susana, 'perfil-amable': V.sergio, 'perfil-exigente': V.vega,
  'venta-infoproducto': V.carola, 'venta-saas-b2b': V.gloria, 'venta-clinica': V.ruiz, 'venta-reformas': V.nerea, 'venta-fitness': V.nil,
  'llamada-completa': V.vega, 'llamada-completa-b2b': V.milo,
  'frio-apertura': V.marta, 'frio-decisor': V.carmen, 'frio-cualificar': V.alvaro, 'frio-seguimiento': V.sofia,
};
