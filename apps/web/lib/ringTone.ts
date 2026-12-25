// Tono de llamada español (425 Hz, segundo y medio sí, tres no) mientras se conecta. Se genera en el navegador: sin archivo y sin red.
export function startRing(): () => void {
  try {
    const audio = new AudioContext(), tone = audio.createOscillator(), volume = audio.createGain();
    tone.frequency.value = 425; volume.gain.value = 0; tone.connect(volume).connect(audio.destination); tone.start();
    for (let i = 0; i < 8; i++) { const at = audio.currentTime + 0.2 + i * 4.5; volume.gain.setTargetAtTime(0.05, at, 0.02); volume.gain.setTargetAtTime(0, at + 1.5, 0.02); }
    let stopped = false;
    return () => { if (stopped) return; stopped = true; void audio.close().catch(() => undefined); };
  } catch { return () => undefined; }
}
