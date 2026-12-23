import React, { useEffect, useRef } from 'react';
import type { HologramProfile, PerformanceProfile } from '../../utils/hologramSettings';
import { createSentinelRenderer } from './SentinelRenderer';
import type { SentinelControllerAPI, SentinelState, SentinelStats } from './SentinelTypes';

interface SentinelSceneProps {
  state: SentinelState;
  profile: HologramProfile;
  quality?: PerformanceProfile;
  micRmsRef: React.MutableRefObject<number>;
  outputRmsRef: React.MutableRefObject<number>;
  onStats?: (stats: SentinelStats) => void;
  className?: string;
}

/**
 * Isolated React host for the native offline Sentinel Humanoid WebGL scene.
 * Avoids mounting any backdrop-filter overlay directly inside the canvas container.
 */
export const SentinelScene: React.FC<SentinelSceneProps> = ({
  state,
  profile,
  quality = 'auto',
  micRmsRef,
  outputRmsRef,
  onStats,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<SentinelControllerAPI | null>(null);
  const onStatsRef = useRef(onStats);
  onStatsRef.current = onStats;

  // Mount Three.js renderer once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let api: SentinelControllerAPI | null = null;
    try {
      api = createSentinelRenderer(el, profile, quality);
      apiRef.current = api;
      api.setState(state);
    } catch (err) {
      console.error('[Sentinel] WebGL initialization failed:', err);
      return;
    }

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        api?.resize(entry.contentRect.width, entry.contentRect.height);
      }
    });
    ro.observe(el);

    // Lightweight audio-level pump at ~30 Hz without React re-renders
    const audioTimer = window.setInterval(() => {
      api?.setAudioLevel(micRmsRef.current, outputRmsRef.current);
    }, 32);

    const statsTimer = window.setInterval(() => {
      if (api && onStatsRef.current) {
        onStatsRef.current(api.getStats());
      }
    }, 1000);

    return () => {
      window.clearInterval(audioTimer);
      window.clearInterval(statsTimer);
      ro.disconnect();
      api?.dispose();
      apiRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push live state updates
  useEffect(() => {
    apiRef.current?.setState(state);
  }, [state]);

  // Push customization updates smoothly
  useEffect(() => {
    apiRef.current?.setProfile(profile);
  }, [profile]);

  // Push adaptive quality changes
  useEffect(() => {
    apiRef.current?.setQuality(quality);
  }, [quality]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden select-none bg-[#030102] ${className}`}
      aria-label="Sentinel Humanoid 3D Hologram"
    />
  );
};
