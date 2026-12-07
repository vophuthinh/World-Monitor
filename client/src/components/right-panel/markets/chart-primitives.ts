import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { VolumeProfileResult } from '@shared/vn-stock-quant';

export interface VolumeProfilePrimitiveOptions {
  isLightTheme: boolean;
  maxWidthFraction?: number;
}

class VolumeProfilePaneRenderer implements IPrimitivePaneRenderer {
  constructor(
    private readonly profile: VolumeProfileResult,
    private readonly series: ISeriesApi<SeriesType, Time>,
    private readonly opts: VolumeProfilePrimitiveOptions,
  ) {}

  draw(target: CanvasRenderingTarget2D): void {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const { width, height } = mediaSize;
      if (width < 80 || height < 60) return;

      const maxBarWidth = Math.min(96, width * (this.opts.maxWidthFraction ?? 0.22));
      const rightX = width - 2;
      const isLight = this.opts.isLightTheme;

      ctx.save();

      // Subtle Value Area (70%) vertical bracket along right margin
      const vahY = this.series.priceToCoordinate(this.profile.vahPrice);
      const valY = this.series.priceToCoordinate(this.profile.valPrice);
      if (vahY !== null && valY !== null) {
        const topY = Math.min(vahY, valY);
        const botY = Math.max(vahY, valY);
        ctx.fillStyle = isLight ? 'rgba(14, 165, 233, 0.045)' : 'rgba(56, 189, 248, 0.05)';
        ctx.fillRect(rightX - maxBarWidth, topY, maxBarWidth, Math.max(1, botY - topY));
      }

      for (const bin of this.profile.bins) {
        if (bin.ratioToMax <= 0.005) continue;
        const yTopRaw = this.series.priceToCoordinate(bin.highPrice);
        const yBotRaw = this.series.priceToCoordinate(bin.lowPrice);
        if (yTopRaw === null || yBotRaw === null) continue;

        const yTop = Math.min(yTopRaw, yBotRaw);
        const yBot = Math.max(yTopRaw, yBotRaw);
        const barH = Math.max(1.5, yBot - yTop - 1);
        const totalW = Math.max(2, bin.ratioToMax * maxBarWidth);
        const buyFrac = bin.volume > 0 ? bin.buyVolume / bin.volume : 0.5;
        const buyW = totalW * buyFrac;
        const sellW = totalW - buyW;
        const xStart = rightX - totalW;

        if (bin.isPoc) {
          ctx.fillStyle = isLight ? 'rgba(217, 119, 6, 0.42)' : 'rgba(251, 191, 36, 0.42)';
          ctx.fillRect(xStart, yTop + 0.5, totalW, barH);
          ctx.strokeStyle = isLight ? 'rgba(180, 83, 9, 0.72)' : 'rgba(251, 191, 36, 0.78)';
          ctx.lineWidth = 1;
          ctx.strokeRect(xStart + 0.5, yTop + 0.5, Math.max(1, totalW - 1), Math.max(1, barH));
        } else {
          const alpha = bin.inValueArea ? (isLight ? 0.28 : 0.30) : isLight ? 0.13 : 0.14;
          if (sellW > 0.5) {
            ctx.fillStyle = isLight
              ? `rgba(225, 29, 72, ${alpha})`
              : `rgba(251, 113, 133, ${alpha})`;
            ctx.fillRect(xStart, yTop + 0.5, sellW, barH);
          }
          if (buyW > 0.5) {
            ctx.fillStyle = isLight
              ? `rgba(5, 150, 105, ${alpha})`
              : `rgba(52, 211, 153, ${alpha})`;
            ctx.fillRect(xStart + sellW, yTop + 0.5, buyW, barH);
          }
        }
      }

      // Draw crisp horizontal POC ray across right 58% of pane so candlesticks stay readable
      const pocY = this.series.priceToCoordinate(this.profile.pocPrice);
      if (pocY !== null && pocY >= 4 && pocY <= height - 4) {
        ctx.beginPath();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = isLight ? 'rgba(217, 119, 6, 0.75)' : 'rgba(251, 191, 36, 0.72)';
        ctx.lineWidth = 1;
        ctx.moveTo(Math.round(width * 0.35), pocY);
        ctx.lineTo(rightX, pocY);
        ctx.stroke();
      }

      ctx.restore();
    });
  }
}

class VolumeProfilePaneView implements IPrimitivePaneView {
  constructor(
    private readonly getProfile: () => VolumeProfileResult | null,
    private readonly getSeries: () => ISeriesApi<SeriesType, Time> | null,
    private readonly getOpts: () => VolumeProfilePrimitiveOptions,
  ) {}

  zOrder(): 'bottom' {
    return 'bottom';
  }

  renderer(): IPrimitivePaneRenderer | null {
    const profile = this.getProfile();
    const series = this.getSeries();
    if (!profile || !series) return null;
    return new VolumeProfilePaneRenderer(profile, series, this.getOpts());
  }
}

/**
 * TradingView Lightweight Charts v5 `ISeriesPrimitive` rendering Visible-Range
 * Volume Profile (VPVR), 70% Value Area shading, and Point-of-Control (POC) ray.
 */
export class VolumeProfilePrimitive implements ISeriesPrimitive<Time> {
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly views: readonly IPrimitivePaneView[];

  constructor(
    private profile: VolumeProfileResult,
    private opts: VolumeProfilePrimitiveOptions,
  ) {
    this.views = [
      new VolumeProfilePaneView(
        () => this.profile,
        () => this.series,
        () => this.opts,
      ),
    ];
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  update(profile: VolumeProfileResult, opts: VolumeProfilePrimitiveOptions): void {
    this.profile = profile;
    this.opts = opts;
    this.requestUpdate?.();
  }
}
