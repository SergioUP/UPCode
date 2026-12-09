import { CURSOR_STYLES, type CursorStyleId, type CursorTuning } from "./styles";

export interface CursorPoint {
  readonly x: number;
  readonly y: number;
}
export interface CursorBox extends CursorPoint {
  readonly width: number;
  readonly height: number;
}
interface Sample extends CursorPoint {
  readonly time: number;
}
interface Particle extends Sample {
  readonly vx: number;
  readonly vy: number;
  readonly life: number;
  readonly size: number;
}

export const MAX_CURSOR_PARTICLES = 28;
const MAX_CANVAS_PIXELS = 2_400_000;
const MARKER_LIFETIME = 460;

export function cursorPixelScale(width: number, height: number, ratio: number) {
  return Math.min(ratio, 1.5, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, width * height)));
}

function circle(context: CanvasRenderingContext2D, point: CursorPoint, radius: number) {
  context.beginPath();
  context.arc(point.x, point.y, radius, 0, Math.PI * 2);
}

function stroke(context: CanvasRenderingContext2D, from: CursorPoint, to: CursorPoint) {
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.lineTo(to.x, to.y);
  context.stroke();
}

function paintPointer(context: CanvasRenderingContext2D, point: CursorPoint) {
  context.save();
  context.translate(point.x, point.y);
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(1, 15);
  context.lineTo(5, 11);
  context.lineTo(9, 17);
  context.lineTo(12, 15);
  context.lineTo(8, 9);
  context.lineTo(14, 8);
  context.closePath();
  context.fillStyle = "#fff";
  context.strokeStyle = "#101217";
  context.lineWidth = 1.4;
  context.fill();
  context.stroke();
  context.restore();
}

export function createCursorRenderer(
  canvas: HTMLCanvasElement,
  id: CursorStyleId,
  tuning: CursorTuning,
) {
  let context: CanvasRenderingContext2D | null;
  try {
    context = canvas.getContext("2d");
  } catch {
    return null;
  }
  if (!context) return null;

  const style = CURSOR_STYLES[id];
  const strength = tuning.intensity / 100;
  const glow = tuning.glow / 100;
  const size = 0.6 + (tuning.size / 100) * 1.75;
  const speed = 0.48 + (tuning.speed / 100) * 1.62;
  const lifetime = (120 + tuning.duration * 6) / speed;
  const trailLimit = tuning.trail === 0 ? 0 : 4 + Math.round(tuning.trail * 0.32);
  const trailLifetime = lifetime * (0.25 + (tuning.trail / 100) * 0.9);
  const samples: Sample[] = [];
  const particles: Particle[] = [];
  const pulses: Sample[] = [];

  let color = tuning.color;
  let width = 0;
  let height = 0;
  let scale = 1;
  let latest: Sample | undefined;
  let focus: CursorBox | undefined;
  let marker: CursorBox | undefined;
  let lastFrame: number | undefined;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  function rememberBounds(x: number, y: number, padding: number) {
    left = Math.min(left, x - padding);
    top = Math.min(top, y - padding);
    right = Math.max(right, x + padding);
    bottom = Math.max(bottom, y + padding);
  }

  function clear() {
    if (!Number.isFinite(left)) return;
    const startX = Math.max(0, Math.floor(left));
    const startY = Math.max(0, Math.floor(top));
    const endX = Math.min(width + 1, Math.ceil(right));
    const endY = Math.min(height + 1, Math.ceil(bottom));
    if (endX > startX && endY > startY)
      context!.clearRect(startX, startY, endX - startX, endY - startY);
    left = top = Infinity;
    right = bottom = -Infinity;
  }

  function reset() {
    latest = undefined;
    focus = undefined;
    marker = undefined;
    lastFrame = undefined;
    samples.length = 0;
    particles.length = 0;
    pulses.length = 0;
    clear();
  }

  function spawn(point: Sample, count: number, burst: boolean) {
    for (let index = 0; index < count; index += 1) {
      const angle = Math.random() * Math.PI * 2;
      const motion = burst ? 0.6 : 0.3;
      const velocity = (0.025 + Math.random() * 0.11) * (size + motion) * speed;
      particles.push({
        ...point,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity - (style.trail === "blade" ? 0.035 : 0),
        life: lifetime * (0.38 + Math.random() * 0.5),
        size: (0.6 + Math.random() * 1.9) * size,
      });
    }
    if (particles.length > MAX_CURSOR_PARTICLES)
      particles.splice(0, particles.length - MAX_CURSOR_PARTICLES);
  }

  function move(point: CursorPoint, time: number, target?: CursorBox) {
    latest = { ...point, time };
    focus = target;
    if (!style.trail || trailLimit === 0) return;
    const last = samples.at(-1);
    const distance = last ? Math.hypot(last.x - point.x, last.y - point.y) : 0;
    if (last && time - last.time < trailLifetime && distance < 2) return;
    if (distance > 180) samples.length = 0;
    samples.push(latest);
    if (samples.length > trailLimit) samples.shift();
    if (style.sparks && strength >= 0.43 && distance > 9)
      spawn(latest, strength > 0.72 ? 2 : 1, false);
  }

  function click(point: CursorPoint, time: number) {
    if (id === "system" || !tuning.click || strength === 0) return;
    const pulse = { ...point, time };
    pulses.push(pulse);
    if (pulses.length > 4) pulses.shift();
    if (style.sparks && strength >= 0.43) spawn(pulse, Math.round(3 + 9 * strength), true);
  }

  function paintTrail(ctx: CanvasRenderingContext2D, time: number) {
    const type = style.trail;
    ctx.lineCap = "round";
    for (let index = 0; index < samples.length; index += 1) {
      const point = samples[index]!;
      const age = time - point.time;
      const fade = Math.max(0, 1 - age / trailLifetime);
      const previous = samples[index - 1];
      ctx.globalAlpha = strength * fade * 0.82;
      ctx.fillStyle = color;
      ctx.strokeStyle = color;

      if (type === "mist" || type === "ink") {
        if (index % 2 !== 0 && index < samples.length - 1) continue;
        const x = point.x + Math.sin(point.time * 0.055) * (1 - fade) * size * 9;
        const y = point.y - (1 - fade) * size * (type === "mist" ? 17 : 5);
        const radius = (type === "mist" ? 9 : 6) * size * (1.4 - fade * 0.4 + glow * 0.6);
        const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, "transparent");
        ctx.fillStyle = gradient;
        ctx.globalAlpha *= type === "mist" ? 0.52 : 0.85;
        circle(ctx, { x, y }, radius);
        ctx.fill();
        if (type === "mist" || !previous) continue;
        ctx.globalAlpha *= 0.64;
        ctx.lineWidth = (2 + 5.2 * fade) * size;
        stroke(ctx, previous, point);
        continue;
      }

      if (type === "pixels") {
        const pixel = Math.max(1.5, (1.5 + 2.5 * fade) * size);
        ctx.fillRect(
          Math.floor(point.x / pixel) * pixel,
          Math.floor(point.y / pixel) * pixel,
          pixel,
          pixel,
        );
        if (glow > 0.3) {
          ctx.globalAlpha *= glow * 0.28;
          ctx.fillRect(point.x - pixel, point.y - pixel, pixel * 2, pixel * 2);
        }
        continue;
      }

      if (!previous) continue;
      const wave =
        type === "energy" ? Math.sin(index * 2.6 + point.time * 0.04) * 2.5 * size * fade : 0;
      const end = wave ? { x: point.x + wave, y: point.y - wave } : point;
      const breadth = (type === "blade" ? 4.8 : type === "energy" ? 3.2 : 2) * size * fade + 0.45;
      if (glow > 0) {
        ctx.globalAlpha *= glow * 0.34;
        ctx.lineWidth = breadth + 6 * size * glow;
        stroke(ctx, previous, end);
      }
      ctx.globalAlpha = strength * fade;
      ctx.lineWidth = breadth;
      stroke(ctx, previous, end);
      if (type === "blade" || type === "energy") {
        ctx.strokeStyle = "#fff";
        ctx.globalAlpha *= 0.34 + glow * 0.2;
        ctx.lineWidth = Math.max(0.65, breadth * 0.23);
        stroke(ctx, previous, end);
      }
    }
  }

  function paintMarker(ctx: CanvasRenderingContext2D, point: Sample, time: number, delta: number) {
    const fade = Math.max(0, 1 - (time - point.time) / MARKER_LIFETIME);
    if (!style.marker || fade <= 0) return;
    const radius = (style.marker === "ring" ? 6 : 10) * size;
    const center =
      focus && style.marker === "magnet"
        ? {
            x: point.x * 0.65 + (focus.x + focus.width / 2) * 0.35,
            y: point.y * 0.65 + (focus.y + focus.height / 2) * 0.35,
          }
        : point;
    const destination =
      focus && style.marker === "target"
        ? { x: focus.x - 3, y: focus.y - 3, width: focus.width + 6, height: focus.height + 6 }
        : { x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2 };
    const from = marker ?? {
      ...destination,
      x: point.x - radius,
      y: point.y - radius,
      width: radius * 2,
      height: radius * 2,
    };
    const blend = 1 - Math.exp(-delta * 0.021 * speed);
    marker = {
      x: from.x + (destination.x - from.x) * blend,
      y: from.y + (destination.y - from.y) * blend,
      width: from.width + (destination.width - from.width) * blend,
      height: from.height + (destination.height - from.height) * blend,
    };

    ctx.globalAlpha = strength * Math.min(1, fade * 1.65);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.05 + size * 0.36;
    if (glow > 0.12) {
      ctx.shadowColor = color;
      ctx.shadowBlur = glow * 9;
    }
    const x = marker.x + marker.width / 2;
    const y = marker.y + marker.height / 2;
    if (style.marker === "target") {
      const edge = Math.min(11 * size, marker.width * 0.29, marker.height * 0.29);
      for (const [horizontal, vertical] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ] as const) {
        const cornerX = x + (horizontal * marker.width) / 2;
        const cornerY = y + (vertical * marker.height) / 2;
        ctx.beginPath();
        ctx.moveTo(cornerX - horizontal * edge, cornerY);
        ctx.lineTo(cornerX, cornerY);
        ctx.lineTo(cornerX, cornerY - vertical * edge);
        ctx.stroke();
      }
    } else if (style.marker === "crosshair") {
      circle(ctx, { x, y }, radius * 0.6);
      ctx.stroke();
      for (const direction of [-1, 1]) {
        stroke(ctx, { x: x + radius * direction * 0.8, y }, { x: x + radius * direction * 1.3, y });
        stroke(ctx, { x, y: y + radius * direction * 0.8 }, { x, y: y + radius * direction * 1.3 });
      }
    } else if (style.marker === "magnet") {
      ctx.beginPath();
      const pull = focus ? Math.min(0.5, Math.hypot(point.x - x, point.y - y) / 65) : 0;
      ctx.ellipse(
        x,
        y,
        radius * (1 + pull),
        radius * (1 - pull * 0.45),
        Math.atan2(point.y - y, point.x - x),
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    } else {
      circle(ctx, { x, y }, radius);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }

  return {
    setColor(value: string) {
      color = value || tuning.color;
    },
    resize(nextWidth: number, nextHeight: number, ratio: number) {
      const nextScale = cursorPixelScale(nextWidth, nextHeight, ratio);
      if (nextWidth === width && nextHeight === height && nextScale === scale) return;
      reset();
      width = nextWidth;
      height = nextHeight;
      scale = nextScale;
      canvas.width = Math.max(1, Math.floor(width * scale));
      canvas.height = Math.max(1, Math.floor(height * scale));
      context.setTransform(scale, 0, 0, scale, 0, 0);
    },
    move,
    click,
    reset,
    render(time: number, demoPointer?: CursorPoint) {
      clear();
      const delta = Math.min(30, lastFrame === undefined ? 16 : time - lastFrame);
      lastFrame = time;
      while (samples[0] && time - samples[0].time >= trailLifetime) samples.shift();
      for (let index = particles.length - 1; index >= 0; index -= 1) {
        const particle = particles[index]!;
        if (time - particle.time >= particle.life) particles.splice(index, 1);
      }
      const pulseLife = 230 / speed + lifetime * 0.38;
      while (pulses[0] && time - pulses[0].time >= pulseLife) pulses.shift();
      const markerLive = Boolean(style.marker && latest && time - latest.time < MARKER_LIFETIME);
      const live =
        strength > 0 &&
        (samples.length > 0 || markerLive || particles.length > 0 || pulses.length > 0);
      if (live) {
        for (const point of samples) rememberBounds(point.x, point.y, 3 + size * 46);
        paintTrail(context, time);
        if (latest) paintMarker(context, latest, time, delta);
        if (markerLive && marker) {
          rememberBounds(marker.x, marker.y, 3 + size * 12);
          rememberBounds(marker.x + marker.width, marker.y + marker.height, 3 + size * 12);
        }
        for (const pulse of pulses) {
          const progress = (time - pulse.time) / pulseLife;
          context.globalAlpha = strength * (1 - progress) ** 1.65;
          context.strokeStyle = color;
          context.lineWidth = (1.2 + size * 0.6) * (1 - 0.5 * progress);
          circle(context, pulse, (4 + 19 * progress) * size);
          context.stroke();
          rememberBounds(pulse.x, pulse.y, 3 + 24 * size);
        }
        for (const particle of particles) {
          const age = time - particle.time;
          const fade = 1 - age / particle.life;
          const x = particle.x + particle.vx * age;
          const y = particle.y + particle.vy * age + age * age * 0.000034;
          rememberBounds(x, y, particle.size + 2);
          context.globalAlpha = strength * fade;
          context.fillStyle = color;
          if (style.trail === "pixels") context.fillRect(x, y, particle.size, particle.size);
          else {
            circle(context, { x, y }, Math.max(0.45, fade * particle.size));
            context.fill();
          }
        }
      }
      context.globalAlpha = 1;
      if (demoPointer) {
        paintPointer(context, demoPointer);
        rememberBounds(demoPointer.x, demoPointer.y, 20);
      }
      if (!live && !demoPointer) {
        lastFrame = undefined;
        marker = undefined;
      }
      return live;
    },
  };
}
