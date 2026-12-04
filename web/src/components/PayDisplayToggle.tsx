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
      className="inline-flex shrink-0 items-center rounded-lg bg-[#0b1120] p-0.5 ring-1 ring-white/10"
    >
      {([['pretax', '세전', false], ['aftertax', '세후', true]] as const).map(([id, label, afterTax]) => (
        <button
          key={id}
          id={`${idPrefix}-${id}`}
          type="button"
          aria-pressed={showAfterTax === afterTax}
          onClick={() => onShowAfterTaxChange(afterTax)}
          className={`min-h-11 min-w-11 whitespace-nowrap rounded-md px-1.5 text-[11px] font-bold transition ${
            showAfterTax === afterTax
              ? 'bg-sky-500/20 text-sky-300 ring-1 ring-inset ring-sky-400/50'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
