import { Suspense, useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import type { RoomVisualPresetId } from '../../lib/roomVisualPreset';
import GalaxyBeatMapDriver from './GalaxyBeatMapDriver';
import GalaxyAudioDriver from './GalaxyAudioDriver';
import GalaxyCameraRig from './GalaxyCameraRig';
import GalaxyOrbitControls from './GalaxyOrbitControls';
import GalaxyParticles from './GalaxyParticles';
import GalaxyGestureSceneBridge from './GalaxyGestureSceneBridge';
import GestureHudOverlay from './GestureHudOverlay';
import type { QueueItem } from '../../types';
import { useVisualRenderPolicy } from '../../hooks/useVisualRenderPolicy';
import VisualFrameScheduler from '../visual/VisualFrameScheduler';

interface Props {
  className?: string;
  coverUrl?: string | null;
  preset: RoomVisualPresetId;
  isPlaying: boolean;
  song?: Pick<QueueItem, 'queueId' | 'id' | 'source' | 'url'> | null;
  immersivePanelFocus?: 'search' | 'queue' | 'chat' | null;
  /** 本机背景媒体开启时透明清屏，让图片/视频透出来 */
  transparentBg?: boolean;
  /** 被全屏歌词页等完全遮挡时暂停渲染循环，避免后台空耗 GPU */
  paused?: boolean;
  onWebglFallback?: (active: boolean) => void;
}

export default function GalaxyBackground3D({
  className = 'absolute inset-0',
  coverUrl,
  preset,
  isPlaying,
  song,
  immersivePanelFocus = null,
  transparentBg = false,
  paused = false,
  onWebglFallback,
}: Props) {
  const renderPolicy = useVisualRenderPolicy(isPlaying, paused);
  // 锁定首次挂载时的 antialias，避免 perfGuard 运行时切换导致 Canvas key 变更销毁重建 WebGL 上下文
  const initialAntialiasRef = useRef<boolean | null>(null);
  if (initialAntialiasRef.current === null) {
    initialAntialiasRef.current = renderPolicy.antialias && typeof window !== 'undefined' && window.devicePixelRatio > 1.25;
  }
  const wantAntialias = initialAntialiasRef.current;
  const [contextLost, setContextLost] = useState(false);
  const cleanupContextListenersRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    onWebglFallback?.(contextLost);
  }, [contextLost, onWebglFallback]);

  useEffect(() => () => {
    cleanupContextListenersRef.current?.();
    cleanupContextListenersRef.current = null;
    onWebglFallback?.(false);
  }, [onWebglFallback]);

  if (!renderPolicy.mounted) return null;
  return (
    <div
      className={`${className} overflow-hidden${transparentBg || contextLost ? '' : ' bg-[#08090b]'}`}
      style={contextLost ? { opacity: 0 } : undefined}
      aria-hidden
    >
      <GestureHudOverlay />
      <Canvas
        key={transparentBg ? 'galaxy-fx-alpha' : 'galaxy-fx-opaque'}
        className="!absolute inset-0 h-full w-full"
        // 背景层整体 pointer-events:none，画布要自己开回来才收得到滚轮/拖拽
        style={{ width: '100%', height: '100%', display: 'block', pointerEvents: 'auto' }}
        dpr={[1, renderPolicy.maxDpr]}
        frameloop={renderPolicy.frameloop}
        gl={{
          alpha: transparentBg,
          antialias: wantAntialias,
          powerPreference: 'high-performance',
        }}
        camera={{ fov: 45, near: 0.1, far: 200, position: [0, 3.1, 7.7] }}
        onCreated={({ gl, scene, camera, invalidate }) => {
          if (transparentBg) gl.setClearColor(0x000000, 0);
          else gl.setClearColor('#08090b', 1);
          gl.compile(scene, camera);
          invalidate();
          cleanupContextListenersRef.current?.();
          const canvas = gl.domElement;
          const onLost = (event: Event) => {
            event.preventDefault();
            setContextLost(true);
          };
          const onRestored = () => {
            setContextLost(false);
            invalidate();
          };
          canvas.addEventListener('webglcontextlost', onLost);
          canvas.addEventListener('webglcontextrestored', onRestored);
          cleanupContextListenersRef.current = () => {
            canvas.removeEventListener('webglcontextlost', onLost);
            canvas.removeEventListener('webglcontextrestored', onRestored);
          };
        }}
      >
        {transparentBg ? null : <color attach="background" args={['#08090b']} />}
        <Suspense fallback={null}>
          <VisualFrameScheduler fps={renderPolicy.targetFps} />
          <GalaxyBeatMapDriver song={song} isPlaying={isPlaying} />
          <GalaxyGestureSceneBridge />
          <GalaxyAudioDriver preset={preset} />
          <GalaxyOrbitControls preset={preset} />
          <GalaxyCameraRig preset={preset} immersivePanelFocus={immersivePanelFocus} />
          <GalaxyParticles coverUrl={coverUrl} preset={preset} isPlaying={isPlaying} />
        </Suspense>
      </Canvas>
    </div>
  );
}
