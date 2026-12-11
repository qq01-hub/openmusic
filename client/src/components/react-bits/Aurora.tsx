import { useEffect, useRef } from 'react';
import { Renderer, Program, Mesh, Color, Triangle } from 'ogl';
import { isHostPageHidden, subscribeHostVisibility } from '../../hooks/useVisualRenderPolicy';
import { isSoftwareWebGlRenderer } from '../../lib/perfGuard';
import {
  advanceAuroraElapsedMs,
  computeAuroraRenderDpr,
  computeAuroraTimeUniform,
} from '../../lib/auroraTimeline';

const VERT = `#version 300 es
in vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const FRAG = `#version 300 es
precision highp float;

uniform float uTime;
uniform float uAmplitude;
uniform vec3 uColorStops[3];
uniform vec2 uResolution;
uniform float uBlend;
uniform float uVerticalFade;

out vec4 fragColor;

vec3 permute(vec3 x) {
  return mod(((x * 34.0) + 1.0) * x, 289.0);
}

float snoise(vec2 v) {
  const vec4 C = vec4(
    0.211324865405187, 0.366025403784439,
    -0.577350269189626, 0.024390243902439
  );
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);

  vec3 p = permute(
    permute(i.y + vec3(0.0, i1.y, 1.0))
    + i.x + vec3(0.0, i1.x, 1.0)
  );

  vec3 m = max(
    0.5 - vec3(
      dot(x0, x0),
      dot(x12.xy, x12.xy),
      dot(x12.zw, x12.zw)
    ),
    0.0
  );
  m = m * m;
  m = m * m;

  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);

  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

struct ColorStop {
  vec3 color;
  float position;
};

#define COLOR_RAMP(colors, factor, finalColor) { \\
  int index = 0; \\
  for (int i = 0; i < 2; i++) { \\
    ColorStop currentColor = colors[i]; \\
    bool isInBetween = currentColor.position <= factor; \\
    index = int(mix(float(index), float(i), float(isInBetween))); \\
  } \\
  ColorStop currentColor = colors[index]; \\
  ColorStop nextColor = colors[index + 1]; \\
  float range = nextColor.position - currentColor.position; \\
  float lerpFactor = (factor - currentColor.position) / range; \\
  finalColor = mix(currentColor.color, nextColor.color, lerpFactor); \\
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution;

  ColorStop colors[3];
  colors[0] = ColorStop(uColorStops[0], 0.0);
  colors[1] = ColorStop(uColorStops[1], 0.5);
  colors[2] = ColorStop(uColorStops[2], 1.0);

  vec3 rampColor;
  COLOR_RAMP(colors, uv.x, rampColor);

  float height = snoise(vec2(uv.x * 2.0 + uTime * 0.1, uTime * 0.25)) * 0.5 * uAmplitude;
  height = exp(height);
  height = (uv.y * 2.0 - height + 0.2);
  float intensity = 0.6 * height;

  float midPoint = 0.20;
  float auroraAlpha = smoothstep(midPoint - uBlend * 0.5, midPoint + uBlend * 0.5, intensity);

  vec3 auroraColor = intensity * rampColor;

  float vFade = 1.0;
  if (uVerticalFade > 0.5) {
    float topT = clamp(1.0 - uv.y, 0.0, 1.0);
    if (topT >= 0.94) {
      vFade = 0.0;
    } else if (topT <= 0.34) {
      vFade = mix(1.0, 0.82, topT / 0.34);
    } else if (topT <= 0.64) {
      vFade = mix(0.82, 0.34, (topT - 0.34) / 0.30);
    } else {
      vFade = mix(0.34, 0.0, (topT - 0.64) / 0.30);
    }
  }

  float finalAlpha = auroraAlpha * vFade;
  fragColor = vec4(auroraColor * finalAlpha, finalAlpha);
}
`;

export interface AuroraProps {
  colorStops?: string[];
  amplitude?: number;
  blend?: number;
  time?: number;
  speed?: number;
  /** 在片元着色器内直接完成自上而下柔化衰减，避免 CSS mask-image 触发全屏离屏合成与滚屏闪烁 */
  verticalFade?: boolean;
  className?: string;
  paused?: boolean;
  subscribeSoftPause?: (listener: (paused: boolean) => void) => () => void;
  onReady?: () => void;
  onUnavailable?: () => void;
}

const TARGET_FRAME_INTERVAL_MS = 1000 / 30 - 2;

/** React Bits Aurora — WebGL aurora background (via ogl). */
export default function Aurora({
  colorStops = ['#5227FF', '#7cff67', '#5227FF'],
  amplitude = 1.0,
  blend = 0.5,
  speed = 1.0,
  verticalFade = false,
  className = '',
  paused = false,
  subscribeSoftPause,
  onReady,
  onUnavailable,
}: AuroraProps) {
  const propsRef = useRef({ colorStops, amplitude, blend, speed, verticalFade, paused, onReady, onUnavailable });
  propsRef.current = { colorStops, amplitude, blend, speed, verticalFade, paused, onReady, onUnavailable };
  const syncLoopRef = useRef<(() => void) | null>(null);
  const softPausedRef = useRef(false);

  const ctnDom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    syncLoopRef.current?.();
  }, [paused]);

  useEffect(() => {
    if (!subscribeSoftPause) {
      softPausedRef.current = false;
      syncLoopRef.current?.();
      return;
    }
    return subscribeSoftPause((nextPaused) => {
      if (softPausedRef.current === nextPaused) return;
      softPausedRef.current = nextPaused;
      syncLoopRef.current?.();
    });
  }, [subscribeSoftPause]);

  useEffect(() => {
    const ctn = ctnDom.current;
    if (!ctn) return;
    if (isSoftwareWebGlRenderer()) {
      propsRef.current.onUnavailable?.();
      return;
    }

    let renderer: Renderer;
    try {
      renderer = new Renderer({
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
      });
    } catch (error) {
      console.warn('首页动态背景初始化失败，已使用静态背景', error);
      propsRef.current.onUnavailable?.();
      return;
    }
    const gl = renderer.gl;
    if (!renderer.isWebgl2) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      propsRef.current.onUnavailable?.();
      return;
    }
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.canvas.style.width = '100%';
    gl.canvas.style.height = '100%';
    gl.canvas.style.display = 'block';
    gl.canvas.style.backgroundColor = 'transparent';
    gl.canvas.style.transform = 'translate3d(0, 0, 0)';

    let program: Program | undefined;
    let mesh: Mesh | undefined;
    let animateId = 0;
    let lastRenderTs = -Infinity;
    let prevStepTs: number | null = null;
    let elapsedMs = performance.now() % 600_000;
    let visible = true;
    let readyNotified = false;
    let lastCssWidth = 0;
    let lastCssHeight = 0;
    let heldStops = propsRef.current.colorStops;

    const drawCurrent = () => {
      if (!program || !mesh) return;
      const current = propsRef.current;
      program.uniforms.uTime.value = computeAuroraTimeUniform(elapsedMs, current.speed);
      program.uniforms.uAmplitude.value = current.amplitude;
      program.uniforms.uBlend.value = current.blend;
      program.uniforms.uVerticalFade.value = current.verticalFade ? 1 : 0;
      if (heldStops !== current.colorStops) {
        heldStops = current.colorStops;
        program.uniforms.uColorStops.value = heldStops.map((hex) => {
          const color = new Color(hex);
          return [color.r, color.g, color.b];
        });
      }
      renderer.render({ scene: mesh });
      if (!readyNotified) {
        readyNotified = true;
        current.onReady?.();
      }
    };

    const renderFrame = (timestamp: number) => {
      const step = advanceAuroraElapsedMs(elapsedMs, prevStepTs, timestamp);
      elapsedMs = step.elapsedMs;
      prevStepTs = step.frameTs;
      drawCurrent();
    };

    function resize() {
      if (!ctn) return;
      const width = ctn.offsetWidth;
      const height = ctn.offsetHeight;
      if (width <= 0 || height <= 0) return;
      // 柔和极光以低频噪声平滑过渡，18 万像素双线性放大肉眼无损，显著降低 GPU 片元与带宽压力
      const nextDpr = computeAuroraRenderDpr(width, height);
      const nextPixelW = Math.max(1, Math.round(width * nextDpr));
      const nextPixelH = Math.max(1, Math.round(height * nextDpr));
      const unchanged =
        width === lastCssWidth
        && height === lastCssHeight
        && gl.canvas.width === nextPixelW
        && gl.canvas.height === nextPixelH;
      if (unchanged) return;
      lastCssWidth = width;
      lastCssHeight = height;
      renderer.dpr = nextDpr;
      renderer.setSize(width, height);
      if (program) {
        program.uniforms.uResolution.value = [gl.canvas.width, gl.canvas.height];
        // WebGL setSize 会立刻清空绘制缓冲，按当前相位同步补画一帧（不跳跃 uTime），避免闪黑或跳帧
        if (!isHostPageHidden() && visible) {
          drawCurrent();
        }
      }
    }
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(ctn);

    const geometry = new Triangle(gl);
    if (geometry.attributes.uv) {
      delete geometry.attributes.uv;
    }

    const initialStops = propsRef.current.colorStops.map((hex) => {
      const c = new Color(hex);
      return [c.r, c.g, c.b];
    });

    program = new Program(gl, {
      vertex: VERT,
      fragment: FRAG,
      uniforms: {
        uTime: { value: computeAuroraTimeUniform(elapsedMs, propsRef.current.speed) },
        uAmplitude: { value: propsRef.current.amplitude },
        uColorStops: { value: initialStops },
        uResolution: { value: [Math.max(1, ctn.offsetWidth), Math.max(1, ctn.offsetHeight)] },
        uBlend: { value: propsRef.current.blend },
        uVerticalFade: { value: propsRef.current.verticalFade ? 1 : 0 },
      },
    });

    mesh = new Mesh(gl, { geometry, program });
    // 先定尺寸并同步绘制首帧，再挂载到 DOM，避免空白 WebGL 画布闪黑
    resize();
    if (!readyNotified && !isHostPageHidden()) {
      drawCurrent();
    }
    ctn.appendChild(gl.canvas);

    const shouldAnimate = () => (
      !isHostPageHidden()
      && visible
      && !propsRef.current.paused
      && !softPausedRef.current
    );

    const clearLoop = () => {
      if (animateId) {
        cancelAnimationFrame(animateId);
        animateId = 0;
      }
    };

    const update = (t: number) => {
      animateId = 0;
      if (!shouldAnimate()) return;
      if (t - lastRenderTs >= TARGET_FRAME_INTERVAL_MS) {
        lastRenderTs = t;
        renderFrame(t);
      }
      if (shouldAnimate()) {
        animateId = requestAnimationFrame(update);
      }
    };
    const syncVisibility = () => {
      clearLoop();
      // 暂停或恢复时清空上一帧时间戳，确保 elapsedMs 无缝衔接，杜绝跳帧闪动
      prevStepTs = null;
      if (shouldAnimate()) {
        lastRenderTs = -Infinity;
        animateId = requestAnimationFrame(update);
      }
    };
    syncLoopRef.current = syncVisibility;
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      const nextVisible = Boolean(entry?.isIntersecting);
      if (nextVisible === visible) return;
      visible = nextVisible;
      syncVisibility();
    });
    const contextLost = () => {
      clearLoop();
      propsRef.current.onUnavailable?.();
    };
    visibilityObserver.observe(ctn);
    const unsubscribeVisibility = subscribeHostVisibility(syncVisibility);
    gl.canvas.addEventListener('webglcontextlost', contextLost);
    syncVisibility();

    return () => {
      syncLoopRef.current = null;
      clearLoop();
      resizeObserver.disconnect();
      visibilityObserver.disconnect();
      unsubscribeVisibility();
      gl.canvas.removeEventListener('webglcontextlost', contextLost);
      if (ctn && gl.canvas.parentNode === ctn) {
        ctn.removeChild(gl.canvas);
      }
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, []);

  return <div ref={ctnDom} className={`relative h-full w-full ${className}`.trim()} />;
}
