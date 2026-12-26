import { NextRequest } from 'next/server';
import { noStoreJson, studentGate } from '../../../../lib/studentAuth';
import { studentByEmail } from '../../../../lib/students';
import { voiceStatus } from '../../../../lib/voice';
import { dailyVoiceSeconds, voiceGate } from '../../../../lib/voiceQuota';
import { monthSummary, usedSecondsToday } from '../../../../lib/voiceUsage';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// ¿Puede esta alumna usar la voz continua? Hoy siempre «no» salvo que el propietario encienda VOICE_ROLEPLAY y ella tenga consentimiento vigente.
// No abre ninguna sesión de audio: solo informa a la interfaz para que no ofrezca lo que no está disponible.
export async function GET(request: NextRequest) {
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  const limits = { daily_minutes: dailyVoiceSeconds() / 60 };
  if (gate.kind === 'preview') return noStoreJson({ preview: true, enabled: false, reason: 'switch_off', consent: null, limits }, 200, gate.preview.setCookies);
  const auth = gate.auth;
  const row = await studentByEmail(auth.student.email);
  if (!row) return noStoreJson({ detail: 'Tu cuenta no tiene acceso al portal de alumnas.' }, 403, auth.setCookies);
  const status = await voiceStatus(row.id);
  if (!status.enabled) return noStoreJson({ ...status, limits }, 200, auth.setCookies);
  // Con la voz encendida y consentimiento vigente: cuánto queda hoy. Un consumo ilegible NO abre la voz.
  const [used, month] = await Promise.all([usedSecondsToday(row.id), monthSummary()]);
  const voice = voiceGate({ usedSecondsToday: used, spentUsdMonth: month?.spentUsd ?? null });
  return noStoreJson({ ...status, enabled: voice.allowed, reason: voice.allowed ? status.reason : voice.reason, limits: { ...limits, remaining_seconds: voice.remainingSeconds } }, 200, auth.setCookies);
}
