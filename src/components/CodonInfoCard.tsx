import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  CodonEntry,
  NUCLEOTIDE_COLORS,
} from '../data/geneticCode';

interface CodonInfoCardProps {
  entry: CodonEntry;
  hoveredEntry: CodonEntry | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectSynonym: (codon: string) => void;
}

export function CodonInfoCard({
  entry,
  hoveredEntry,
  collapsed,
  onToggleCollapse,
  onSelectSynonym,
}: CodonInfoCardProps) {
  const roleLabel =
    entry.role === 'start'
      ? 'Mã mở đầu (Start)'
      : entry.role === 'stop'
        ? 'Mã kết thúc (Stop)'
        : 'Mã hóa amino acid';

  const roleAccent =
    entry.role === 'start'
      ? '#581C87'
      : entry.role === 'stop'
        ? '#C2410C'
        : '#1E6B4D';

  return (
    <aside
      aria-label="Thông tin chi tiết Codon"
      className="pointer-events-auto fixed top-3 right-3 sm:top-4 sm:right-4 z-20 w-[min(316px,calc(100vw-24px))]"
    >
      <div className="lab-glass rounded-2xl text-slate-900 overflow-hidden transition-transform duration-200">
        {/* Compact Header Bar (always visible, acts as collapsed state) */}
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-2.5 h-8 rounded-sm shrink-0"
              style={{ backgroundColor: roleAccent }}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {entry.codon}
                </span>
                <span className="text-sm font-semibold text-slate-700 truncate">
                  {entry.role === 'stop'
                    ? 'Stop'
                    : `${entry.aminoAcidCode3} · ${entry.aminoAcidName}`}
                </span>
              </div>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                {roleLabel}
                {hoveredEntry && hoveredEntry.codon !== entry.codon
                  ? ` · Đang trỏ: ${hoveredEntry.codon} (${hoveredEntry.aminoAcidCode3})`
                  : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Mở rộng thẻ thông tin' : 'Thu gọn thẻ thông tin'}
            title={collapsed ? 'Mở rộng' : 'Thu gọn'}
            className="flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-900/5 transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-slate-900"
          >
            {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>

        {/* Expanded Scientific Details */}
        {!collapsed && (
          <div className="px-4 pb-4 pt-1 space-y-3 border-t border-slate-900/8">
            {/* 3-Axis Coordinate Trace */}
            <div className="flex items-center justify-between text-xs pt-1.5 text-slate-600">
              <span>Tọa độ tra bảng</span>
              <div className="flex items-center gap-2 font-mono font-semibold tabular-nums">
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block w-2 h-2 rounded-xs"
                    style={{ backgroundColor: NUCLEOTIDE_COLORS[entry.first].hex }}
                  />
                  Nu1: {entry.first}
                </span>
                <span className="text-slate-300">/</span>
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block w-2 h-2 rounded-xs"
                    style={{ backgroundColor: NUCLEOTIDE_COLORS[entry.second].hex }}
                  />
                  Nu2: {entry.second}
                </span>
                <span className="text-slate-300">/</span>
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block w-2 h-2 rounded-xs"
                    style={{ backgroundColor: NUCLEOTIDE_COLORS[entry.third].hex }}
                  />
                  Nu3: {entry.third}
                </span>
              </div>
            </div>

            {/* Molecular Strands Readout */}
            <div className="divide-y divide-slate-900/8 border-y border-slate-900/8 text-xs">
              <div className="flex items-center justify-between py-2 gap-2">
                <span className="text-slate-500 whitespace-nowrap">Codon mARN (5&apos; → 3&apos;)</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {entry.mrnaFormatted}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 gap-2">
                <span className="text-slate-500 whitespace-nowrap">Đối mã tARN (3&apos; → 5&apos;)</span>
                <span
                  className={`font-mono font-semibold tabular-nums text-right ${
                    entry.anticodon ? 'text-teal-700' : 'text-orange-700'
                  }`}
                >
                  {entry.anticodonFormatted}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 gap-2">
                <span className="text-slate-500 whitespace-nowrap">Mạch khuôn ADN (3&apos; → 5&apos;)</span>
                <span className="font-mono font-semibold text-indigo-700 tabular-nums whitespace-nowrap">
                  {entry.dnaTemplateFormatted}
                </span>
              </div>
            </div>

            {/* Amino Acid Identity */}
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-slate-500">
                Amino acid mã hóa
              </div>
              <div className="text-sm font-semibold text-slate-900 leading-snug">
                {entry.role === 'stop'
                  ? 'Mã kết thúc (Không mã hóa amino acid)'
                  : `${entry.aminoAcidName} (${entry.aminoAcidCode3} / ${entry.aminoAcidCode1})`}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {entry.propertyGroup}
              </p>
            </div>

            {/* Biological Role & Degeneracy Synonyms */}
            <div className="space-y-2 pt-2 border-t border-slate-900/8">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700">
                  {entry.role === 'stop'
                    ? 'Bộ 3 mã kết thúc'
                    : `Tính thoái hóa (${entry.synonyms.length} bộ ba)`}
                </span>
                {entry.synonyms.length > 1 && (
                  <span className="text-[11px] text-slate-500">
                    Đang sáng liên kết trên bảng
                  </span>
                )}
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                {entry.roleSummary}
              </p>

              {/* Clickable synonym keys */}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {entry.synonyms.map((syn) => {
                  const isActive = syn === entry.codon;
                  return (
                    <button
                      key={syn}
                      type="button"
                      onClick={() => onSelectSynonym(syn)}
                      className={`px-2.5 py-1 rounded-md font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-slate-900 ${
                        isActive
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-900/6 text-slate-700 hover:bg-slate-900/12 hover:text-slate-950'
                      }`}
                    >
                      {syn}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
