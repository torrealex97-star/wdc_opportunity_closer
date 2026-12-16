'use client';
import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from 'lucide-react';
import { BLOCK_HINTS, BLOCK_LABELS, PALETTE_FOR, makeBlock, moveBlock, removeBlock, updateBlock, type EmailBlock, type EmailBlockType } from '../lib/emailBlocks';
import type { EmailKey, EmailVariable } from '../lib/emailTemplates';

// Editor visual sin HTML: añadir bloques, escribir texto y reordenar arrastrando (o con los botones subir/bajar,
// que también funcionan con teclado y en móvil). El HTML de marca se genera solo.
export default function EmailBlockEditor({ emailKey, blocks, variables, disabled, onChange }: {
  emailKey: EmailKey; blocks: EmailBlock[]; variables: EmailVariable[]; disabled: boolean; onChange: (blocks: EmailBlock[]) => void;
}) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [focused, setFocused] = useState<{ id: string; field: 'label' | 'url' | 'text' } | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement | HTMLTextAreaElement>());

  function insertVar(name: string) {
    if (disabled || !focused) return;
    const el = inputs.current.get(`${focused.id}:${focused.field}`);
    const current = blocks.find(item => item.id === focused.id);
    if (!el || !current) return;
    const value = String(current[focused.field] ?? '');
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? start;
    const token = `{{${name}}}`;
    const next = value.slice(0, start) + token + value.slice(end);
    onChange(updateBlock(blocks, focused.id, { [focused.field]: next }));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + token.length, start + token.length); });
  }

  const register = (key: string, el: HTMLInputElement | HTMLTextAreaElement | null) => {
    if (el) inputs.current.set(key, el); else inputs.current.delete(key);
  };

  return <div className="email-block-editor" data-testid="email-block-editor">
    <div className="email-block-palette" role="group" aria-label="Añadir bloque">
      <span className="eyebrow">AÑADIR BLOQUE</span>
      <div>
        {PALETTE_FOR[emailKey].map(type => <button key={type} type="button" disabled={disabled} title={BLOCK_HINTS[type]} onClick={() => onChange([...blocks, makeBlock(type)])}><Plus size={13} /> {BLOCK_LABELS[type]}</button>)}
      </div>
    </div>

    {!disabled && <div>
      <span className="eyebrow">VARIABLES</span>
      <div className="email-vars" role="group" aria-label="Variables para el bloque seleccionado">
        {variables.map(v => <button key={v.name} type="button" disabled={!focused} title={focused ? v.label : 'Pulsa primero en un texto del bloque'} onClick={() => insertVar(v.name)}>{`{{${v.name}}}`}</button>)}
      </div>
      <p className="card-meta">{focused ? 'Pulsa una variable para insertarla donde está el cursor.' : 'Pulsa en un texto, asunto o enlace de un bloque y luego en una variable para insertarla.'}</p>
    </div>}

    <ol className="email-block-list">
      {blocks.map((item, index) => {
        const label = BLOCK_LABELS[item.type];
        const text = item.text ?? '', fieldLabel = item.label ?? '', url = item.url ?? '';
        return <li key={item.id} className={`email-block-card ${dragIndex === index ? 'is-dragging' : ''}`}
          onDragOver={e => { if (!disabled && dragIndex !== null) e.preventDefault(); }}
          onDrop={e => { e.preventDefault(); if (!disabled && dragIndex !== null && dragIndex !== index) onChange(moveBlock(blocks, dragIndex, index)); setDragIndex(null); }}>
          <div className="email-block-head">
            <span className="email-block-handle" role="img" aria-label={`Arrastrar bloque ${label}`} title={disabled ? label : 'Arrastra para reordenar'} draggable={!disabled}
              onDragStart={e => { setDragIndex(index); if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(index)); } }}
              onDragEnd={() => setDragIndex(null)}><GripVertical size={16} aria-hidden="true" /></span>
            <strong>{label}</strong>
            <span className="email-block-tools">
              <button type="button" disabled={disabled || index === 0} aria-label={`Subir ${label}`} title="Subir" onClick={() => onChange(moveBlock(blocks, index, index - 1))}><ArrowUp size={14} /></button>
              <button type="button" disabled={disabled || index === blocks.length - 1} aria-label={`Bajar ${label}`} title="Bajar" onClick={() => onChange(moveBlock(blocks, index, index + 1))}><ArrowDown size={14} /></button>
              <button type="button" disabled={disabled} aria-label={`Quitar ${label}`} title="Quitar bloque" onClick={() => onChange(removeBlock(blocks, item.id))}><Trash2 size={14} /></button>
            </span>
          </div>
          {(item.type === 'heading' || item.type === 'paragraph' || item.type === 'note') && <label>
            {item.type === 'heading' ? 'Texto del título' : item.type === 'note' ? 'Texto de la nota' : 'Texto del párrafo'}
            <textarea rows={item.type === 'heading' ? 2 : 3} value={text} disabled={disabled} placeholder={BLOCK_HINTS[item.type]}
              ref={el => register(`${item.id}:text`, el)}
              onFocus={e => { setFocused({ id: item.id, field: 'text' }); register(`${item.id}:text`, e.currentTarget); }}
              onChange={e => onChange(updateBlock(blocks, item.id, { text: e.target.value }))} />
          </label>}
          {(item.type === 'button' || item.type === 'link') && <>
            <label>{item.type === 'button' ? 'Texto del botón' : 'Texto del enlace'}
              <input value={fieldLabel} disabled={disabled} placeholder={item.type === 'button' ? 'Entrar en mi espacio' : 'Darme de baja'} maxLength={120}
                ref={el => register(`${item.id}:label`, el)}
                onFocus={e => { setFocused({ id: item.id, field: 'label' }); register(`${item.id}:label`, e.currentTarget); }}
                onChange={e => onChange(updateBlock(blocks, item.id, { label: e.target.value }))} />
            </label>
            <label>Enlace (a dónde lleva)
              <input value={url} disabled={disabled} placeholder="https://… o {{portal_url}}" maxLength={1000}
                ref={el => register(`${item.id}:url`, el)}
                onFocus={e => { setFocused({ id: item.id, field: 'url' }); register(`${item.id}:url`, e.currentTarget); }}
                onChange={e => onChange(updateBlock(blocks, item.id, { url: e.target.value }))} />
            </label>
          </>}
          {item.type === 'divider' && <p className="card-meta">Línea fina para separar dos partes del correo.</p>}
          {item.type === 'offers' && <p className="card-meta">Lista automática de las ofertas del aviso: se rellena sola con el título, la empresa, la retribución, el lugar y el enlace de cada oferta aprobada.</p>}
        </li>;
      })}
    </ol>
    {!blocks.length && <p className="card-meta">Este correo no tiene bloques. Añade el primero con los botones de arriba.</p>}
  </div>;
}
