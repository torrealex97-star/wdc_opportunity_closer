'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, Check, ChevronDown, CircleAlert, ExternalLink, FileText, Play } from 'lucide-react';
import { TRAINING_COURSES } from '../lib/trainingCourses';
import type { TrainingCourse } from '../lib/trainingCourses';
import { quizFor, quizPassMark } from '../lib/trainingQuiz';
import { approved, currentCourse, mergeBest, roomFor, spoken, type Best } from '../lib/trainingProgress';
import type { PracticeTrack } from './practiceScenarios';
import { classLink, classLinkForLesson, courseLink } from '../lib/skoolClass';
import { logActivity } from './studentActivityClient';
import AcademyAssistant from './AcademyAssistant';
import TrainingQuiz from './TrainingQuiz';
import WhereTaught from './WhereTaught';

// Formación: el índice es la hoja del propietario («Women Digital Closers — Inventario»). Las clases y
// los vídeos viven en Skool; esta sección es el complemento interactivo: repasa lo que has visto
// respondiendo preguntas y te deja a mano los recursos de cada lección, para quien los necesite.
// No hay casillas que marcar: un curso cuenta cuando terminas sus preguntas, y lo que se registra es el
// resultado real de ese repaso (acertadas sobre el total), no una marca de «visto».
// La hoja agrupa las lecciones de «Clases Grupales» en carpetas (Clases grupales, Roleplay Cualificación,
// Objeciones, Llamada completa); el resto de cursos es una sola lista. Se respeta el orden de la hoja.
function lessonGroups(lessons: TrainingCourse['lessons']) {
  const groups: Array<{ folder: string | null; items: Array<{ lesson: TrainingCourse['lessons'][number]; index: number }> }> = [];
  lessons.forEach((lesson, index) => {
    const folder = lesson.folder ?? null;
    const last = groups[groups.length - 1];
    if (last && last.folder === folder) last.items.push({ lesson, index });
    else groups.push({ folder, items: [{ lesson, index }] });
  });
  return groups;
}

const BEST_KEY = 'wdc_training_quiz_best';
function readBest(): Best {
  try {
    const value = JSON.parse(window.localStorage.getItem(BEST_KEY) ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const out: Best = {};
    for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
      const item = entry as { correct?: unknown; total?: unknown; missed?: unknown };
      const missed = Array.isArray(item?.missed) ? item.missed.filter((value): value is string => typeof value === 'string') : [];
      if (typeof item?.correct === 'number' && typeof item?.total === 'number') out[id] = { correct: item.correct, total: item.total, missed };
    }
    return out;
  } catch { return {}; }
}

// Las ideas flojas de un curso: las preguntas falladas, con el enlace a la clase donde se explican.
function MissedIdeas({ course, missed }: { course: TrainingCourse; missed: string[] }) {
  const all = quizFor(course.id);
  const questions = all.filter(question => missed.includes(question.id)).slice(0, 3);
  if (!questions.length) return null;
  return <div className="training-missed">
    <h3 className="training-quiz-title"><CircleAlert size={14} aria-hidden="true" /> Tus ideas flojas</h3>
    <p className="card-meta">Vuelve a su clase y repite las preguntas. Se aprueba con {quizPassMark(all.length)} de {all.length}.</p>
    <ul className="plain-list">{questions.map(question => {
      const link = classLinkForLesson(question.lesson);
      return <li key={question.id}>
        <strong>{question.prompt}</strong>
        {link && <a className="skool-link" href={link.url} target="_blank" rel="noreferrer"><ExternalLink size={12} aria-hidden="true" /> {link.exact ? `Ver la clase ${link.lesson.id} en Skool` : `Abrir el módulo y buscar «${link.lesson.title}»`}</a>}
      </li>;
    })}</ul>
    {missed.length > 3 && <p className="card-meta">Y {missed.length - 3} pregunta{missed.length - 3 === 1 ? '' : 's'} más de este repaso.</p>}
  </div>;
}

const PRACTICE_LABEL: Record<PracticeTrack, string> = { closer: 'Practicarlo en una llamada', setter: 'Practicarlo por chat', frio: 'Practicarlo en frío', entrevista: 'Practicarlo en una entrevista' };

export default function StudentTraining({ onPractice }: { onPractice: (track: PracticeTrack) => void }) {
  const [best, setBest] = useState<Best>({});
  // `undefined`: todavía no ha tocado nada y se abre el curso por el que va.
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    setBest(readBest());
    const ctl = new AbortController();
    fetch('/api/student/progress?days=90', { cache: 'no-store', signal: ctl.signal }).then(r => r.ok ? r.json() : null).then((data: { training?: Best } | null) => { if (data?.training) setBest(local => mergeBest(local, data.training!)); }).catch(() => undefined);
    return () => ctl.abort();
  }, []);

  const current = currentCourse(TRAINING_COURSES, best), done = TRAINING_COURSES.filter(course => approved(best, course.id)).length;
  // Al terminar un repaso el curso sigue abierto, con su resultado delante, aunque ya no sea «por el que va».
  const shown = open === undefined ? current?.id ?? null : open;
  const goTo = (id: string, target: 'curso' | 'preguntas') => { setOpen(id); setTimeout(() => document.getElementById(`${target}-${id}`)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 0); };

  // El repaso se registra como actividad de formación: acertadas sobre el total de esa sesión, si está
  // aprobado (lo decide el servidor con la misma regla) y qué preguntas ha fallado. Sin sesión iniciada,
  // el cliente descarta el envío y la vista no se rompe.
  const finish = (course: TrainingCourse, correct: number, total: number, missed: string[]) => {
    setOpen(course.id);
    const previous = best[course.id];
    // Se queda el mejor intento; con los mismos aciertos, el más reciente (y sus falladas).
    if (!previous || correct >= previous.correct) {
      const next = { ...best, [course.id]: { correct, total, missed } };
      setBest(next);
      try { window.localStorage.setItem(BEST_KEY, JSON.stringify(next)); } catch { /* sin almacenamiento: el repaso vale igual */ }
    }
    void logActivity({ kind: 'training_review', ref: course.id, detail: { met: correct, total, missed } });
  };

  const link = current && courseLink(current);
  return <section className="training fm" data-testid="training">
    <header className="fm-now">
      <p>{done === TRAINING_COURSES.length ? `Has aprobado los ${TRAINING_COURSES.length} cursos` : done ? `Vas por el curso ${current!.order} de ${TRAINING_COURSES.length}` : 'Empieza por aquí'}</p>
      <h1>{current ? current.title.replace(/\.$/, '') : 'Formación completa.'}</h1>
      <p>{current ? `${spoken(current.duration)} de clase en Skool y ${quizFor(current.id).length} preguntas para aprobarlo.` : 'Ahora, lo que más te acerca a un trabajo es practicar y aplicar.'}</p>
      <div className="fm-go">
        {link ? <a className="primary" href={link.url} target="_blank" rel="noreferrer"><Play size={17} aria-hidden="true" />Ver las clases</a> : !current && <button type="button" className="primary" onClick={() => onPractice('closer')}>Practicar una llamada<ArrowRight size={16} aria-hidden="true" /></button>}
        {current && <button type="button" onClick={() => goTo(current.id, 'preguntas')}>Ya las he visto, responder</button>}
      </div>
      <div className="fm-steps" role="img" aria-label={`${done} de ${TRAINING_COURSES.length} cursos aprobados`}>{TRAINING_COURSES.map(course => <i key={course.id} data-state={approved(best, course.id) ? 'done' : course.id === current?.id ? 'now' : undefined} />)}</div>
      <small>{done} de {TRAINING_COURSES.length} cursos aprobados</small>
    </header>

    <div className="training-grid fm-list">
      {TRAINING_COURSES.map(course => {
        const questions = quizFor(course.id), moduleLink = courseLink(course), result = best[course.id];
        const complete = approved(best, course.id), expanded = shown === course.id, room = roomFor(course.id);
        const following = TRAINING_COURSES.find(item => item.order > course.order && !approved(best, item.id));
        return <article className="training-card" key={course.id} id={`curso-${course.id}`} data-complete={complete} data-now={course.id === current?.id}>
          <div className="fm-row">
            <span className="fm-n" aria-hidden="true">{complete ? <Check size={16} /> : course.order}</span>
            <h2><button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : course.id)}>{course.title}</button></h2>
            <span className="fm-meta">{result ? (complete ? `Aprobado ${result.correct}/${result.total}` : `Repasado ${result.correct}/${result.total} · sin aprobar`) : spoken(course.duration)}</span>
            <ChevronDown size={18} aria-hidden="true" />
          </div>
          {expanded && <div className="fm-open">
            {course.summary && <p>{course.summary}</p>}
            {questions.length > 0 && <div className="training-quiz-block" id={`preguntas-${course.id}`}>
              <TrainingQuiz questions={questions} onFinish={(correct, total, missed) => finish(course, correct, total, missed)}
                onPassed={<div className="fm-go"><button type="button" className="primary" onClick={() => onPractice(room)}>{PRACTICE_LABEL[room]}<ArrowRight size={16} aria-hidden="true" /></button>{following && <button type="button" onClick={() => goTo(following.id, 'curso')}>Siguiente curso</button>}</div>} />
              {result && !complete && <MissedIdeas course={course} missed={result.missed} />}
            </div>}
            <div className="training-lesson-groups">
              <h3 className="fm-lessons">Las {course.lessons.length} clases{moduleLink && <a className="skool-link" href={moduleLink.url} target="_blank" rel="noreferrer">Abrir el módulo en Skool<ExternalLink size={13} aria-hidden="true" /></a>}</h3>
              {lessonGroups(course.lessons).map((group, groupIndex) => <div className="training-folder" key={`${group.folder ?? 'sin-carpeta'}-${groupIndex}`}>
                {group.folder && <h3 className="training-folder-title">{group.folder}<span> · {group.items.length} lecciones</span></h3>}
                <ol className="training-lessons">
                  {group.items.map(({ lesson, index }) => {
                    // La clase se abre donde está de verdad: su enlace si la hoja lo trae y, si no, el módulo.
                    const link = classLink(course, lesson);
                    return <li key={lesson.id}>
                    <div className="training-lesson">
                      <span className="training-lesson-order">{String(index + 1).padStart(2, '0')}</span>
                      <span className="training-lesson-title">{link
                        ? <a className="skool-link" href={link.url} target="_blank" rel="noreferrer" title={link.exact ? `Abrir la clase ${lesson.id} en Skool` : `Abrir el módulo en Skool y buscar «${lesson.title}»`}>{lesson.title}<ExternalLink size={11} aria-hidden="true" /></a>
                        : lesson.title}</span>
                      {lesson.duration && <span className="training-lesson-time">{lesson.duration}</span>}
                    </div>
                    {lesson.resources.length > 0 && <ul className="training-resources">
                      {lesson.resources.map(resource => <li key={`${lesson.id}-${resource.url}`}>
                        <a href={resource.url} target="_blank" rel="noreferrer"><FileText size={13} aria-hidden="true" /> {resource.name} <ExternalLink size={12} aria-hidden="true" /></a>
                      </li>)}
                    </ul>}
                  </li>;
                  })}
                </ol>
              </div>)}
            </div>
          </div>}
        </article>;
      })}
    </div>

    <WhereTaught />
    <details className="rl-help"><summary>Preguntar una duda del método</summary><AcademyAssistant room="formacion" /></details>
  </section>;
}
