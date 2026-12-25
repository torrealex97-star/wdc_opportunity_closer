'use client';
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export type CopyField = { key: string; label: string; value: string };
// Lo que piden los formularios, a un toque: se copia y se marca, para que sepa por dónde va.
export default function CopyChips({ fields }: { fields: CopyField[] }) {
  const [copied, setCopied] = useState<string[]>([]); const [failed, setFailed] = useState(false);
  if (!fields.length) return null;
  const copy = (field: CopyField) => { setFailed(false); navigator.clipboard?.writeText(field.value).then(() => setCopied(old => [...new Set([...old, field.key])])).catch(() => setFailed(true)); };
  return <div className="chips" data-testid="copy-chips"><p>Toca un dato para copiarlo</p>
    <div>{fields.map(field => <button key={field.key} type="button" className={copied.includes(field.key) ? 'is-on' : undefined} title={field.value} aria-label={`Copiar ${field.label}`} onClick={() => copy(field)}>{copied.includes(field.key) ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}{field.label}</button>)}</div>
    {failed && <p role="alert">Tu navegador no ha dejado copiar. Lo tienes en tu formulario completo.</p>}</div>;
}
