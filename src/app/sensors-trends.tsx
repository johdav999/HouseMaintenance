"use client";

import { useEffect, useRef } from "react";
import { sensorMetrics, type SensorConnection } from "../domain/sensors";
import type { Reading } from "../domain/workspace";
import { displayTimestamp } from "./workspace-controls";

export function readingValue(value: number, metric: SensorConnection["metric"]) {
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)} ${sensorMetrics[metric].unit}`;
}

export function SensorTrend({ sensor, readings, start, end, timeZone, baseline }: {
  sensor: SensorConnection;
  readings: Reading[];
  start: number;
  end: number;
  timeZone: string;
  baseline?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !readings.length) return;
    const points = readings.map(row => ({ time: Date.parse(row.recordedAt), value: row.value }));
    function draw() {
      if (!canvas) return;
      const { width, height } = canvas.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      const context = canvas.getContext("2d");
      if (!context || width < 100) return;
      context.scale(ratio, ratio);
      const theme = getComputedStyle(canvas);
      const ink = theme.getPropertyValue("--muted").trim();
      const primary = theme.getPropertyValue("--primary").trim();
      const border = theme.getPropertyValue("--border").trim();
      const left = 60;
      const right = width - 12;
      const top = 14;
      const bottom = height - 14;
      let minimum = baseline ?? points[0].value;
      let maximum = minimum;
      for (const point of points) {
        minimum = Math.min(minimum, point.value);
        maximum = Math.max(maximum, point.value);
      }
      const padding = Math.max((maximum - minimum) * .1, maximum * .005, .01);
      minimum -= padding;
      maximum += padding;
      const x = (time: number) => left + (time - start) / (end - start) * (right - left);
      const y = (value: number) => bottom - (value - minimum) / (maximum - minimum) * (bottom - top);
      const axis = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4 });
      context.font = "11px system-ui";
      context.textAlign = "right";
      context.textBaseline = "middle";
      context.fillStyle = ink;
      context.strokeStyle = border;
      for (const fraction of [0, .25, .5, .75, 1]) {
        const tick = minimum + fraction * (maximum - minimum);
        const row = y(tick);
        context.beginPath();
        context.moveTo(left, row);
        context.lineTo(right, row);
        context.stroke();
        context.fillText(axis.format(tick), left - 8, row, left - 10);
      }
      if (baseline !== undefined) {
        context.setLineDash([5, 5]);
        context.strokeStyle = ink;
        context.beginPath();
        context.moveTo(left, y(baseline));
        context.lineTo(right, y(baseline));
        context.stroke();
        context.setLineDash([]);
      }
      context.strokeStyle = primary;
      context.fillStyle = primary;
      context.lineWidth = 2;
      let previous: typeof points[number] | undefined;
      const maxGap = sensor.expectedIntervalMinutes * 2 * 60_000;
      context.beginPath();
      for (const point of points) {
        if (previous && point.time - previous.time <= maxGap) context.lineTo(x(point.time), y(point.value));
        else context.moveTo(x(point.time), y(point.value));
        previous = point;
      }
      context.stroke();
      for (const point of points) {
        if (points.length <= 60) context.fillRect(x(point.time) - 2, y(point.value) - 2, 4, 4);
        else context.fillRect(x(point.time), y(point.value), 1.5, 1.5);
      }
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [sensor.expectedIntervalMinutes, readings, start, end, baseline]);

  const ticks = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone });
  return <div className="sensor-chart">
    {readings.length > 0 ? <>
      <div className="sensor-chart-key small muted"><span><i />{sensorMetrics[sensor.metric].unit}</span>
        {baseline !== undefined && <span><i className="baseline-key" />Baseline</span>}
      </div>
      <canvas ref={ref} role="img" aria-label={`${sensorMetrics[sensor.metric].label} over time in ${sensorMetrics[sensor.metric].unit}. Recent values are listed below.`} />
      <div className="sensor-chart-dates small muted" aria-hidden="true"><span>{ticks.format(start)}</span>
        <span>{ticks.format((start + end) / 2)}</span><span>{ticks.format(end)}</span></div>
    </> : <p className="sensor-chart-empty muted">There are no readings in this time range.</p>}
  </div>;
}

export function SensorReadingList({ readings, timeZone }: { readings: Reading[]; timeZone: string }) {
  return <ul className="sensor-reading-list">
    {readings.map(row => <li key={row.id}>
      <time dateTime={row.recordedAt}>{displayTimestamp(row.recordedAt, timeZone)}</time>
      <strong>{readingValue(row.value, row.metric)}</strong>
    </li>)}
  </ul>;
}
