export function PayDisplayToggle({
  idPrefix,
  showAfterTax,
  onShowAfterTaxChange,
}: {
  idPrefix: string;
  showAfterTax: boolean;
  onShowAfterTaxChange: (value: boolean) => void;
}) {
  return (
    <div
      role="group"
      aria-label="급여 보기 기준"
      className="inline-flex shrink-0 items-center gap-0.5"
    >
      {([['pretax', '세전', false], ['aftertax', '세후', true]] as const).map(([id, label, afterTax]) => (
        <button
          key={id}
          id={`${idPrefix}-${id}`}
          type="button"
          aria-pressed={showAfterTax === afterTax}
          onClick={() => onShowAfterTaxChange(afterTax)}
          className="inline-flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap text-xs font-bold"
        >
          <span className={`rounded-md px-2.5 py-1.5 transition ${
            showAfterTax === afterTax
              ? 'bg-sky-500/20 text-sky-300 ring-1 ring-inset ring-sky-400/50'
              : 'text-slate-400 hover:text-slate-200'
          }`}>
            {label}
          </span>
        </button>
      ))}
    </div>
  );
}
