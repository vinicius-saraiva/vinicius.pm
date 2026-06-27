"use client";

import { useEffect, useRef, useState } from "react";
import { geoNaturalEarth1, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import type { Topology } from "topojson-specification";
import type { FeatureCollection, Geometry } from "geojson";
import studentData from "../../data/student-locations.json";

type CityData = {
  city: string;
  lat: number;
  lng: number;
  count: number;
  edition: number;
};

function aggregateCities(): CityData[] {
  const map = new Map<string, CityData>();
  for (const s of studentData) {
    const key = `${s.lat.toFixed(2)},${s.lng.toFixed(2)}`;
    const existing = map.get(key);
    if (existing) {
      existing.count++;
      // Color a city by its most recent edition
      if (s.edition > existing.edition) existing.edition = s.edition;
    } else {
      map.set(key, {
        city: s.city,
        lat: s.lat,
        lng: s.lng,
        count: 1,
        edition: s.edition,
      });
    }
  }
  return Array.from(map.values());
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    parseInt(h.substring(0, 2), 16),
    parseInt(h.substring(2, 4), 16),
    parseInt(h.substring(4, 6), 16),
  ];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

// Editions present, sorted oldest → newest
const EDITIONS = Array.from(new Set(studentData.map((s) => s.edition))).sort(
  (a, b) => a - b
);
const MIN_ED = EDITIONS[0];
const MAX_ED = EDITIONS[EDITIONS.length - 1];

// A slightly different blue per edition, derived from the accent's HSL.
// Newest edition = the accent itself; older editions step lighter + more indigo.
function editionShade(
  ah: number,
  asat: number,
  al: number,
  edition: number
): [number, number, number] {
  const span = Math.max(1, MAX_ED - MIN_ED);
  const age = (MAX_ED - edition) / span; // 0 newest → 1 oldest
  return hslToRgb(
    ah + age * 16,
    Math.max(0, asat - age * 0.05),
    Math.min(1, al + age * 0.13)
  );
}

export function StudentMap() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [worldData, setWorldData] = useState<FeatureCollection<Geometry> | null>(null);
  const [swatches, setSwatches] = useState<string[]>([]);
  const cities = aggregateCities();

  // Resolve the legend swatch colors from the live accent (theme-aware)
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const accentHex =
      getComputedStyle(el).getPropertyValue("--accent").trim() || "#3450DB";
    const [ah, asat, al] = rgbToHsl(...hexToRgb(accentHex));
    setSwatches(
      EDITIONS.map((ed) => {
        const [r, g, b] = editionShade(ah, asat, al, ed);
        return `rgb(${r},${g},${b})`;
      })
    );
  }, []);

  useEffect(() => {
    fetch("/world-110m.json")
      .then((r) => r.json())
      .then((topo: Topology) => {
        const countries = feature(
          topo,
          topo.objects.countries
        ) as FeatureCollection<Geometry>;
        setWorldData(countries);
      });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !worldData) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;

    ctx.clearRect(0, 0, w, h);

    // Get theme colors
    const styles = getComputedStyle(canvas);
    const borderColor = styles.getPropertyValue("--border-strong").trim() || "#C8C5BF";
    const accentHex = styles.getPropertyValue("--accent").trim() || "#3450DB";
    const [r, g, b] = hexToRgb(accentHex);

    // Build a slightly different blue per edition, derived from the live accent.
    const [ah, asat, al] = rgbToHsl(r, g, b);
    const shadeFor = (edition: number) => editionShade(ah, asat, al, edition);

    // On mobile, zoom tighter on Italy so dots are readable
    const mobile = w < 500;
    const projection = geoNaturalEarth1()
      .center(mobile ? [12.5, 42.5] : [8, 42])
      .scale(mobile ? w * 3.5 : w * 1.6)
      .translate([w * 0.45, h / 2]);

    const path = geoPath(projection, ctx);

    // Draw countries — fill + stroke
    for (const feat of worldData.features) {
      ctx.beginPath();
      path(feat);
      ctx.fillStyle = "rgba(0,0,0,0.02)";
      ctx.fill();
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }

    // Draw student dots
    for (const city of cities) {
      const coords = projection([city.lng, city.lat]);
      if (!coords) continue;
      const [x, y] = coords;
      const radius = Math.min(2.5 + city.count * 0.7, 6);
      const [cr, cg, cb] = shadeFor(city.edition);

      // Glow
      ctx.beginPath();
      ctx.arc(x, y, radius + 5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${cr},${cg},${cb},0.12)`;
      ctx.fill();

      // Dot
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${cr},${cg},${cb},0.7)`;
      ctx.fill();
    }

  }, [worldData, cities]);

  // Resize handler
  useEffect(() => {
    const handleResize = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        // Trigger re-render by dispatching a custom event
        canvas.dispatchEvent(new Event("resize"));
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  return (
    <div className="relative w-full aspect-[2.4/1] max-sm:aspect-[1.4/1]">
      <canvas
        ref={canvasRef}
        className="w-full h-full"
        style={{ display: "block" }}
      />
      <div className="absolute bottom-2 left-0 flex flex-wrap items-center gap-x-3 gap-y-1.5 font-mono text-[10px] text-text-dim tracking-[0.03em]">
        <span className="flex items-center gap-2">
          {EDITIONS.map((ed, i) => (
            <span key={ed} className="flex items-center gap-1">
              <span
                className="w-1.5 h-1.5 rounded-full inline-block"
                style={{ background: swatches[i] ?? "var(--accent)", opacity: 0.8 }}
              />
              S{ed}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}
