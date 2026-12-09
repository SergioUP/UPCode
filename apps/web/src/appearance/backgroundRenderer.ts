import { cursorPixelScale, type CursorPoint } from "../cursor/renderer";
import { BACKGROUNDS, type BackgroundId, type StudioPreferences } from "./preferences";

type Particle = {
  x: number;
  y: number;
  readonly angle: number;
  readonly size: number;
  readonly rate: number;
  readonly phase: number;
};

export function backgroundParticleCount(id: BackgroundId, density: number) {
  const max = { leaves: 38, rain: 95, embers: 52, mist: 6, constellations: 48, ink: 7 }[id];
  return density <= 0 ? 0 : Math.max(1, Math.round(max * Math.min(1, density / 100)));
}

const makeParticle = (): Particle => ({
  x: Math.random(),
  y: Math.random(),
  angle: Math.random() * Math.PI * 2,
  size: 0.3 + Math.random() * 0.7,
  rate: 0.45 + Math.random() * 0.83,
  phase: Math.random() * 20,
});

function makeHalo(color: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const gradient = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, "transparent");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 96, 96);
  return canvas;
}

export function paintBackground(
  canvas: HTMLCanvasElement,
  id: BackgroundId,
  options: StudioPreferences,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const accent = getComputedStyle(canvas).color || BACKGROUNDS[id].color;
  const baseColor =
    options.color ??
    (id === "leaves" || id === "embers" || id === "rain" ? BACKGROUNDS[id].color : accent);
  const shade =
    getComputedStyle(canvas).getPropertyValue("--studio-secondary-accent").trim() || baseColor;
  const halo = id === "mist" || id === "embers" ? makeHalo(baseColor) : null;
  const particles = Array.from(
    { length: backgroundParticleCount(id, options.density) },
    makeParticle,
  );
  const intensity = options.intensity / 100;
  const rate = 0.25 + options.speed * 0.018;
  let width = 0;
  let height = 0;
  let elapsed = 0;

  const positions = () => particles.map((p) => ({ x: p.x * width, y: p.y * height }));

  return {
    resize(nextWidth: number, nextHeight: number) {
      width = Math.max(1, nextWidth);
      height = Math.max(1, nextHeight);
      const ratio = cursorPixelScale(width, height, Math.min(1, window.devicePixelRatio || 1));
      canvas.width = Math.max(1, Math.floor(width * ratio));
      canvas.height = Math.max(1, Math.floor(height * ratio));
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    },
    frame(delta: number, pointer: CursorPoint | undefined) {
      elapsed += delta * rate;
      ctx.clearRect(0, 0, width + 1, height + 1);
      for (let index = 0; index < particles.length; index += 1) {
        const p = particles[index]!;
        const step = delta * p.rate * rate;
        const x = p.x * width;
        const y = p.y * height;
        ctx.fillStyle = baseColor;
        ctx.strokeStyle = baseColor;
        if (id === "leaves") {
          p.x = (p.x + step * 0.046 + Math.sin(elapsed + p.phase) * step * 0.02 + 1) % 1;
          p.y = (p.y + step * 0.078) % 1;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(p.angle + Math.sin(elapsed * 0.7 + p.phase) * 1.4);
          const size = (5 + p.size * 10) * Math.max(0.55, Math.min(1, width / 700));
          ctx.scale(size, size);
          ctx.globalAlpha = intensity * (0.25 + 0.65 * p.size);
          if (!options.color) ctx.fillStyle = [baseColor, "#943939", "#e39c58"][index % 3]!;
          ctx.beginPath();
          ctx.moveTo(0, -0.75);
          ctx.lineTo(0.16, -0.23);
          ctx.lineTo(0.37, -0.34);
          ctx.lineTo(0.33, -0.04);
          ctx.lineTo(0.74, -0.15);
          ctx.lineTo(0.55, 0.15);
          ctx.lineTo(0.68, 0.23);
          ctx.lineTo(0.09, 0.41);
          ctx.lineTo(0, 0.7);
          ctx.lineTo(-0.09, 0.41);
          ctx.lineTo(-0.68, 0.23);
          ctx.lineTo(-0.55, 0.15);
          ctx.lineTo(-0.74, -0.15);
          ctx.lineTo(-0.33, -0.04);
          ctx.lineTo(-0.37, -0.34);
          ctx.lineTo(-0.16, -0.23);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        } else if (id === "rain") {
          p.x = (p.x - step * 0.08 + 1) % 1;
          p.y = (p.y + step * 0.86) % 1;
          const length = 8 + p.size * 22;
          ctx.globalAlpha = intensity * (0.25 + p.size * 0.47);
          ctx.lineWidth = 0.65 + p.size * 0.55;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + length * 0.21, y - length);
          ctx.stroke();
        } else if (id === "embers") {
          p.x = (p.x + Math.cos(elapsed + p.phase) * step * 0.03 + 1) % 1;
          p.y = (p.y - step * 0.095 + 1) % 1;
          ctx.globalAlpha = intensity * (0.3 + (1 + Math.sin(elapsed * 1.7 + p.phase)) * 0.25);
          const size = 1 + p.size * 3.2;
          if (halo) ctx.drawImage(halo, x - size * 2, y - size * 2, size * 4, size * 4);
          ctx.fillRect(x, y, size * 0.44, size * 0.44);
        } else if (id === "mist" && halo) {
          const band = height * (0.32 + p.size * 0.78);
          ctx.globalAlpha = intensity * (0.12 + p.size * 0.3);
          ctx.drawImage(
            halo,
            x - width * 0.65 + Math.sin(elapsed * 0.34 + p.phase) * width * 0.25,
            height * 0.57 + (p.y - 0.5) * height * 0.35 - band * 0.5,
            width * 1.2,
            band,
          );
        } else if (id === "constellations") {
          p.x = (p.x + Math.cos(p.angle) * step * 0.027 + 1) % 1;
          p.y = (p.y + Math.sin(p.angle) * step * 0.034 + 1) % 1;
          ctx.globalAlpha = intensity * (0.37 + p.size * 0.39);
          ctx.beginPath();
          ctx.arc(x, y, 0.85 + p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (id === "ink") {
          ctx.globalAlpha = intensity * (0.095 + 0.09 * p.size);
          ctx.lineWidth = Math.max(8, height * (0.035 + p.size * 0.13));
          if (index % 2 !== 0) ctx.strokeStyle = shade;
          ctx.beginPath();
          for (let segment = 0; segment <= 20; segment += 1) {
            const progress = segment / 20;
            const waveX = -width * 0.1 + width * 1.2 * progress;
            const influence = pointer
              ? (1 - Math.min(1, Math.abs(waveX - pointer.x) / 190)) *
                (pointer.y - height * 0.5) *
                0.2
              : 0;
            const waveY =
              height * (0.49 + index * 0.062) +
              Math.sin(progress * 7.4 + elapsed * 0.45 + p.phase) * height * 0.16 +
              influence;
            if (segment === 0) ctx.moveTo(waveX, waveY);
            else ctx.lineTo(waveX, waveY);
          }
          ctx.stroke();
        }
      }

      if (id === "constellations") {
        const points = positions();
        if (pointer) points.push(pointer);
        const threshold = Math.max(48, Math.min(width * 0.2, 118));
        ctx.strokeStyle = baseColor;
        ctx.lineWidth = 0.75;
        for (let index = 0; index < points.length; index += 1) {
          const a = points[index]!;
          for (let next = index + 1; next < points.length; next += 1) {
            const b = points[next]!;
            const distanceSquared = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
            if (distanceSquared >= threshold ** 2) continue;
            ctx.globalAlpha = intensity * (1 - Math.sqrt(distanceSquared) / threshold) * 0.65;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }
      ctx.globalAlpha = 1;
    },
  };
}
