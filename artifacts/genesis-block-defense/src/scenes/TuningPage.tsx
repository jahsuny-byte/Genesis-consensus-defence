import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Lock, LockOpen, Play, RotateCcw, Save, Trash2, Upload, X } from 'lucide-react';
import type { GameEngine } from '@/core/state';
import { LINKS, PARAMS, SECTIONS, type TuneParam } from '@/tuning/params';
import {
  DEFAULTS,
  applyTuning,
  bakeLinks,
  defaultState,
  deletePreset,
  effectiveValue,
  exportJson,
  linkFactor,
  listPresets,
  loadSaved,
  normalize,
  saveCurrent,
  savePreset,
  setEffective,
  type TuneState,
} from '@/tuning/store';
import { computeReadouts, type WaveReadout } from '@/tuning/readouts';
import type { SimResult } from '@/tuning/sim';
import { computeWaveBalance, fitHpCurve, type WaveBalanceRow } from '@/tuning/balance';
import { BALANCE_CONFIG } from '@/data/balance';
import type { DifficultyPresetId } from '@/data/bannerRules';

const fmt = (v: number, d = 2) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : Number(v.toFixed(d)).toString());

function NumberField({ value, step, onChange, width = 72 }: { value: number; step: number; onChange: (v: number) => void; width?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <input
      type="number"
      className="mono text-[11px] bg-[#060a12] border border-[var(--line)] px-1.5 h-6"
      style={{ width }}
      value={text}
      step={step}
      onChange={(e) => {
        setText(e.target.value);
        const v = Number(e.target.value);
        if (e.target.value !== '' && Number.isFinite(v)) onChange(v);
      }}
      onBlur={() => setText(String(value))}
    />
  );
}

function LinkRow({ id, label, help, value, members, master, onChange }: { id: string; label: string; help: string; value: number; members: Record<string, number>; master?: boolean; onChange: (v: number) => void }) {
  const names = master ? `${Object.keys(members).length} values (hover a value to see its links)` : Object.entries(members)
    .map(([pid, e]) => `${PARAMS.find((p) => p.id === pid)?.label ?? pid} ${e > 0 ? '+' : '−'}`)
    .join(', ');
  return (
    <div className="py-1.5 border-b border-[var(--line)]" data-testid={`link-${id}`}>
      <div className="flex items-center gap-2">
        <span className="text-[12px] font-semibold flex-1" title={help}>{label}</span>
        <NumberField value={Number(value.toFixed(3))} step={0.05} onChange={(v) => onChange(Math.max(0.05, v))} width={64} />
        <button className="btn btn-sm !h-6 !px-1.5" title="Reset to 1" onClick={() => onChange(1)}><RotateCcw size={11} /></button>
      </div>
      <input
        type="range"
        className="w-full"
        min={-2}
        max={2}
        step={0.01}
        value={Math.log2(value)}
        onChange={(e) => onChange(Number(Math.pow(2, Number(e.target.value)).toFixed(3)))}
      />
      <div className="text-[10px] opacity-60 leading-tight">{help} Moves: {names}.</div>
    </div>
  );
}

function ParamRow({ p, s, set }: { p: TuneParam; s: TuneState; set: (n: TuneState) => void }) {
  const v = effectiveValue(s, p.id);
  const f = linkFactor(s, p.id);
  const locked = !!s.locks[p.id];
  const changed = v !== DEFAULTS[p.id];
  const linked = LINKS.filter((l) => l.members[p.id]).map((l) => l.label);
  return (
    <div className="py-1 border-b border-[var(--line)]/50" data-testid={`param-${p.id}`}>
      <div className="flex items-center gap-1.5">
        <span className="text-[12px] flex-1 min-w-0 truncate" title={(p.help ?? '') + (linked.length ? `\nLinked: ${linked.join(', ')}` : '')} style={{ color: changed ? 'var(--amber)' : undefined }}>
          {p.label}
          {p.nextMatch && <span className="ml-1 text-[9px] mono opacity-60">NEXT MATCH</span>}
        </span>
        {f !== 1 && <span className="mono text-[10px] text-[var(--cyan)]" title="Combined link factor">x{fmt(f, 2)}</span>}
        <NumberField value={v} step={p.step} onChange={(x) => set(setEffective(s, p.id, x))} />
        <button
          className={`btn btn-sm !h-6 !px-1.5 ${locked ? 'btn-on' : ''}`}
          title={locked ? 'Locked: links do not move this' : 'Unlocked: links move this'}
          disabled={!linked.length}
          onClick={() => set({ ...s, locks: { ...s.locks, [p.id]: !locked }, base: { ...s.base, [p.id]: locked ? s.base[p.id] : v } })}
        >
          {locked ? <Lock size={11} /> : <LockOpen size={11} />}
        </button>
        <button className="btn btn-sm !h-6 !px-1.5" title={`Default ${DEFAULTS[p.id]}`} onClick={() => set(setEffective(s, p.id, DEFAULTS[p.id]))}><RotateCcw size={11} /></button>
      </div>
      <input type="range" className="w-full" min={p.min} max={p.max} step={p.step} value={v} onChange={(e) => set(setEffective(s, p.id, Number(e.target.value)))} />
    </div>
  );
}

function Chart({ rows }: { rows: WaveReadout[] }) {
  const W = 460;
  const H = 150;
  const pad = 26;
  if (!rows.length) return null;
  const x = (i: number) => pad + (i / Math.max(1, rows.length - 1)) * (W - pad - 8);
  const lr = (r: number) => Math.max(-2, Math.min(2, Math.log10(Math.max(1e-3, r))));
  const y = (v: number) => 8 + ((2 - v) / 4) * (H - 30);
  const maxSec = Math.max(...rows.map((r) => r.waveSec), 1);
  const ys = (v: number) => 8 + (1 - v / maxSec) * (H - 30);
  const line = (f: (r: WaveReadout) => number) => rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${f(r).toFixed(1)}`).join('');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" data-testid="tuning-chart">
      {[-2, -1, 0, 1, 2].map((v) => (
        <g key={v}>
          <line x1={pad} x2={W - 8} y1={y(v)} y2={y(v)} stroke="currentColor" opacity={v === 0 ? 0.5 : 0.12} />
          <text x={2} y={y(v) + 3} fontSize={9} fill="currentColor" opacity={0.6}>{v === 0 ? '1x' : `${Math.pow(10, v)}`}</text>
        </g>
      ))}
      <path d={line((r) => y(lr(r.powerRatio)))} fill="none" stroke="var(--emerald)" strokeWidth={2} />
      <path d={line((r) => ys(r.waveSec))} fill="none" stroke="var(--amber)" strokeWidth={1.5} strokeDasharray="4 3" />
      {rows.map((r, i) => (i % 5 === 4 || i === 0 ? <text key={i} x={x(i) - 4} y={H - 8} fontSize={9} fill="currentColor" opacity={0.6}>{r.wave}</text> : null))}
    </svg>
  );
}

function ChartLegend({ rows }: { rows: WaveReadout[] }) {
  const maxSec = Math.max(...rows.map((r) => r.waveSec), 1);
  return (
    <div className="flex flex-wrap gap-4 text-[10px] mono mb-1">
      <span style={{ color: 'var(--emerald)' }}>— tower power / creep EHP (log, 1x line = can clear)</span>
      <span style={{ color: 'var(--amber)' }}>- - wave length (top = {fmt(maxSec, 0)}s)</span>
    </div>
  );
}

const SNAP_WAVES = [1, 3, 5, 10, 15, 20, 30];

const pressureColor = (r: WaveBalanceRow) => {
  const x = r.pressure / r.targetPressure;
  return x > 1.15 ? 'var(--danger)' : x < 0.85 ? 'var(--amber)' : 'var(--emerald)';
};
const BALANCE_ROWS: { label: string; help: string; get: (r: WaveBalanceRow) => string; color?: (r: WaveBalanceRow) => string }[] = [
  { label: 'Max hash held', help: 'Starting hash plus all hash income before this wave, minus upkeep', get: (r) => fmt(r.maxHash, 0) },
  { label: 'Hash income / wave', help: 'Best-case hash production this wave', get: (r) => fmt(r.hashIncome, 0) },
  { label: 'Towers', help: 'Level-1 towers the held hash buys, capped by cells in range of the path', get: (r) => fmt(r.towers, 0) },
  { label: 'Potential DPS', help: 'All those towers firing, with chain, splash and pierce factors', get: (r) => fmt(r.potentialDps, 0) },
  { label: 'Fire time', help: 'Seconds creeps are in range of the towers', get: (r) => `${fmt(r.busySec, 1)}s` },
  { label: 'Potential damage', help: 'Potential DPS × fire time', get: (r) => fmt(r.potentialDamage, 0) },
  { label: 'Wave EHP', help: 'Total effective HP of the wave (armor, evasion, shields)', get: (r) => fmt(r.waveEhp, 0) },
  { label: 'Pressure', help: 'Wave EHP / potential damage', get: (r) => fmt(r.pressure, 2), color: pressureColor },
  { label: 'Target pressure', help: 'Set per difficulty in Wave balance', get: (r) => fmt(r.targetPressure, 2) },
  { label: 'Base HP now', help: 'Current wave baseline HP', get: (r) => fmt(r.currentBaseHp, 0) },
  { label: 'Base HP for target', help: 'Baseline HP that would hit the target pressure', get: (r) => fmt(r.targetBaseHp, 0) },
];


const READOUT_ROWS: { label: string; get: (r: WaveReadout) => string; help?: string }[] = [
  { label: 'Creeps', get: (r) => fmt(r.creeps, 0) },
  { label: 'Path cells (mempool to leak)', get: (r) => fmt(r.pathCells, 0) },
  { label: 'Creep travel time (s)', get: (r) => fmt(r.travelSec, 1) },
  { label: 'Spawn time (s)', get: (r) => fmt(r.spawnSec, 1) },
  { label: 'Wave length (s)', get: (r) => fmt(r.waveSec, 1) },
  { label: 'Time in one tower range (s)', get: (r) => fmt(r.killWindowSec, 2) },
  { label: 'Avg creep HP', get: (r) => fmt(r.avgHp, 0) },
  { label: 'Wave EHP (after armor/evasion)', get: (r) => fmt(r.totalEhp, 0) },
  { label: 'Base tower DPS', get: (r) => fmt(r.towerDps, 1) },
  { label: 'Towers owned (hash only)', get: (r) => fmt(r.towersOwned, 0) },
  { label: 'Power / EHP', get: (r) => fmt(r.powerRatio, 2), help: 'Above 1 means base towers can clear the wave.' },
  { label: 'EXP available', get: (r) => fmt(r.expAvailable, 0) },
  { label: 'EXP expected', get: (r) => fmt(r.expExpected, 0) },
  { label: 'EXP per tower', get: (r) => fmt(r.expPerTower, 0) },
  { label: 'Tower level', get: (r) => fmt(r.towerLevel, 0) },
  { label: 'Waves to next banner', get: (r) => (r.wavesToBanner === null ? '-' : fmt(r.wavesToBanner, 0)) },
  { label: 'Coin: bounty', get: (r) => fmt(r.coinBounty, 2) },
  { label: 'Coin: signatures', get: (r) => fmt(r.coinSignatures, 2) },
  { label: 'Coin: confirmations', get: (r) => fmt(r.coinConfirmations, 2) },
  { label: 'Coin expected', get: (r) => fmt(r.coinExpected, 2) },
  { label: 'Coin available (perfect play)', get: (r) => fmt(r.coinAvailable, 2) },
  { label: 'Expected in fiat', get: (r) => fmt(r.fiatExpected, 0) },
];

export function TuningPage({ engine, onClose }: { engine: GameEngine; onClose: () => void }) {
  const [s, setS] = useState<TuneState>(() => loadSaved());
  const [presets, setPresets] = useState(() => listPresets());
  const [presetName, setPresetName] = useState('');
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => Object.fromEntries(SECTIONS.map((x, i) => [x, i < 3])));
  const [killRate, setKillRate] = useState(0.7);
  const [botKillRate, setBotKillRate] = useState(0.7);
  const [rows, setRows] = useState<WaveReadout[]>([]);
  const [difficulty, setDifficulty] = useState<DifficultyPresetId>('standard');
  const [balance, setBalance] = useState<WaveBalanceRow[]>([]);
  const [simOpt, setSimOpt] = useState({ matches: 4, waves: 15, seed: 1 });
  const [sim, setSim] = useState<SimResult | null>(null);
  const [simProgress, setSimProgress] = useState<{ done: number; total: number } | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const flash = (t: string, ok = true) => {
    setMsg({ t, ok });
    setTimeout(() => setMsg(null), 2500);
  };

  // Live apply + autosave.
  useEffect(() => {
    applyTuning(s);
    saveCurrent(s);
  }, [s]);

  // Readouts (debounced).
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setRows(computeReadouts({ waves: 30, killRate, botKillRate, seed: 1 }));
        // Balance uses the best case: the player kills everything.
        setBalance(computeWaveBalance(30, difficulty, { killRate: 1, botKillRate, seed: 1 }));
      } catch (e) {
        flash(`Readout error: ${(e as Error).message}`, false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [s, killRate, botKillRate, difficulty]);

  useEffect(() => () => workerRef.current?.terminate(), []);

  const runSim = () => {
    workerRef.current?.terminate();
    const w = new Worker(new URL('../tuning/sim.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = w;
    setSim(null);
    setSimProgress({ done: 0, total: simOpt.matches });
    w.onmessage = (ev) => {
      const d = ev.data;
      if (d.type === 'progress') setSimProgress({ done: d.done, total: d.total });
      else if (d.type === 'done') {
        setSim(d.result);
        setSimProgress(null);
        w.terminate();
      } else if (d.type === 'error') {
        flash(`Simulation error: ${d.message}`, false);
        setSimProgress(null);
      }
    };
    w.postMessage({ tune: s, opt: simOpt });
  };

  const download = () => {
    const name = presetName.trim() || 'tuning';
    const url = URL.createObjectURL(new Blob([exportJson(s, name)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `gbd-${name.replace(/[^a-z0-9_-]+/gi, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importFile = async (file: File) => {
    try {
      const text = await file.text();
      setS(normalize(JSON.parse(text)));
      flash(`Imported ${file.name}`);
    } catch (e) {
      flash(`Import failed: ${(e as Error).message}`, false);
    }
  };

  const balSnap = useMemo(() => SNAP_WAVES.map((w) => balance[w - 1]).filter(Boolean), [balance]);
  const fitHp = () => {
    const f = fitHpCurve(balance);
    const hp = Math.round(f.baseHp * 10) / 10;
    const g = Math.round(f.growth * 1000) / 1000;
    const lg = Math.round(f.lateGrowth * 1000) / 1000;
    let n = setEffective(s, 'creep.hp', hp);
    n = setEffective(n, 'creep.hpGrowth', g);
    n = setEffective(n, 'creep.hpKnee', f.kneeWave);
    n = setEffective(n, 'creep.hpLateGrowth', lg);
    n = setEffective(n, 'creep.hpLateAccel', 0); // The fit uses steady late growth.
    setS(n);
    flash(`Creep HP ${hp}, growth ${g} to wave ${f.kneeWave}, then ${lg}. Fit error about ${Math.round(f.rmsLogError * 100)}%.`);
  };
  const snap = useMemo(() => SNAP_WAVES.map((w) => rows[w - 1]).filter(Boolean), [rows]);
  const changedCount = PARAMS.filter((p) => effectiveValue(s, p.id) !== DEFAULTS[p.id]).length;
  const masters = LINKS.filter((l) => l.master);
  const groups = LINKS.filter((l) => !l.master);
  const setLink = (id: string, v: number) => setS({ ...s, links: { ...s.links, [id]: v } });

  return (
    <div className="fixed inset-0 z-50 bg-[#1e1a16]/97 overflow-auto pointer-events-auto text-[hsl(var(--foreground))]" data-testid="page-tuning">
      <div className="sticky top-0 z-10 bg-[#1e1a16] border-b border-[var(--line)] px-4 py-2 flex flex-wrap items-center gap-2">
        <div className="serif text-[18px] font-bold tracking-[.1em] mr-2">TUNING</div>
        <span className="mono text-[11px] opacity-70">{changedCount} changed, saved in this browser</span>
        <div className="flex-1" />
        <input className="mono text-[11px] bg-[#060a12] border border-[var(--line)] px-2 h-7 w-[140px]" placeholder="Preset name" value={presetName} onChange={(e) => setPresetName(e.target.value)} data-testid="input-preset-name" />
        <button className="btn btn-sm" disabled={!presetName.trim()} onClick={() => { savePreset(presetName.trim(), s); setPresets(listPresets()); flash(`Saved preset ${presetName.trim()}`); }} data-testid="button-save-preset"><Save size={12} />Save preset</button>
        <select className="mono text-[11px] bg-[#060a12] border border-[var(--line)] h-7 px-1" value="" onChange={(e) => { const p = presets[e.target.value]; if (p) { setS(p); setPresetName(e.target.value); flash(`Loaded ${e.target.value}`); } }} data-testid="select-preset">
          <option value="">Load preset...</option>
          {Object.keys(presets).map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        {presetName && presets[presetName] && (
          <button className="btn btn-sm" title="Delete this preset" onClick={() => { deletePreset(presetName); setPresets(listPresets()); flash(`Deleted ${presetName}`); }}><Trash2 size={12} /></button>
        )}
        <button className="btn btn-sm" onClick={download} data-testid="button-export-tuning"><Download size={12} />Export JSON</button>
        <button className="btn btn-sm" onClick={() => fileRef.current?.click()} data-testid="button-import-tuning"><Upload size={12} />Import</button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = ''; }} />
        <button className="btn btn-sm" onClick={() => { if (confirm('Reset every value and link to the defaults?')) setS(defaultState()); }} data-testid="button-reset-tuning"><RotateCcw size={12} />Reset all</button>
        <button className="btn btn-sm btn-primary" onClick={() => { applyTuning(s); engine.resetRun(); flash('New match started with these settings'); }} data-testid="button-apply-restart"><Play size={12} />Apply &amp; new match</button>
        <button className="btn btn-sm" onClick={onClose} data-testid="button-close-tuning"><X size={12} />Close</button>
      </div>
      {msg && <div className="px-4 py-1 mono text-[11px]" style={{ color: msg.ok ? 'var(--emerald)' : 'var(--danger)' }}>{msg.t}</div>}

      <div className="grid gap-4 p-4 lg:grid-cols-[300px_minmax(0,1fr)_minmax(0,1.1fr)]">
        <div>
          <div className="label mb-1">Pressure</div>
          <div className="text-[11px] opacity-70 mb-1">Level moves wave-1 difficulty; Slope moves how fast it grows. Above 1 is harder.</div>
          {masters.map((l) => <LinkRow key={l.id} {...l} value={s.links[l.id] ?? 1} onChange={(v) => setLink(l.id, v)} />)}
          <div className="label mt-3 mb-1">Link groups</div>
          {groups.map((l) => <LinkRow key={l.id} {...l} value={s.links[l.id] ?? 1} onChange={(v) => setLink(l.id, v)} />)}
          <button className="btn btn-sm mt-2 w-full" title="Write current values as the new base and set all links back to 1" onClick={() => setS(bakeLinks(s))}>Bake links into values</button>
        </div>

        <div>
          {SECTIONS.map((sec) => {
            const ps = PARAMS.filter((p) => p.section === sec);
            const open = openSections[sec];
            return (
              <div key={sec} className="mb-2 panel p-2">
                <button className="w-full flex items-center justify-between label" onClick={() => setOpenSections({ ...openSections, [sec]: !open })}>
                  <span>{sec}</span>
                  <span className="mono text-[10px] opacity-60">{open ? '−' : '+'} {ps.length}</span>
                </button>
                {open && ps.map((p) => <ParamRow key={p.id} p={p} s={s} set={setS} />)}
              </div>
            );
          })}
        </div>

        <div>
          <div className="panel p-3 mb-3">
            <div className="flex flex-wrap items-center gap-3 mb-2">
              <span className="label">Readouts</span>
              <label className="text-[11px] flex items-center gap-1">Your kill rate <NumberField value={killRate} step={0.05} onChange={(v) => setKillRate(Math.min(1, Math.max(0, v)))} width={56} /></label>
              <label className="text-[11px] flex items-center gap-1">Bot kill rate <NumberField value={botKillRate} step={0.05} onChange={(v) => setBotKillRate(Math.min(1, Math.max(0, v)))} width={56} /></label>
            </div>
            {rows.length > 0 && <ChartLegend rows={rows} />}
            <Chart rows={rows} />
            <div className="overflow-x-auto mt-2">
              <table className="w-full text-[11px] mono" data-testid="tuning-readouts">
                <thead>
                  <tr className="opacity-70"><th className="text-left font-normal">Wave</th>{snap.map((r) => <th key={r.wave} className="text-right font-normal">{r.wave}</th>)}</tr>
                </thead>
                <tbody>
                  {READOUT_ROWS.map((row) => (
                    <tr key={row.label} className="border-t border-[var(--line)]/40" title={row.help}>
                      <td className="py-0.5 pr-2 font-sans">{row.label}</td>
                      {snap.map((r) => <td key={r.wave} className="text-right">{row.get(r)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="text-[10px] opacity-60 mt-2 leading-snug">
              Estimates from formulas and a sample board, base towers only. Banners, tower types and upgrades are not counted. Coin assumes six even pools. Run the simulation for real matches.
            </div>
          </div>

          <div className="panel p-3 mb-3">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="label">Wave balance</span>
              <select className="mono text-[11px] bg-[#060a12] border border-[var(--line)] h-7 px-1" value={difficulty} onChange={(e) => setDifficulty(e.target.value as DifficultyPresetId)} data-testid="select-balance-difficulty">
                <option value="standard">Standard</option>
                <option value="hardcore">Hardcore</option>
                <option value="sandbox">Sandbox</option>
              </select>
              <button className="btn btn-sm btn-primary" disabled={balance.length === 0} onClick={fitHp} title="Fit creep base HP and HP growth so waves match this difficulty's pressure" data-testid="button-fit-hp">Fit creep HP to difficulty</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] mono" data-testid="tuning-balance">
                <thead>
                  <tr className="opacity-70"><th className="text-left font-normal">Wave</th>{balSnap.map((r) => <th key={r.wave} className="text-right font-normal">{r.wave}</th>)}</tr>
                </thead>
                <tbody>
                  {BALANCE_ROWS.map((row) => (
                    <tr key={row.label} className="border-t border-[var(--line)]/40" title={row.help}>
                      <td className="py-0.5 pr-2 font-sans">{row.label}</td>
                      {balSnap.map((r) => <td key={r.wave} className="text-right" style={{ color: row.color?.(r) }}>{row.get(r)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {balSnap.length > 0 && <div className="text-[10px] opacity-70 mt-1">Setup at wave {balSnap[balSnap.length - 1].wave}: {balSnap[balSnap.length - 1].setup}</div>}
            <div className="text-[10px] opacity-60 mt-2 leading-snug">
              Max hash: best-case economy (every kill, all coin sold, fiat into the best hash upgrade, no hash sold). Towers are level 1 with no banners, bought with all hash held before the wave, capped by cells in range of the path. Pressure = wave EHP / damage those towers can deal while creeps are in range. Above 1 means the max budget cannot clear the wave without levels and banners. Green is within 15% of target.
            </div>
          </div>

          <div className="panel p-3">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="label">Batch simulation</span>
              <label className="text-[11px] flex items-center gap-1">Matches <NumberField value={simOpt.matches} step={1} onChange={(v) => setSimOpt({ ...simOpt, matches: Math.max(1, Math.min(50, Math.round(v))) })} width={50} /></label>
              <label className="text-[11px] flex items-center gap-1">Waves <NumberField value={simOpt.waves} step={1} onChange={(v) => setSimOpt({ ...simOpt, waves: Math.max(1, Math.min(60, Math.round(v))) })} width={50} /></label>
              <label className="text-[11px] flex items-center gap-1">Seed <NumberField value={simOpt.seed} step={1} onChange={(v) => setSimOpt({ ...simOpt, seed: Math.max(0, Math.round(v)) })} width={60} /></label>
              <button className="btn btn-sm btn-primary" onClick={runSim} disabled={!!simProgress} data-testid="button-run-sim"><Play size={12} />Run</button>
            </div>
            <div className="text-[10px] opacity-60 mb-2">All six pools are played by the bot AI with the current settings. Takes a few seconds per match and runs in the background.</div>
            {simProgress && (
              <div className="h-2 bg-[#060a12] border border-[var(--line)] mb-2">
                <div className="h-full bg-[var(--cyan)]" style={{ width: `${(simProgress.done / Math.max(1, simProgress.total)) * 100}%` }} />
              </div>
            )}
            {sim && (
              <div data-testid="tuning-sim-result">
                <div className="grid grid-cols-2 gap-x-4 text-[11px] mono">
                  <span className="font-sans">Waves reached</span><span>{fmt(sim.avgWaves, 1)}</span>
                  <span className="font-sans">Ended by 51% early</span><span>{sim.majorityEnds} / {sim.matches}</span>
                  <span className="font-sans">Wave-5 leader won</span><span>{sim.earlyLeaderWins} / {sim.matches}</span>
                  <span className="font-sans">Leak rate</span><span>{fmt(sim.avgLeakRate * 100, 0)}%</span>
                  <span className="font-sans">Avg wave length</span><span>{fmt(sim.avgWaveSec, 1)}s</span>
                  <span className="font-sans">Final share spread (top − bottom)</span><span>{fmt(sim.avgShareSpread * 100, 0)}%</span>
                  <span className="font-sans">Towers per board</span><span>{fmt(sim.avgTowers, 1)}</span>
                  <span className="font-sans">Tower level avg / max</span><span>{fmt(sim.avgTowerLevel, 1)} / {sim.maxTowerLevel}</span>
                  <span className="font-sans">Run time</span><span>{fmt(sim.ms / 1000, 1)}s</span>
                </div>
                <table className="w-full text-[11px] mono mt-2">
                  <thead><tr className="opacity-70"><th className="text-left font-normal">Wave</th><th className="text-right font-normal">Leak</th><th className="text-right font-normal">Length</th><th className="text-right font-normal">Coin</th><th className="text-right font-normal">EXP</th><th className="text-right font-normal">Towers</th></tr></thead>
                  <tbody>
                    {sim.perWave.map((p) => (
                      <tr key={p.wave} className="border-t border-[var(--line)]/40">
                        <td>{p.wave}</td>
                        <td className="text-right" style={{ color: p.leakRate > 0.5 ? 'var(--danger)' : undefined }}>{fmt(p.leakRate * 100, 0)}%</td>
                        <td className="text-right">{fmt(p.waveSec, 1)}s</td>
                        <td className="text-right">{fmt(p.coin, 2)}</td>
                        <td className="text-right">{fmt(p.exp, 0)}</td>
                        <td className="text-right">{fmt(p.towers, 1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="text-[10px] opacity-60 mt-1">Per board averages across all six pools.</div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
