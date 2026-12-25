'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, Play } from 'lucide-react';
import { SUCCESS_STORIES, youtubeEmbed, youtubeThumb, youtubeWatch, storyOfTheWeek, type SuccessStory } from '../lib/successStories';

// Salón del éxito: trece casos reales de alumnas, cada uno con su vídeo y lo que se puede aprender.
// Una historia distinta cada semana delante, y de ahí al siguiente paso de quien la mira.
// El objetivo es que quien entre se vea en ellas —mismo método, mismas salas— y salga con ganas de
// practicar. No es una promesa de resultados: cuenta lo que hicieron y deja claro que el resultado
// depende de lo que cada una haga con el método.
const initials = (name: string) => name.split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase();

function StoryCard({ story, playing, onPlay, children }: { story: SuccessStory; playing: boolean; onPlay: () => void; children?: React.ReactNode }) {
  // La miniatura es una imagen estática de YouTube; si no existe, la tarjeta enseña las iniciales.
  const [thumbFailed, setThumbFailed] = useState(false);
  return <article className="success-card" data-featured={children ? true : undefined}>
    <div className="success-media">
      {playing
        ? <iframe
          className="success-frame"
          src={youtubeEmbed(story.videoId)}
          title={`Vídeo de ${story.name}`}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
        : <button type="button" className="success-play" onClick={onPlay} aria-label={`Ver el vídeo de ${story.name}`}>
          {thumbFailed
            ? <span className="success-face" aria-hidden="true">{initials(story.name)}</span>
            : <img
              className="success-thumb"
              src={youtubeThumb(story.videoId)}
              alt=""
              loading="lazy"
              decoding="async"
              width={480}
              height={360}
              onError={() => setThumbFailed(true)}
            />}
          <span className="success-scrim" aria-hidden="true" />
          <span className="success-play-icon"><Play size={16} fill="currentColor" /></span>
          <span className="success-play-text">Ver su historia</span>
        </button>}
    </div>
    <div className="success-body">
      <span className="success-theme">{story.theme}</span>
      <h2>{story.name}</h2>
      <blockquote className="success-message">{story.message}</blockquote>
      <p className="success-learn">{story.learn}</p>
      {children}
      <a className="success-link" href={youtubeWatch(story.videoId)} target="_blank" rel="noreferrer">
        Abrir en YouTube <ArrowUpRight size={14} />
      </a>
    </div>
  </article>;
}

export default function StudentSuccess({ onOffers, onPractice }: { onOffers: () => void; onPractice: () => void }) {
  // Solo se carga el reproductor del vídeo que se abre: trece iframes a la vez no aportan nada y
  // mandan datos a YouTube sin que nadie lo haya pedido.
  const [playing, setPlaying] = useState<string | null>(null);
  // Cuántas lleva enviadas. Sin sesión o sin lectura no se dice ninguna cifra.
  const [sent, setSent] = useState<number | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    fetch('/api/student/progress?days=7', { cache: 'no-store', signal: ctl.signal }).then(r => r.ok ? r.json() : null).then((data: { journey?: { sent_total: number } | null } | null) => { if (data?.journey) setSent(data.journey.sent_total); }).catch(() => undefined);
    return () => ctl.abort();
  }, []);
  const featured = storyOfTheWeek(), card = (story: SuccessStory, extra?: React.ReactNode) => <StoryCard key={story.id} story={story} playing={playing === story.id} onPlay={() => setPlaying(playing === story.id ? null : story.id)}>{extra}</StoryCard>;
  return <section className="success">
    <header className="success-head"><h1>Ellas estaban donde tú estás.</h1></header>
    <div className="success-grid">
      {card(featured, <div className="success-next">
        <p>{sent === null ? 'Ahora te toca a ti.' : sent === 0 ? 'Tu historia empieza con la primera candidatura.' : `Tú ya has enviado ${sent}. La siguiente es la ${sent + 1}.`}</p>
        <div className="fm-go"><button type="button" className="primary" onClick={onOffers}>{sent === 0 ? 'Elegir mi primera oferta' : 'Elegir mi siguiente oferta'}<ArrowRight size={16} aria-hidden="true" /></button><button type="button" onClick={onPractice}>Practicar antes</button></div>
      </div>)}
      {SUCCESS_STORIES.filter(story => story.id !== featured.id).map(story => card(story))}
    </div>
    <p className="success-note">Sus resultados son suyos y no están garantizados: dependen del esfuerzo, el contexto y la constancia de cada persona.</p>
  </section>;
}
