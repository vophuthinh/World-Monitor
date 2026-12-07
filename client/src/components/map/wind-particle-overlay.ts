import type maplibregl from 'maplibre-gl';
import {
  buildCycloneVortexSamples,
  buildWindVectorSamples,
  sampleWindVectorAt,
  windColorForSpeedKmh,
  type CycloneVortexSample,
  type WindVectorSample,
} from '@shared/wind-field';
import type { TropicalCycloneSnapshot, VietnamEnvSnapshot } from '@shared/types';

interface WindParticle {
  lat: number;
  lon: number;
  age: number;
  maxAge: number;
}

const PARTICLE_MIN_LAT = 1.5;
const PARTICLE_MAX_LAT = 26.5;
const PARTICLE_MIN_LON = 97.5;
const PARTICLE_MAX_LON = 123.5;
const DEFAULT_PARTICLE_COUNT = 520;

function randomParticle(): WindParticle {
  return {
    lat: PARTICLE_MIN_LAT + Math.random() * (PARTICLE_MAX_LAT - PARTICLE_MIN_LAT),
    lon: PARTICLE_MIN_LON + Math.random() * (PARTICLE_MAX_LON - PARTICLE_MIN_LON),
    age: Math.floor(Math.random() * 55),
    maxAge: 55 + Math.floor(Math.random() * 45),
  };
}

/**
 * Synchronized HTML5 Canvas atmospheric wind streamline particle overlay
 * projected directly onto MapLibre GL JS (supports both 2D Mercator and 3D Globe).
 */
export class WindParticleOverlayController {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private particles: WindParticle[] = [];
  private samples: WindVectorSample[] = [];
  private vortices: CycloneVortexSample[] = [];
  private isLightTheme = false;
  private enabled = false;
  private resizeObserver: ResizeObserver | null = null;
  private readonly handleClearTrails = () => this.clearTrails();

  constructor(
    private readonly container: HTMLElement,
    private readonly map: maplibregl.Map,
  ) {}

  setData(
    vietnamEnv: VietnamEnvSnapshot | null | undefined,
    cyclones: TropicalCycloneSnapshot | null | undefined,
    isLightTheme: boolean,
  ): void {
    this.samples = buildWindVectorSamples(vietnamEnv?.locations);
    this.vortices = buildCycloneVortexSamples(cyclones);
    this.isLightTheme = isLightTheme;
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (enabled) {
      this.mount();
      this.startLoop();
    } else {
      this.stopLoop();
      this.unmount();
    }
  }

  destroy(): void {
    this.setEnabled(false);
  }

  private mount(): void {
    if (this.canvas) return;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.dataset.layer = 'wind-particles';
    canvas.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;';
    this.container.appendChild(canvas);
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.syncSize();

    this.particles = Array.from({ length: DEFAULT_PARTICLE_COUNT }, () => randomParticle());

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.syncSize());
      this.resizeObserver.observe(this.container);
    }
    this.map.on('movestart', this.handleClearTrails);
    this.map.on('zoomstart', this.handleClearTrails);
  }

  private unmount(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    try {
      this.map.off('movestart', this.handleClearTrails);
      this.map.off('zoomstart', this.handleClearTrails);
    } catch {
      // Map may already be removed
    }
    this.canvas?.remove();
    this.canvas = null;
    this.ctx = null;
    this.particles = [];
  }

  private syncSize(): void {
    if (!this.canvas || !this.ctx) return;
    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private clearTrails(): void {
    if (!this.ctx || !this.canvas) return;
    this.ctx.clearRect(0, 0, this.container.clientWidth, this.container.clientHeight);
  }

  private startLoop(): void {
    if (this.rafId !== null || typeof requestAnimationFrame !== 'function') return;
    this.lastFrameMs = 0;
    const step = (ts: number) => {
      if (!this.enabled) {
        this.rafId = null;
        return;
      }
      // Cap particle simulation at ~30 FPS so WebGL map panning stays at 60 FPS with low GPU load
      if (ts - this.lastFrameMs >= 32) {
        this.lastFrameMs = ts;
        this.renderTick();
      }
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  private stopLoop(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
    }
    this.rafId = null;
  }

  private renderTick(): void {
    const ctx = this.ctx;
    if (!ctx || !this.canvas) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    if (this.map.isMoving() || (this.samples.length === 0 && this.vortices.length === 0)) {
      return;
    }

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 10 || h <= 10) return;

    // Trail decay without tainting underlying MapLibre basemap colors
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.91)';
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    const zoom = typeof this.map.getZoom === 'function' ? this.map.getZoom() : 4.5;
    // Larger angular step when zoomed out. Only partly compensates: pixel speed still rises with zoom.
    const degScale = 0.0026 * Math.pow(2, Math.max(0, 5.2 - Math.min(8.5, zoom)) * 0.55);

    ctx.lineWidth = zoom >= 5.5 ? 1.55 : 1.25;
    ctx.lineCap = 'round';

    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      if (
        p.age >= p.maxAge ||
        p.lat < PARTICLE_MIN_LAT ||
        p.lat > PARTICLE_MAX_LAT ||
        p.lon < PARTICLE_MIN_LON ||
        p.lon > PARTICLE_MAX_LON
      ) {
        this.particles[i] = randomParticle();
        continue;
      }

      const vec = sampleWindVectorAt(p.lat, p.lon, this.samples, this.vortices);
      if (vec.speedKmh < 1.2) {
        p.age += 2;
        continue;
      }

      const cosLat = Math.max(0.25, Math.cos((p.lat * Math.PI) / 180));
      const nextLat = p.lat + vec.vKmh * degScale;
      const nextLon = p.lon + (vec.uKmh * degScale) / cosLat;

      const pt0 = this.map.project([p.lon, p.lat]);
      const pt1 = this.map.project([nextLon, nextLat]);

      p.lat = nextLat;
      p.lon = nextLon;
      p.age += 1;

      if (
        pt0.x >= -20 &&
        pt0.x <= w + 20 &&
        pt0.y >= -20 &&
        pt0.y <= h + 20 &&
        Math.hypot(pt1.x - pt0.x, pt1.y - pt0.y) <= 45
      ) {
        ctx.beginPath();
        ctx.strokeStyle = windColorForSpeedKmh(vec.speedKmh, this.isLightTheme);
        ctx.moveTo(pt0.x, pt0.y);
        ctx.lineTo(pt1.x, pt1.y);
        ctx.stroke();
      }
    }
  }
}
