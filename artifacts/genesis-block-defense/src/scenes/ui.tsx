import type { ReactNode } from 'react';
import { X } from 'lucide-react';

export const fmt = (n: number, d = 0) =>
  n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

export function Section({ title, icon, children, right }: { title: string; icon?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="border-t border-[var(--line)] pt-3 mt-3 first:border-0 first:mt-0 first:pt-0">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2 label">{icon}{title}</div>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Stat({ k, v, color }: { k: string; v: ReactNode; color?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 text-[12px] py-[2px]">
      <span className="text-[hsl(var(--muted-foreground))]">{k}</span>
      <span className="mono font-medium" style={{ color }}>{v}</span>
    </div>
  );
}

export function ModalShell({ children, onClose, width = 560, accent = 'var(--cyan)', testid }: { children: ReactNode; onClose?: () => void; width?: number; accent?: string; testid: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto bg-[rgba(3,6,12,.72)]" data-testid={testid}>
      <div className="panel rise w-full max-h-[92dvh] overflow-y-auto p-5" style={{ maxWidth: width, borderColor: accent }}>
        {onClose && (
          <button className="absolute top-3 right-3 text-[hsl(var(--muted-foreground))] hover:text-white" onClick={onClose} data-testid={`button-close-${testid}`}>
            <X size={16} />
          </button>
        )}
        {children}
      </div>
    </div>
  );
}
