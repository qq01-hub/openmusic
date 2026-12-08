import { useEffect, useRef } from 'react';
import { init, use, type EChartsCoreOption } from 'echarts/core';
import { BarChart, LineChart, PieChart } from 'echarts/charts';
import { AriaComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

use([BarChart, LineChart, PieChart, GridComponent, LegendComponent, TooltipComponent, AriaComponent, CanvasRenderer]);

export default function AdminChart({
  option,
  label,
  height = 196,
}: {
  option: EChartsCoreOption;
  label: string;
  height?: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<ReturnType<typeof init>>();

  useEffect(() => {
    if (!container.current) return;
    const instance = init(container.current);
    chart.current = instance;
    let resizeRafId = 0;
    const observer = new ResizeObserver(() => {
      if (resizeRafId) return;
      resizeRafId = window.requestAnimationFrame(() => {
        resizeRafId = 0;
        const el = container.current;
        if (!el || el.clientWidth <= 0 || el.clientHeight <= 0) return;
        instance.resize();
      });
    });
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      if (resizeRafId) window.cancelAnimationFrame(resizeRafId);
      chart.current = undefined;
      instance.dispose();
    };
  }, []);

  useEffect(() => {
    const prefersReduced = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    chart.current?.setOption({
      animation: !prefersReduced,
      animationDuration: 520,
      animationDurationUpdate: 340,
      animationEasing: 'cubicOut',
      tooltip: {
        backgroundColor: 'rgba(15, 23, 42, 0.92)',
        borderColor: 'rgba(148, 163, 184, 0.25)',
        borderWidth: 1,
        padding: [8, 12],
        textStyle: { color: '#f8fafc', fontSize: 12 },
      },
      ...option,
      aria: { enabled: true },
      textStyle: {
        fontFamily: `'Inter', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif`,
      },
    }, { notMerge: true });
  }, [option]);

  return (
    <div
      ref={container}
      className="admin-chart"
      style={{ height }}
      role="img"
      aria-label={label}
    />
  );
}
