'use client';

/**
 * Campo de data com calendário que começa na SEGUNDA (o <input type="date"> do
 * navegador começa no domingo e não dá pra mudar). Aceita as mesmas props usadas
 * com o input nativo (value/defaultValue, onChange, onBlur, onKeyDown, min, max,
 * autoFocus, disabled, name), e os handlers recebem `e.target.value` como antes.
 */
import { useEffect, useRef, useState } from 'react';

type EventoData = { target: { value: string }; currentTarget: { value: string }; key?: string; preventDefault: () => void };

type Props = {
  value?: string | null;
  defaultValue?: string | null;
  onChange?: (e: any) => void;
  onBlur?: (e: any) => void;
  onKeyDown?: (e: any) => void;
  min?: string;
  max?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  name?: string;
  required?: boolean;
  id?: string;
  className?: string;
  placeholder?: string;
  'aria-label'?: string;
  title?: string;
};

const SEMANA = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');

function evento(value: string, key?: string): EventoData {
  return { target: { value }, currentTarget: { value }, key, preventDefault: () => {} };
}

export function CampoData(props: Props) {
  const controlado = props.value !== undefined;
  const [interno, setInterno] = useState((props.defaultValue ?? '').slice(0, 10));
  const valor = ((controlado ? props.value : interno) ?? '').slice(0, 10);
  const [aberto, setAberto] = useState(!!props.autoFocus && !props.disabled);
  const base = valor || hojeSP();
  const [mes, setMes] = useState({ a: Number(base.slice(0, 4)), m: Number(base.slice(5, 7)) - 1 });
  const caixa = useRef<HTMLSpanElement>(null);
  const valorRef = useRef(valor);
  valorRef.current = valor;

  useEffect(() => {
    if (!aberto) return;
    const b = valor || hojeSP();
    setMes({ a: Number(b.slice(0, 4)), m: Number(b.slice(5, 7)) - 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  // Clicar fora fecha (como sair do campo).
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(e.target as Node)) fechar();
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  function fechar() {
    setAberto(false);
    if (props.onKeyDown) props.onKeyDown(evento(valorRef.current, 'Escape'));
    else props.onBlur?.(evento(valorRef.current));
  }

  function escolher(d: string) {
    if (!controlado) setInterno(d);
    valorRef.current = d;
    setAberto(false);
    props.onChange?.(evento(d));
    props.onBlur?.(evento(d));
  }

  const primeiro = new Date(Date.UTC(mes.a, mes.m, 1, 12));
  const recuo = (primeiro.getUTCDay() + 6) % 7; // segunda = 0
  const dias = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(Date.UTC(mes.a, mes.m, 1 - recuo + i, 12));
    return { iso: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, doMes: d.getUTCMonth() === mes.m };
  });
  const semanas = dias.slice(35).some((d) => d.doMes) ? 6 : 5;
  const hoje = hojeSP();
  const fora = (d: string) => (props.min && d < props.min) || (props.max && d > props.max);
  const mudarMes = (n: number) => setMes(({ a, m }) => ({ a: a + Math.floor((m + n) / 12), m: (((m + n) % 12) + 12) % 12 }));

  return (
    <span ref={caixa} className={/\bw-full\b/.test(props.className ?? '') ? 'relative block w-full' : 'relative inline-block'}>
      {props.name && <input type="hidden" name={props.name} value={valor} required={props.required} />}
      <button
        type="button"
        id={props.id}
        disabled={props.disabled}
        aria-label={props['aria-label']}
        title={props.title}
        onClick={() => (aberto ? fechar() : setAberto(true))}
        onKeyDown={(e) => {
          if (e.key === 'Escape') fechar();
          else props.onKeyDown?.(evento(valor, e.key));
        }}
        className={`${props.className ?? ''} inline-flex items-center gap-1.5 text-left`}
      >
        <span className={valor ? '' : 'text-[#8A8A90]'}>{valor ? fmt(valor) : props.placeholder ?? 'dd/mm/aaaa'}</span>
        <span aria-hidden className="ml-auto text-[11px] opacity-60">📅</span>
      </button>
      {aberto && (
        <div
          role="dialog"
          onKeyDown={(e) => e.key === 'Escape' && fechar()}
          className="absolute left-0 top-[calc(100%+4px)] z-[80] w-[252px] rounded-[12px] border border-[#E9E9EB] bg-white p-3 text-[#111113] shadow-[0_8px_28px_rgba(0,0,0,0.14)]"
        >
          <div className="mb-2 flex items-center justify-between">
            <b className="text-[13px]">
              {MESES[mes.m]} de {mes.a}
            </b>
            <span className="flex gap-1">
              <button type="button" onClick={() => mudarMes(-1)} aria-label="Mês anterior" className="h-7 w-7 rounded-[8px] text-[14px] hover:bg-[#F4F4F5]">
                ‹
              </button>
              <button type="button" onClick={() => mudarMes(1)} aria-label="Próximo mês" className="h-7 w-7 rounded-[8px] text-[14px] hover:bg-[#F4F4F5]">
                ›
              </button>
            </span>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center">
            {SEMANA.map((s, i) => (
              <span key={i} className="py-1 text-[10.5px] font-bold text-[#8A8A90]">
                {s}
              </span>
            ))}
            {dias.slice(0, semanas * 7).map(({ iso, doMes }) => {
              const sel = iso === valor;
              const bloqueado = !!fora(iso);
              return (
                <button
                  key={iso}
                  type="button"
                  disabled={bloqueado}
                  onClick={() => escolher(iso)}
                  className={`h-8 rounded-[8px] text-[12.5px] ${
                    sel
                      ? 'bg-[#111113] font-bold text-white'
                      : iso === hoje
                        ? 'border border-[#111113] font-bold'
                        : doMes
                          ? 'hover:bg-[#F4F4F5]'
                          : 'text-[#B4B4B9] hover:bg-[#F4F4F5]'
                  } ${bloqueado ? 'cursor-not-allowed opacity-30' : ''}`}
                >
                  {Number(iso.slice(8, 10))}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex justify-between text-[12px] font-semibold">
            <button type="button" onClick={() => escolher('')} className="text-[#636369] hover:underline">
              Limpar
            </button>
            <button type="button" onClick={() => !fora(hoje) && escolher(hoje)} className="hover:underline">
              Hoje
            </button>
          </div>
        </div>
      )}
    </span>
  );
}
