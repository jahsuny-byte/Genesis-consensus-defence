import { useState } from 'react';
import { Copy, Download, HardDriveDownload, HardDriveUpload, Upload } from 'lucide-react';
import type { GameEngine } from '@/core/state';
import { ModalShell } from './ui';

const KEY = 'genesis-block-defense:quicksave';

export function DebugSaveModal({ engine, onClose }: { engine: GameEngine; onClose: () => void }) {
  const [json] = useState(() => engine.toJSON());
  const [input, setInput] = useState('');
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);

  const load = (text: string) => {
    try { engine.loadFromJSON(text); onClose(); } catch (err) { setMsg({ t: (err as Error).message, ok: false }); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `genesis-save-w${engine.state.wave}.json`; a.click(); URL.revokeObjectURL(url);
  };

  return (
    <ModalShell testid="modal-save" onClose={onClose} width={640}>
      <div className="serif text-[20px] font-bold tracking-[.1em]">STATE SNAPSHOT</div>
      <div className="label mt-3 mb-1">Current state ({(json.length / 1024).toFixed(1)} KB)</div>
      <textarea readOnly value={json} className="w-full h-28 mono text-[10px] bg-[#060a12] border border-[var(--line)] p-2 resize-none" data-testid="text-save-json" />
      <div className="flex flex-wrap gap-1.5 mt-2">
        <button className="btn btn-sm" onClick={() => navigator.clipboard.writeText(json).then(() => setMsg({ t: 'Copied to clipboard', ok: true }))} data-testid="button-copy-json"><Copy size={12} />Copy</button>
        <button className="btn btn-sm" onClick={download} data-testid="button-download-json"><Download size={12} />Download</button>
        <button className="btn btn-sm" onClick={() => { localStorage.setItem(KEY, json); setMsg({ t: 'Quick-saved to localStorage', ok: true }); }} data-testid="button-quicksave"><HardDriveDownload size={12} />Quick-save</button>
        <button className="btn btn-sm" onClick={() => { const s = localStorage.getItem(KEY); if (s) load(s); else setMsg({ t: 'No quick-save found', ok: false }); }} data-testid="button-quickload"><HardDriveUpload size={12} />Quick-load</button>
      </div>
      <div className="label mt-4 mb-1">Load from JSON</div>
      <textarea value={input} onChange={(e) => setInput(e.target.value)} placeholder="Paste a save payload..." className="w-full h-28 mono text-[10px] bg-[#060a12] border border-[var(--line)] p-2 resize-none" data-testid="input-load-json" />
      <div className="flex items-center justify-between mt-2">
        <span className="mono text-[11px]" style={{ color: msg ? (msg.ok ? 'var(--emerald)' : 'var(--danger)') : undefined }}>{msg?.t}</span>
        <button className="btn btn-primary" disabled={!input.trim()} onClick={() => load(input)} data-testid="button-load-json"><Upload size={13} />Load</button>
      </div>
    </ModalShell>
  );
}
