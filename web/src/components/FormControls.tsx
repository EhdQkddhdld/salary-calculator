import { useBackOverlay } from './backNavigation';
import { useEffect, useId, useRef, useState } from 'react';
import { formatKoreanWonReadable } from '../domain/formatters';

const commaFmt = new Intl.NumberFormat('ko-KR');

/**
 * 천단위 콤마 자동 포맷 + 한글 금액 미리보기(예: 225만원) 지원 정수 금액 입력 컴포넌트
 */
export function MoneyInput({
  label,
  value,
  onChange,
  placeholder = '0',
  showReadable = true,
  compact = false,
}: {
  label: string;
  value: number;
  onChange: (nextWon: number) => void;
  placeholder?: string;
  showReadable?: boolean;
  compact?: boolean;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const displayValue = value > 0 ? commaFmt.format(Math.round(value)) : '';
  const readable = showReadable && value >= 10_000 ? formatKoreanWonReadable(value) : '';

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={inputId} className="block text-[11px] font-medium text-slate-400">{label}</label>
        {readable && (
          <span className="truncate text-caption font-semibold text-sky-400/90">{readable}</span>
        )}
      </div>
      <input
        id={inputId}
        ref={inputRef}
        type="text"
        inputMode="numeric"
        value={displayValue}
        placeholder={placeholder}
        onChange={(e) => {
          const rawVal = e.target.value;
          const caret = e.target.selectionStart ?? rawVal.length;
          const digitsBeforeCaret = rawVal.slice(0, caret).replace(/[^0-9]/g, '').length;
          const digits = rawVal.replace(/[^0-9]/g, '');
          if (!digits) {
            onChange(0);
            return;
          }
          const num = Math.min(Number(digits), 9_999_999_999);
          if (Number.isFinite(num)) {
            onChange(num);
            const nextFormatted = commaFmt.format(Math.round(num));
            window.requestAnimationFrame(() => {
              const el = inputRef.current;
              if (!el || document.activeElement !== el) return;
              let seen = 0;
              let pos = nextFormatted.length;
              for (let i = 0; i < nextFormatted.length; i++) {
                if (seen >= digitsBeforeCaret) {
                  pos = i;
                  break;
                }
                if (nextFormatted[i] >= '0' && nextFormatted[i] <= '9') seen++;
              }
              if (seen >= digitsBeforeCaret && pos === nextFormatted.length) pos = nextFormatted.length;
              el.setSelectionRange(pos, pos);
            });
          }
        }}
        className={`mt-1 w-full rounded-xl bg-[#0b1120] px-3 tabular-nums text-white ring-1 ring-white/10 placeholder:text-slate-500 focus:outline-none focus:ring-sky-400 ${
          compact ? 'py-2 text-xs' : 'py-2.5 text-sm'
        }`}
      />
    </div>
  );
}

/**
 * 소수점(.) 입력 중 커서/소수점이 사라지지 않도록 문자열 상태를 유지하는 실수/정수 입력 컴포넌트
 */
export function DecimalInput({
  label,
  value,
  onChange,
  placeholder = '0',
  integerOnly = false,
  suffix,
  compact = false,
  maxDecimals,
}: {
  label: string;
  value: number;
  onChange: (nextVal: number) => void;
  placeholder?: string;
  integerOnly?: boolean;
  suffix?: string;
  compact?: boolean;
  maxDecimals?: number;
}) {
  const inputId = useId();
  const formatProp = (n: number) => {
    if (!Number.isFinite(n) || n === 0) return '';
    if (maxDecimals !== undefined) {
      return Number(n.toFixed(maxDecimals)).toString();
    }
    return String(n);
  };

  const [text, setText] = useState(() => formatProp(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(formatProp(value));
    }
  }, [value, focused]);

  return (
    <div>
      <label htmlFor={inputId} className="block text-[11px] font-medium text-slate-400">{label}</label>
      <div className="relative mt-1">
        <input
          id={inputId}
          type="text"
          inputMode={integerOnly ? 'numeric' : 'decimal'}
          value={text}
          placeholder={placeholder}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            const cleaned = text.replace(/,/g, '').trim();
            const parsed = cleaned === '' ? 0 : Number(cleaned);
            const safe = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
            onChange(integerOnly ? Math.trunc(safe) : safe);
            setText(formatProp(integerOnly ? Math.trunc(safe) : safe));
          }}
          onChange={(e) => {
            const raw = e.target.value;
            const nativeEvent = e.nativeEvent as InputEvent | undefined;
            if (nativeEvent?.isComposing) {
              setText(raw);
              return;
            }
            const cleaned = integerOnly ? raw.replace(/[^0-9]/g, '') : raw.replace(/[^0-9.]/g, '');
            const pattern = integerOnly ? /^[0-9]*$/ : /^[0-9]*\.?[0-9]*$/;
            if (!pattern.test(cleaned)) return;
            setText(cleaned);
            if (cleaned === '' || cleaned === '.') {
              onChange(0);
              return;
            }
            // 끝이 '.'일 때는 타이핑 중이므로 기존 정수값만 반영하고 text는 그대로 유지
            const parsed = Number(cleaned);
            if (Number.isFinite(parsed) && parsed >= 0) {
              onChange(integerOnly ? Math.trunc(parsed) : parsed);
            }
          }}
          className={`w-full rounded-xl bg-[#0b1120] px-3 tabular-nums text-white ring-1 ring-white/10 placeholder:text-slate-500 focus:outline-none focus:ring-sky-400 ${
            suffix ? 'pr-10' : ''
          } ${compact ? 'py-2 text-xs' : 'py-2.5 text-sm'}`}
        />
        {suffix && (
          <span
            aria-hidden="true"
            className={`decimal-suffix-preview pointer-events-none absolute inset-x-3 top-1/2 flex -translate-y-1/2 items-baseline gap-1 ${compact ? 'text-xs' : 'text-sm'}`}
          >
            <span className="invisible max-w-[calc(100%-1.75rem)] overflow-hidden whitespace-pre tabular-nums">
              {text || placeholder}
            </span>
            <span className="shrink-0 text-xs text-slate-400">{suffix}</span>
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * 모바일 네이티브 스타일 토글 스위치
 */
export function ToggleSwitch({
  label,
  description,
  checked,
  onChange,
  inList = false,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  inList?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`flex w-full items-center justify-between gap-3 py-3 text-left transition active:scale-[0.995] ${inList ? 'min-h-12 px-3' : 'rounded-xl bg-[#0b1120] px-3.5'}`}
    >
      <div className="min-w-0 flex-1">
        <div className={`text-xs font-semibold text-slate-200 ${inList ? 'app-wrap' : ''}`}>{label}</div>
        {description && <div className="app-help mt-1">{description}</div>}
      </div>
      <span
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-emerald-500' : 'bg-slate-700'
        }`}
      >
        <span
          className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5.5' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
}

/**
 * WebView 친화적 커스텀 확인 모달 (브라우저 기본 window.confirm 대체)
 */
export function ConfirmModal({
  title,
  message,
  confirmLabel = '확인',
  cancelLabel = '취소',
  danger = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const overlay = useBackOverlay(onCancel);
  return (
    <div ref={overlay} className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-5">
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-sm rounded-2xl bg-[#111827] p-5 shadow-2xl ring-1 ring-white/12">
        <h3 className="text-base font-bold text-white">{title}</h3>
        <p className="app-help mt-2">{message}</p>
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-slate-200 hover:bg-slate-700"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-xl py-2.5 text-xs font-bold ${
              danger
                ? 'bg-rose-600 text-white hover:bg-rose-500'
                : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
