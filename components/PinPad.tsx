"use client";

interface PinPadProps {
  value: string;
  onChange: (v: string) => void;
  onSubmit?: () => void;
  length?: number;
  disabled?: boolean;
  submitLabel?: string;
  variant?: "light" | "glass";
}

export function PinPad({
  value,
  onChange,
  onSubmit,
  length = 4,
  disabled = false,
  submitLabel = "دخول",
  variant = "light",
}: PinPadProps) {
  const glass = variant === "glass";
  const press = (d: string) => {
    if (disabled || value.length >= length) return;
    onChange(value + d);
  };
  const back = () => {
    if (disabled) return;
    onChange(value.slice(0, -1));
  };

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  const keyClass = glass
    ? "h-16 rounded-xl bg-white/15 backdrop-blur-md border border-white/30 text-2xl font-semibold text-white active:scale-95 active:bg-white/30 transition disabled:opacity-40"
    : "h-16 rounded-xl bg-white/15 backdrop-blur-md border border-white/30 text-2xl font-semibold text-white shadow-sm active:scale-95 active:bg-white/30 transition disabled:opacity-40";

  return (
    <div className="w-full max-w-xs mx-auto">
      <div className="flex justify-center gap-3 mb-6" dir="ltr">
        {Array.from({ length }).map((_, i) => (
          <span
            key={i}
            className={`w-4 h-4 rounded-full border-2 transition ${
              i < value.length
                ? "bg-white/70 border-white/70"
                : "border-white/40"
            }`}
          />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3">
        {keys.map((k) => (
          <button key={k} type="button" onClick={() => press(k)} disabled={disabled} className={keyClass}>
            {k}
          </button>
        ))}
        <button
          type="button"
          onClick={back}
          disabled={disabled}
          className={
            glass
              ? "h-16 rounded-xl bg-white/15 backdrop-blur-md border border-white/30 text-xl font-semibold text-white/80 active:scale-95 transition disabled:opacity-40"
              : "h-16 rounded-xl bg-white/15 backdrop-blur-md border border-white/30 text-xl font-semibold text-white/80 active:scale-95 transition disabled:opacity-40"
          }
        >
          ⌫
        </button>
        <button type="button" onClick={() => press("0")} disabled={disabled} className={keyClass}>
          0
        </button>
        <button
          type="button"
          onClick={onSubmit}
          disabled={disabled || value.length !== length}
          className={
            glass
              ? "h-16 rounded-xl bg-primary-500/60 backdrop-blur-xl border border-primary-300/40 text-white text-lg font-semibold active:scale-95 transition disabled:opacity-40"
              : "h-16 rounded-xl bg-primary-500/60 backdrop-blur-xl border border-primary-300/40 text-white text-lg font-semibold active:scale-95 transition disabled:opacity-40"
          }
        >
          {submitLabel}
        </button>
      </div>
    </div>
  );
}
