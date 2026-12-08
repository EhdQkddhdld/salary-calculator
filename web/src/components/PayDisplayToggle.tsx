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
    <div role="group" aria-label="급여 보기 기준" className="ds-seg">
      {([['pretax', '세전', false], ['aftertax', '세후', true]] as const).map(([id, label, afterTax]) => (
        <button
          key={id}
          id={`${idPrefix}-${id}`}
          type="button"
          aria-pressed={showAfterTax === afterTax}
          onClick={() => onShowAfterTaxChange(afterTax)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
