export default function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="inline-flex items-center gap-3 select-none">
      {/* Architectural intersecting-line & square mark */}
      <div className="relative h-7 w-10 flex items-center justify-center shrink-0">
        <span className="absolute inset-x-0 top-[9px] h-px bg-slate-900 dark:bg-zinc-200" />
        <span className="absolute inset-x-0 bottom-[7px] h-px bg-slate-900 dark:bg-zinc-200" />
        <span className="absolute inset-y-0 left-[11px] w-px bg-slate-900 dark:bg-zinc-200" />
        <span className="absolute inset-y-0 right-[11px] w-px bg-slate-900 dark:bg-zinc-200" />
        <span className="relative h-[11px] w-[16px] bg-[#699cd3] border border-slate-900 dark:border-zinc-100" />
      </div>

      {!compact && (
        <span className="text-[13px] font-medium tracking-[0.22em] uppercase text-slate-900 dark:text-zinc-100">
          CF<span className="text-[#4a7eb6] dark:text-[#78ace3]">Collab</span>
        </span>
      )}
    </div>
  );
}
