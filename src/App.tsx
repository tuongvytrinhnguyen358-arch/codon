import { useCallback, useEffect, useRef, useState } from 'react';
import { mechanicalAudio } from './audio/mechanicalSound';
import { BottomControlDock } from './components/BottomControlDock';
import { CodonInfoCard } from './components/CodonInfoCard';
import { CODON_MAP, FilterMode } from './data/geneticCode';
import { GeneticBoardScene } from './scene/GeneticBoardScene';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<GeneticBoardScene | null>(null);

  const [selectedCodon, setSelectedCodon] = useState<string>('AUG');
  const [hoveredCodon, setHoveredCodon] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [isGpuGlass, setIsGpuGlass] = useState<boolean>(false);
  const [webglLost, setWebglLost] = useState<boolean>(false);

  // Start expanded on desktop, collapsed on small mobile screens so the 3D board occupies >85%
  const [infoCollapsed, setInfoCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);

  const soundEnabledRef = useRef(soundEnabled);
  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
    mechanicalAudio.setEnabled(soundEnabled);
  }, [soundEnabled]);

  // Mount isolated Three.js WebGL canvas once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const boardScene = new GeneticBoardScene(
      mount,
      {
        onSelectCodon: (codon) => {
          setSelectedCodon(codon);
          const entry = CODON_MAP[codon];
          const pitch = entry ? (entry.rowMajor * 0.15 - 0.25) : 0;
          if (soundEnabledRef.current) {
            mechanicalAudio.playKeyPress(pitch);
          }
        },
        onHoverCodon: (codon) => {
          setHoveredCodon(codon);
          if (codon && soundEnabledRef.current) {
            mechanicalAudio.playHoverTick();
          }
        },
        onWebGLContextLost: () => {
          setWebglLost(true);
        },
      },
      'AUG',
    );

    sceneRef.current = boardScene;
    setIsGpuGlass(!boardScene.getIsSoftwareGl());

    return () => {
      boardScene.dispose();
      sceneRef.current = null;
    };
  }, []);

  const handleSelectCodonFromUI = useCallback((codon: string) => {
    const entry = CODON_MAP[codon];
    if (!entry) return;
    setSelectedCodon(codon);
    // If active filter hides this codon, switch back to 'all' so the pressed key is clearly visible
    setFilterMode((prev) => {
      if (
        (prev === 'start' && entry.role !== 'start') ||
        (prev === 'stop' && entry.role !== 'stop')
      ) {
        sceneRef.current?.setFilterMode('all');
        return 'all';
      }
      return prev;
    });
    sceneRef.current?.setSelectedCodon(codon, true);
    if (soundEnabledRef.current) {
      mechanicalAudio.playKeyPress(entry.rowMajor * 0.15 - 0.25);
    }
  }, []);

  const handleChangeFilter = useCallback((mode: FilterMode) => {
    setFilterMode(mode);
    sceneRef.current?.setFilterMode(mode);
    if (mode === 'start') {
      setSelectedCodon('AUG');
      sceneRef.current?.setSelectedCodon('AUG', true);
      if (soundEnabledRef.current) mechanicalAudio.playKeyPress(0.2);
    } else if (mode === 'stop') {
      setSelectedCodon('UAA');
      sceneRef.current?.setSelectedCodon('UAA', true);
      if (soundEnabledRef.current) mechanicalAudio.playKeyPress(-0.15);
    }
  }, []);

  const handleResetCamera = useCallback(() => {
    sceneRef.current?.resetCameraToFront();
  }, []);

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      mechanicalAudio.setEnabled(next);
      if (next) {
        mechanicalAudio.playKeyPress(0.1);
      }
      return next;
    });
  }, []);

  const selectedEntry = CODON_MAP[selectedCodon] ?? CODON_MAP.AUG;
  const hoveredEntry = hoveredCodon ? CODON_MAP[hoveredCodon] ?? null : null;

  return (
    <main
      className={`relative w-screen h-screen overflow-hidden bg-[#F1F5F9] ${
        isGpuGlass ? 'gpu-glass' : ''
      }`}
    >
      {/* Dedicated isolated WebGL canvas container (100% viewport) */}
      <div
        ref={canvasMountRef}
        className="fixed inset-0 w-full h-full z-0"
        aria-label="Mô hình 3D Bảng Mã Di Truyền 64 Codon mARN treo tường dạng phím bấm cơ học"
      />

      {/* WebGL context-lost fallback */}
      {webglLost && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#F1F5F9]/95 p-6">
          <div className="lab-glass rounded-2xl max-w-md p-6 text-center space-y-3">
            <h1 className="text-lg font-bold text-slate-900">
              Ngữ cảnh đồ họa 3D tạm gián đoạn
            </h1>
            <p className="text-sm text-slate-600">
              Trình duyệt vừa giải phóng tài nguyên WebGL. Tải lại trang để khôi phục bảng mã di truyền 3D.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 cursor-pointer"
            >
              Tải lại mô phỏng
            </button>
          </div>
        </div>
      )}

      {/* Top-Right Compact Collapsible Glassmorphic Codon Info Card */}
      <CodonInfoCard
        entry={selectedEntry}
        hoveredEntry={hoveredEntry}
        collapsed={infoCollapsed}
        onToggleCollapse={() => setInfoCollapsed((v) => !v)}
        onSelectSynonym={handleSelectCodonFromUI}
      />

      {/* Bottom Compact Frosted Pill Control Bar */}
      <BottomControlDock
        selectedCodon={selectedCodon}
        filterMode={filterMode}
        soundEnabled={soundEnabled}
        collapsed={dockCollapsed}
        onToggleCollapse={() => setDockCollapsed((v) => !v)}
        onSelectCodon={handleSelectCodonFromUI}
        onChangeFilter={handleChangeFilter}
        onResetCamera={handleResetCamera}
        onToggleSound={handleToggleSound}
      />
    </main>
  );
}
