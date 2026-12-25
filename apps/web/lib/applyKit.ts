// «Mis datos para aplicar», de uno en uno. Mismas nueve cosas que cuenta `completeness`, en un orden pensado para arrancar: primero lo que
// se contesta en cinco segundos y al final lo que hay que pensar. Sin dependencias de servidor: lo usan la pantalla y la prueba.
export type KitQuestion = { key: string; label: string; question: string; help: string; type: 'email' | 'tel' | 'text' | 'number' | 'date' | 'url' | 'choice' | 'long'; placeholder?: string; auto?: string };
export const KIT: KitQuestion[] = [
  { key: 'contact_email', label: 'Email de contacto', question: '¿A qué email te escriben las empresas?', help: 'Uno que mires cada día.', type: 'email', auto: 'email' },
  { key: 'phone', label: 'Teléfono', question: '¿A qué teléfono te llaman?', help: 'Con prefijo si vives fuera de España.', type: 'tel', placeholder: '+34 600 00 00 00', auto: 'tel' },
  { key: 'country_residence', label: 'País de residencia', question: '¿En qué país vives?', help: 'Lo piden casi todos los formularios.', type: 'text', placeholder: 'España', auto: 'country-name' },
  { key: 'work_authorization', label: 'Situación laboral/permiso', question: '¿Cuál es tu situación para trabajar?', help: 'Solo la ves tú y quien tú decidas.', type: 'choice' },
  { key: 'available_from', label: 'Disponibilidad (fecha)', question: '¿Desde qué día puedes empezar?', help: 'Si es ya, pon la fecha de hoy.', type: 'date' },
  { key: 'years_sales', label: 'Años en ventas', question: '¿Cuántos años has vendido?', help: 'Cuenta tiendas, hostelería, teléfono y atención al cliente. Si empiezas ahora, pon 0.', type: 'number', placeholder: '0' },
  { key: 'pitch', label: 'Presentación breve', question: 'Preséntate en dos frases', help: 'De dónde vienes y qué se te da bien. Va en el mensaje de todas tus candidaturas.', type: 'long', placeholder: 'Vengo de hostelería y me formé como closer en Women Digital Closers. Se me da bien escuchar y hacer que la gente decida sin presión.' },
  { key: 'sales_experience', label: 'Experiencia en ventas', question: 'Cuenta un logro tuyo vendiendo', help: 'Qué vendías, a quién y un resultado, si lo sabes. Sirve cualquier trabajo con clientes.', type: 'long', placeholder: 'En la tienda recomendaba complementos y mi ticket medio era el más alto del equipo.' },
  { key: 'cv_url', label: 'Enlace a tu CV', question: 'Pega el enlace a tu CV', help: 'Súbelo a tu Drive y compártelo con «cualquiera con el enlace».', type: 'url', placeholder: 'https://drive.google.com/…' },
];
export const isAnswered = (profile: Record<string, unknown> | null, key: string) => { const v = profile?.[key]; return v !== null && v !== undefined && v !== ''; };
export const pendingKit = (profile: Record<string, unknown> | null) => KIT.filter(q => !isAnswered(profile, q.key));
