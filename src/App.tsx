import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MicroAudioEngine } from './audio/microAudio';
import { LabControlPanel } from './components/LabControlPanel';
import { MicroCanvas, type HudTelemetry } from './components/MicroCanvas';
import { ScaleBarHud } from './components/ScaleBarHud';
import { ScienceCard } from './components/ScienceCard';
import { TopBar } from './components/TopBar';
import { WaypointBar } from './components/WaypointBar';
import { LogCamera } from './engine/camera';
import { getDynamicLocationTitle } from './engine/lod';
import type { ImagingMode, LabControls, Waypoint } from './engine/types';
import { WAYPOINTS } from './engine/world';

export const App: React.FC = () => {
  const cameraRef = useRef<LogCamera>(new LogCamera());
  const audioRef = useRef<MicroAudioEngine>(new MicroAudioEngine());

  const [mode, setMode] = useState<ImagingMode>('brightfield');
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [controls, setControls] = useState<LabControls>({
    lightIntensity: 78,
    lightAngle: 12,
    zFocus: 36,
  });

  const [telemetry, setTelemetry] = useState<HudTelemetry>({
    camera: { x: 5.5, y: 1.8, zoomExp: 0 },
    pxPerMm: 10,
    region: 'leaf',
  });

  const [activeWaypointId, setActiveWaypointId] = useState<string | null>('panorama');
  const [openCardWaypoint, setOpenCardWaypoint] = useState<Waypoint | null>(null);

  // Clean up Web Audio context on unmount
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio.dispose();
    };
  }, []);

  const handleControlsChange = useCallback((patch: Partial<LabControls>) => {
    setControls((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSelectWaypoint = useCallback((wp: Waypoint) => {
    setActiveWaypointId(wp.id);
    setOpenCardWaypoint(wp);
    if (typeof wp.idealZFocus === 'number') {
      setControls((prev) => ({ ...prev, zFocus: wp.idealZFocus! }));
    }
    cameraRef.current.flyTo(wp.targetX, wp.targetY, wp.targetZoomExp);
  }, []);

  const handleResetView = useCallback(() => {
    const home = WAYPOINTS[0];
    setActiveWaypointId(home.id);
    setOpenCardWaypoint(null);
    setControls((prev) => ({ ...prev, zFocus: 36 }));
    cameraRef.current.flyTo(home.targetX, home.targetY, home.targetZoomExp, 1.3);
  }, []);

  const handleToggleAudio = useCallback(() => {
    const cam = cameraRef.current.getState();
    const next = audioRef.current.toggle(cam.zoomExp, controls.lightIntensity);
    setAudioEnabled(next);
  }, [controls.lightIntensity]);

  const handleAudioTick = useCallback((zoomExp: number, lightIntensity: number) => {
    audioRef.current.update(zoomExp, lightIntensity);
  }, []);

  const handleUserInteract = useCallback(() => {
    setActiveWaypointId(null);
  }, []);

  const handleScrubZoom = useCallback((nextZoomExp: number) => {
    setActiveWaypointId(null);
    cameraRef.current.setZoomExpDirect(nextZoomExp);
  }, []);

  const handleMinimapNavigate = useCallback((wx: number, wy: number) => {
    setActiveWaypointId(null);
    cameraRef.current.panToWorld(wx, wy);
  }, []);

  // Global keyboard shortcuts: +, -, R, 1-6
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setActiveWaypointId(null);
        cameraRef.current.zoomAtScreenPoint(0.42, vw * 0.5, vh * 0.5, vw, vh);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setActiveWaypointId(null);
        cameraRef.current.zoomAtScreenPoint(-0.42, vw * 0.5, vh * 0.5, vw, vh);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleResetView();
      } else if (e.key >= '1' && e.key <= '6') {
        const idx = Number(e.key) - 1;
        const wp = WAYPOINTS[idx];
        if (wp) {
          e.preventDefault();
          handleSelectWaypoint(wp);
        }
      } else if (e.key === 'Escape') {
        setOpenCardWaypoint(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleResetView, handleSelectWaypoint]);

  const { layerTag, subjectName } = getDynamicLocationTitle(
    telemetry.region,
    telemetry.camera.zoomExp,
    controls.zFocus
  );

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#05090e]">
      {/* Unified Full-Bleed Procedural Canvas */}
      <MicroCanvas
        cameraRef={cameraRef}
        mode={mode}
        controls={controls}
        onTelemetry={setTelemetry}
        onUserInteract={handleUserInteract}
        onAudioTick={handleAudioTick}
      />

      {/* Top Floating Instrument Bar */}
      <TopBar
        mode={mode}
        onModeChange={setMode}
        layerTag={layerTag}
        subjectName={subjectName}
        audioEnabled={audioEnabled}
        onToggleAudio={handleToggleAudio}
        onResetView={handleResetView}
      />

      {/* Right Collapsible Micro-Lab Control Panel + Auto Radar Minimap */}
      <LabControlPanel
        controls={controls}
        onChange={handleControlsChange}
        camera={telemetry.camera}
        onMinimapNavigate={handleMinimapNavigate}
      />

      {/* Bottom-Left Stack: Dismissible Micro-Science Card + Dynamic Scientific Scale Bar */}
      <div className="pointer-events-none fixed bottom-4 left-4 z-30 flex flex-col items-start gap-2.5">
        {openCardWaypoint && (
          <ScienceCard
            waypoint={openCardWaypoint}
            onClose={() => setOpenCardWaypoint(null)}
          />
        )}
        <ScaleBarHud
          zoomExp={telemetry.camera.zoomExp}
          pxPerMm={telemetry.pxPerMm}
          onScrubZoom={handleScrubZoom}
        />
      </div>

      {/* Bottom Featured Waypoint Autopilot Navigation */}
      <div className="pointer-events-none fixed bottom-4 right-4 xl:left-1/2 xl:right-auto xl:-translate-x-1/2 z-30 hidden md:block">
        <WaypointBar
          waypoints={WAYPOINTS}
          activeWaypointId={activeWaypointId}
          onSelect={handleSelectWaypoint}
        />
      </div>

      {/* Compact Mobile Bottom Waypoint Strip (above scale bar on narrow viewports) */}
      <div className="pointer-events-none fixed bottom-[126px] left-4 right-4 z-20 flex justify-center md:hidden">
        <WaypointBar
          waypoints={WAYPOINTS}
          activeWaypointId={activeWaypointId}
          onSelect={handleSelectWaypoint}
        />
      </div>
    </main>
  );
};

export default App;
