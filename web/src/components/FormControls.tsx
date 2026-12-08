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
        <label htmlFor={inputId} className={`block ${compact ? 'text-caption' : 'text-sm'} text-[var(--text2)]`}>{label}</label>
        {readable && (
          <span className="truncate text-caption text-[var(--text2)]">{readable}</span>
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
        className={`w-full rounded-xl bg-[var(--surface)] tabular-nums text-[var(--text)] placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-[var(--accent)] ${
          compact ? 'mt-1 px-3 py-2 text-xs ring-1 ring-white/10' : 'mt-2 h-14 px-4 text-xl font-semibold'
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
      <label htmlFor={inputId} className={`block ${compact ? 'text-caption' : 'text-sm'} text-[var(--text2)]`}>{label}</label>
      <div className={`relative ${compact ? 'mt-1' : 'mt-2'}`}>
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
          className={`w-full rounded-xl bg-[var(--surface)] px-3 tabular-nums text-[var(--text)] ring-1 ring-white/10 placeholder:text-slate-500 focus:outline-none focus:ring-[var(--accent)] ${
            suffix ? 'pr-10' : ''
          } ${compact ? 'py-2 text-xs' : 'min-h-12 py-2.5 text-base'}`}
        />
        {suffix && (
          <span
            aria-hidden="true"
            className={`decimal-suffix-preview pointer-events-none absolute inset-x-3 top-1/2 flex -translate-y-1/2 items-baseline gap-1 ${compact ? 'text-xs' : 'text-base'}`}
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
      className={`flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left ${inList ? 'px-3' : ''}`}
    >
      <div className="min-w-0 flex-1">
        <div className="app-wrap text-base text-[var(--text)]">{label}</div>
        {description && <div className="ds-cap mt-0.5">{description}</div>}
      </div>
      {/* 스위치 48×28 (spec 7) */}
      <span
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-[var(--accent)]' : 'bg-[var(--line)]'
        }`}
      >
        <span
          className={`inline-block h-[22px] w-[22px] rounded-full transition-transform ${
            checked ? 'translate-x-[23px] bg-[var(--on-accent)]' : 'translate-x-[3px] bg-[var(--text2)]'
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
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-sm rounded-2xl bg-[var(--surface)] p-5 ring-1 ring-white/12">
        <h3 className="text-base font-bold text-white">{title}</h3>
        <p className="app-help mt-2">{message}</p>
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-12 rounded-xl bg-[var(--line)] text-base font-semibold text-[var(--text)]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-12 rounded-xl text-base font-bold ${
              danger
                ? 'text-[var(--ot-over)] ring-1 ring-inset ring-[var(--ot-over)]/60'
                : 'bg-[var(--accent)] text-[var(--on-accent)]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
