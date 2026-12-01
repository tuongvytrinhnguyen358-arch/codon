import { FormEvent, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Search,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  CODON_MAP,
  FilterMode,
  Nucleotide,
  NUCLEOTIDE_COLORS,
  NUCLEOTIDES,
} from '../data/geneticCode';

interface BottomControlDockProps {
  selectedCodon: string;
  filterMode: FilterMode;
  soundEnabled: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectCodon: (codon: string) => void;
  onChangeFilter: (mode: FilterMode) => void;
  onResetCamera: () => void;
  onToggleSound: () => void;
}

const FILTER_OPTIONS: Array<{ id: FilterMode; label: string; shortLabel: string }> = [
  { id: 'all', label: 'Tất cả (64)', shortLabel: 'Tất cả (64)' },
  { id: 'start', label: 'Mã mở đầu (1)', shortLabel: 'Mở đầu (1)' },
  { id: 'stop', label: 'Mã kết thúc (3)', shortLabel: 'Kết thúc (3)' },
];

export function BottomControlDock({
  selectedCodon,
  filterMode,
  soundEnabled,
  collapsed,
  onToggleCollapse,
  onSelectCodon,
  onChangeFilter,
  onResetCamera,
  onToggleSound,
}: BottomControlDockProps) {
  const [query, setQuery] = useState(selectedCodon);

  useEffect(() => {
    setQuery(selectedCodon);
  }, [selectedCodon]);

  const bases = selectedCodon.split('') as [Nucleotide, Nucleotide, Nucleotide];

  const handleCycleBase = (pos: 0 | 1 | 2) => {
    const currentIdx = NUCLEOTIDES.indexOf(bases[pos]);
    const nextBase = NUCLEOTIDES[(currentIdx + 1) % NUCLEOTIDES.length];
    const nextBases: [Nucleotide, Nucleotide, Nucleotide] = [...bases];
    nextBases[pos] = nextBase;
    const nextCodon = nextBases.join('');
    if (CODON_MAP[nextCodon]) {
      onSelectCodon(nextCodon);
    }
  };

  const handleInputChange = (raw: string) => {
    // Allow Vietnamese/biology students typing T and seamlessly map T -> U for mRNA
    const cleaned = raw
      .toUpperCase()
      .replace(/T/g, 'U')
      .replace(/[^UCAG]/g, '')
      .slice(0, 3);
    setQuery(cleaned);
    if (cleaned.length === 3 && CODON_MAP[cleaned]) {
      onSelectCodon(cleaned);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (query.length === 3 && CODON_MAP[query]) {
      onSelectCodon(query);
    }
  };

  return (
    <div className="pointer-events-none fixed bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[calc(100vw-16px)]">
      {/* Compact Collapse/Expand Handle */}
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-label={collapsed ? 'Hiện thanh điều khiển' : 'Ẩn thanh điều khiển'}
        className="pointer-events-auto mb-1.5 flex items-center gap-1.5 px-3 py-1 rounded-full lab-glass text-[11px] font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
      >
        {collapsed ? (
          <>
            <ChevronUp className="w-3.5 h-3.5" />
            <span>Mở thanh điều khiển</span>
          </>
        ) : (
          <>
            <ChevronDown className="w-3.5 h-3.5" />
            <span>Ẩn thanh điều khiển</span>
          </>
        )}
      </button>

      {/* Main Horizontal Frosted Glass Control Pill Bar */}
      {!collapsed && (
        <div className="pointer-events-auto lab-glass rounded-2xl sm:rounded-full px-2.5 py-2 sm:px-3.5 sm:py-2 flex flex-wrap sm:flex-nowrap items-center justify-center gap-2 sm:gap-2.5">
          {/* Quick 3-Base Picker + Direct Type Input */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-1.5 shrink-0"
            aria-label="Tra nhanh 3 nucleotide"
          >
            <div className="relative flex items-center">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => handleInputChange(e.target.value)}
                maxLength={3}
                aria-label="Nhập mã bộ ba 3 chữ cái U, C, A, G"
                placeholder="AUG"
                spellCheck={false}
                autoComplete="off"
                className="w-[74px] h-9 pl-7 pr-2 rounded-full bg-slate-900/6 border border-slate-900/10 font-mono text-xs font-bold tracking-widest text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-900/40 focus:bg-white transition-colors uppercase"
              />
            </div>

            {/* 3 Direct Nucleotide Axis Selectors (click to cycle U/C/A/G) */}
            <div className="flex items-center gap-1" role="group" aria-label="Chọn từng nucleotide">
              {([0, 1, 2] as const).map((pos) => {
                const base = bases[pos];
                const col = NUCLEOTIDE_COLORS[base];
                return (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => handleCycleBase(pos)}
                    title={`Vị trí Nu ${pos + 1}: ${base} (${col.fullName}) — Bấm để đổi U/C/A/G`}
                    style={{ backgroundColor: col.hex }}
                    className="w-7 h-9 rounded-lg font-mono text-xs font-extrabold text-white shadow-xs hover:brightness-110 active:scale-95 transition-transform cursor-pointer flex items-center justify-center focus-visible:outline-2 focus-visible:outline-slate-900"
                  >
                    {base}
                  </button>
                );
              })}
            </div>
          </form>

          {/* Hairline Divider */}
          <span
            className="hidden sm:block w-px h-6 bg-slate-900/12 shrink-0"
            aria-hidden="true"
          />

          {/* 3 Quick Filter Segmented Controls */}
          <div
            role="tablist"
            aria-label="Bộ lọc nhanh Codon"
            className="flex items-center gap-1 p-1 rounded-full bg-slate-900/6 shrink-0"
          >
            {FILTER_OPTIONS.map((opt) => {
              const active = filterMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onChangeFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-slate-900 ${
                    active
                      ? opt.id === 'start'
                        ? 'bg-[#6B21A8] text-white shadow-xs'
                        : opt.id === 'stop'
                          ? 'bg-[#EA580C] text-white shadow-xs'
                          : 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <span className="hidden md:inline">{opt.label}</span>
                  <span className="md:hidden">{opt.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Hairline Divider */}
          <span
            className="hidden sm:block w-px h-6 bg-slate-900/12 shrink-0"
            aria-hidden="true"
          />

          {/* Camera Reset & Sound Toggle */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onResetCamera}
              title="Đặt lại góc nhìn chính diện toàn bảng"
              className="flex items-center gap-1.5 h-9 px-3 rounded-full bg-slate-900/6 hover:bg-slate-900/12 text-slate-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-slate-900"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Góc nhìn chính diện</span>
            </button>

            <button
              type="button"
              onClick={onToggleSound}
              aria-pressed={soundEnabled}
              aria-label={soundEnabled ? 'Tắt âm thanh phím bấm' : 'Bật âm thanh phím bấm'}
              title={soundEnabled ? 'Tắt âm thanh phím bấm' : 'Bật âm thanh phím bấm'}
              className={`flex items-center justify-center w-9 h-9 rounded-full transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-slate-900 ${
                soundEnabled
                  ? 'bg-slate-900 text-white hover:bg-slate-800'
                  : 'bg-slate-900/6 text-slate-500 hover:bg-slate-900/12 hover:text-slate-900'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
