import type { AnimatedScene, Setting } from "@/lib/animated-video";

export const STAGE_W = 1280;
export const STAGE_H = 720;
const W = STAGE_W;
const H = STAGE_H;

type Palette = { top: string; bottom: string; far: string; ground: string; orb: string | null };
const PALETTES: Record<Setting, Palette> = {
  sky: { top: "#3d7ff5", bottom: "#bfe0ff", far: "#ffffff", ground: "#ffffff", orb: "#ffd76a" },
  night: { top: "#070b24", bottom: "#27306b", far: "#161c47", ground: "#0e1433", orb: "#f3f0d8" },
  space: { top: "#04030f", bottom: "#1a1245", far: "#3a2a8a", ground: "#5a45c8", orb: null },
  ocean: { top: "#5cb8ff", bottom: "#d5f1ff", far: "#2a86d8", ground: "#12509f", orb: "#ffe08a" },
  underwater: { top: "#0f7fb5", bottom: "#052a52", far: "#0b4a78", ground: "#c9b27a", orb: null },
  forest: { top: "#7fd0f0", bottom: "#e4f7d4", far: "#2f7d4f", ground: "#3f9a55", orb: "#ffe08a" },
  mountains: { top: "#5a9bf0", bottom: "#f4d9c4", far: "#6a76a8", ground: "#5d9a6a", orb: "#ffd76a" },
  desert: { top: "#f7a04a", bottom: "#ffe2a8", far: "#e0994a", ground: "#d98a3a", orb: "#fff1c2" },
  snow: { top: "#8fb8e8", bottom: "#eef6ff", far: "#c9dcf2", ground: "#ffffff", orb: "#fff7d8" },
  city: { top: "#5a7df0", bottom: "#ffd0b0", far: "#3a4270", ground: "#2a2f4a", orb: "#ffd76a" },
  room: { top: "#e8d9c4", bottom: "#f4eadc", far: "#c9a57a", ground: "#a87f55", orb: null },
  abstract: { top: "#1a3fc8", bottom: "#0a1550", far: "#4f7bff", ground: "#2a55e0", orb: null },
};

type Look = { shadow: boolean; badge: boolean; tint: string | null; outline: boolean };
const LOOKS: Record<string, Look> = {
  "storybook-3d": { shadow: true, badge: false, tint: null, outline: false },
  illustrated: { shadow: false, badge: false, tint: null, outline: true },
  paper: { shadow: true, badge: false, tint: "rgba(255,236,200,0.14)", outline: false },
  clay: { shadow: true, badge: false, tint: "rgba(255,150,90,0.12)", outline: false },
  motion: { shadow: false, badge: true, tint: null, outline: false },
};

const FLOATING: Setting[] = ["sky", "space", "underwater", "abstract", "ocean"];
const CLOUDY: Setting[] = ["sky", "ocean", "forest", "mountains", "desert", "snow", "city"];

/** Same number for the same input, so a scene looks identical every time it plays. */
const rand = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const easeOut = (value: number) => 1 - Math.pow(1 - clamp(value), 3);
const easeBack = (value: number) => {
  const x = clamp(value) - 1;
  return 1 + 2.7 * x * x * x + 1.7 * x * x;
};

function layer(ctx: CanvasRenderingContext2D, look: Look, color: string, draw: () => void) {
  ctx.save();
  if (look.shadow) {
    ctx.shadowColor = "rgba(0,0,0,0.28)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = -6;
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  draw();
  ctx.fill();
  if (look.outline) {
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "rgba(10,14,40,0.55)";
    ctx.lineWidth = 4;
    ctx.stroke();
  }
  ctx.restore();
}

function wavyBand(
  ctx: CanvasRenderingContext2D,
  base: number,
  height: number,
  length: number,
  shift: number,
) {
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 20) ctx.lineTo(x, base + Math.sin(x / length + shift) * height);
  ctx.lineTo(W, H);
  ctx.closePath();
}

function backdrop(
  ctx: CanvasRenderingContext2D,
  setting: Setting,
  t: number,
  seed: number,
  look: Look,
) {
  const p = PALETTES[setting];
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, p.top);
  sky.addColorStop(1, p.bottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  if (setting === "night" || setting === "space") {
    for (let i = 0; i < 80; i++) {
      ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.3 + i));
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(rand(i + seed) * W, rand(i * 3 + seed) * H * 0.7, 1 + rand(i * 7) * 2.2, 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (p.orb) {
    const x = W * 0.82;
    const y = 140 + Math.sin(t * 0.4) * 8;
    const glow = ctx.createRadialGradient(x, y, 30, x, y, 190);
    glow.addColorStop(0, `${p.orb}aa`);
    glow.addColorStop(1, `${p.orb}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(x - 200, y - 200, 400, 400);
    ctx.fillStyle = p.orb;
    ctx.beginPath();
    ctx.arc(x, y, 62, 0, 7);
    ctx.fill();
  }
  if (CLOUDY.includes(setting)) {
    ctx.fillStyle = "rgba(255,255,255,0.86)";
    for (let i = 0; i < 4; i++) {
      const x = ((rand(i + seed) * W + t * (10 + i * 5)) % (W + 320)) - 160;
      const y = 80 + rand(i * 5 + seed) * 170;
      const size = 34 + rand(i * 9) * 26;
      ctx.beginPath();
      ctx.arc(x, y, size, 0, 7);
      ctx.arc(x + size, y + 8, size * 0.8, 0, 7);
      ctx.arc(x - size, y + 10, size * 0.7, 0, 7);
      ctx.fill();
    }
  }

  if (setting === "space") {
    layer(ctx, look, p.far, () => ctx.arc(W * 0.16, H * 0.24, 70, 0, 7));
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(W * 0.16, H * 0.24, 118, 26, -0.35 + Math.sin(t * 0.3) * 0.04, 0, 7);
    ctx.stroke();
    layer(ctx, look, p.ground, () => ctx.arc(W / 2, H + 560, 760, 0, 7));
  } else if (setting === "abstract") {
    for (let i = 0; i < 7; i++) {
      ctx.globalAlpha = 0.2 + rand(i) * 0.25;
      ctx.fillStyle = i % 2 ? p.far : p.ground;
      ctx.beginPath();
      ctx.arc(
        rand(i + seed) * W + Math.sin(t * 0.4 + i) * 40,
        rand(i * 4 + seed) * H + Math.cos(t * 0.3 + i) * 30,
        70 + rand(i * 6) * 150,
        0,
        7,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (setting === "ocean") {
    for (let k = 0; k < 3; k++)
      layer(ctx, look, k === 2 ? p.ground : p.far, () =>
        wavyBand(ctx, H * (0.6 + k * 0.1), 14, 90 + k * 30, t * (1.3 - k * 0.3) + k * 2),
      );
  } else if (setting === "underwater") {
    ctx.fillStyle = "rgba(255,255,255,0.07)";
    for (let i = 0; i < 5; i++) {
      const x = 120 + i * 260 + Math.sin(t * 0.5 + i) * 40;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 90, 0);
      ctx.lineTo(x - 60, H);
      ctx.lineTo(x - 240, H);
      ctx.fill();
    }
    layer(ctx, look, p.ground, () => wavyBand(ctx, H * 0.86, 12, 130, seed));
    ctx.strokeStyle = "#2fae7a";
    ctx.lineWidth = 12;
    ctx.lineCap = "round";
    for (let i = 0; i < 9; i++) {
      const x = 60 + i * 150 + rand(i + seed) * 50;
      ctx.beginPath();
      ctx.moveTo(x, H * 0.9);
      ctx.quadraticCurveTo(x + Math.sin(t * 1.2 + i) * 40, H * 0.78, x + Math.sin(t + i) * 26, H * 0.68);
      ctx.stroke();
    }
  } else if (setting === "room") {
    ctx.fillStyle = "#9cc8f0";
    ctx.fillRect(W * 0.64, 110, 280, 220);
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 12;
    ctx.strokeRect(W * 0.64, 110, 280, 220);
    ctx.beginPath();
    ctx.moveTo(W * 0.64 + 140, 110);
    ctx.lineTo(W * 0.64 + 140, 330);
    ctx.stroke();
    layer(ctx, look, p.ground, () => ctx.rect(0, H * 0.72, W, H));
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.beginPath();
    ctx.ellipse(W / 2, H * 0.86, 420, 60, 0, 0, 7);
    ctx.fill();
  } else if (setting !== "sky") {
    if (setting === "mountains" || setting === "snow") {
      layer(ctx, look, p.far, () => {
        ctx.moveTo(0, H);
        for (let i = 0; i <= 6; i++) {
          ctx.lineTo(i * 220 - 110, H * 0.72);
          ctx.lineTo(i * 220, H * (0.3 + rand(i + seed) * 0.22));
        }
        ctx.lineTo(W, H);
      });
    } else if (setting === "city" || setting === "night") {
      for (let i = 0; i < 14; i++) {
        const height = 150 + rand(i + seed) * 250;
        const x = i * 96 - 20;
        layer(ctx, look, p.far, () => ctx.rect(x, H * 0.74 - height, 84, height + 40));
        for (let row = 0; row < height / 44 - 1; row++)
          for (let col = 0; col < 2; col++) {
            const lit = rand(i * 31 + row * 7 + col + Math.floor(t / 3 + rand(i + row))) > 0.45;
            ctx.fillStyle = lit ? "#ffe9a0" : "rgba(255,255,255,0.12)";
            ctx.fillRect(x + 16 + col * 32, H * 0.74 - height + 20 + row * 44, 20, 24);
          }
      }
    } else if (setting === "forest") {
      for (let i = 0; i < 12; i++) {
        const x = i * 112 + rand(i + seed) * 40;
        const size = 150 + rand(i * 3 + seed) * 120;
        const sway = Math.sin(t * 0.9 + i) * 8;
        ctx.fillStyle = "#6b4a2f";
        ctx.fillRect(x - 9, H * 0.74 - size * 0.4, 18, size * 0.4 + 10);
        layer(ctx, look, i % 2 ? p.far : "#3d9460", () => {
          ctx.moveTo(x + sway, H * 0.74 - size);
          ctx.lineTo(x + size * 0.36, H * 0.74 - size * 0.3);
          ctx.lineTo(x - size * 0.36, H * 0.74 - size * 0.3);
          ctx.closePath();
        });
      }
    } else if (setting === "desert") {
      layer(ctx, look, p.far, () => wavyBand(ctx, H * 0.62, 34, 190, seed));
    }
    layer(ctx, look, p.ground, () => wavyBand(ctx, H * 0.76, 16, 260, seed * 1.7));
  }
}

function particles(ctx: CanvasRenderingContext2D, effect: AnimatedScene["effect"], t: number) {
  if (effect === "none" || effect === "stars") return;
  const count = effect === "rain" ? 70 : 40;
  for (let i = 0; i < count; i++) {
    const speed = effect === "rain" ? 900 : effect === "bubbles" || effect === "sparks" ? -110 : 110;
    const travel = (rand(i * 9) * H + t * speed * (0.6 + rand(i))) % (H + 60);
    const y = speed < 0 ? H + 30 + travel : travel - 30;
    const x = rand(i) * W + Math.sin(t * 1.4 + i) * (effect === "rain" ? 0 : 26);
    ctx.globalAlpha = 0.55 + rand(i * 5) * 0.4;
    if (effect === "rain") {
      ctx.strokeStyle = "#cfe6ff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 6, y + 26);
      ctx.stroke();
    } else if (effect === "bubbles") {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 4 + rand(i * 2) * 9, 0, 7);
      ctx.stroke();
    } else {
      ctx.fillStyle =
        effect === "snow" ? "#ffffff" : effect === "sparks" ? "#ffb84a" : i % 2 ? "#e0843a" : "#c9a53a";
      ctx.beginPath();
      if (effect === "leaves") ctx.ellipse(x, y, 9, 4, t * 2 + i, 0, 7);
      else ctx.arc(x, y, 2.5 + rand(i * 2) * 3.5, 0, 7);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function figures(ctx: CanvasRenderingContext2D, scene: AnimatedScene, t: number, look: Look) {
  const floating = FLOATING.includes(scene.setting);
  const count = scene.figures.length;
  scene.figures.forEach((item, i) => {
    const size = count === 1 ? 250 : count === 2 ? 200 : 160;
    let x = W * (count === 1 ? 0.5 : count === 2 ? 0.32 + i * 0.36 : 0.22 + i * 0.28);
    let y = H * (floating ? 0.52 : 0.7) - size * 0.35;
    const local = t - i * 0.35;
    let scale = easeBack(local / 0.6);
    let turn = 0;
    if (item.motion === "float") y += Math.sin(t * 1.4 + i) * 18;
    else if (item.motion === "bounce") y -= Math.abs(Math.sin(t * 3 + i)) * 60;
    else if (item.motion === "enter-left") x = -200 + (x + 200) * easeOut(local / 2.2);
    else if (item.motion === "enter-right") x = W + 200 - (W + 200 - x) * easeOut(local / 2.2);
    else if (item.motion === "pulse") scale *= 1 + Math.sin(t * 3) * 0.08;
    else if (item.motion === "rise") y += (1 - easeOut(local / 2.2)) * H * 0.6;
    else if (item.motion === "fall") y -= (1 - easeOut(local / 1.8)) * H * 0.8;
    else if (item.motion === "spin") turn = Math.sin(t * 1.6 + i) * 0.35;
    else scale *= 1 + Math.sin(t * 1.5 + i) * 0.025;
    if (item.motion.startsWith("enter")) y -= Math.abs(Math.sin(t * 5)) * 10 * (1 - easeOut(local / 2.2));
    if (scale <= 0) return;

    if (!floating) {
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.beginPath();
      ctx.ellipse(x, H * 0.7 + size * 0.12, size * 0.34 * scale, size * 0.07, 0, 0, 7);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    ctx.scale(scale, scale);
    if (look.badge) {
      ctx.fillStyle = "rgba(255,255,255,0.16)";
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.72, 0, 7);
      ctx.fill();
    }
    if (look.shadow) {
      ctx.shadowColor = "rgba(0,0,0,0.35)";
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 12;
    }
    ctx.font = `${size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(item.figure, 0, 0);
    ctx.restore();
  });
}

function heading(ctx: CanvasRenderingContext2D, text: string, t: number) {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return;
  ctx.font = '700 54px ui-sans-serif, system-ui, "Segoe UI", sans-serif';
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const space = ctx.measureText(" ").width;
  const widths = words.map((word) => ctx.measureText(word).width);
  const total = widths.reduce((sum, width) => sum + width, 0) + space * (words.length - 1);
  let x = (W - total) / 2;
  ctx.globalAlpha = 0.42 * clamp((t - 0.2) / 0.4);
  ctx.fillStyle = "#050814";
  ctx.beginPath();
  ctx.roundRect(x - 32, 54, total + 64, 88, 44);
  ctx.fill();
  words.forEach((word, i) => {
    const shown = easeOut((t - 0.4 - i * 0.16) / 0.35);
    ctx.globalAlpha = shown;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(word, x, 100 + (1 - shown) * 22);
    x += widths[i]! + space;
  });
  ctx.globalAlpha = 1;
}

/** Draws one moment of a scene; `t` is the time in seconds since the scene started. */
export function drawScene(
  ctx: CanvasRenderingContext2D,
  scene: AnimatedScene,
  t: number,
  styleId: string,
  seed: number,
) {
  const look = LOOKS[styleId] ?? LOOKS["illustrated"]!;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  // Slow cinematic camera drift and a gentle push-in keep the scene from feeling static.
  const progress = clamp(t / 15);
  const zoom = 1 + progress * 0.065;
  ctx.translate(W / 2 + Math.sin(t * 0.16) * 10, H / 2 + Math.cos(t * 0.13) * 6);
  ctx.scale(zoom, zoom);
  ctx.translate(-W / 2, -H / 2);
  backdrop(ctx, scene.setting, t, seed + 1, look);
  particles(ctx, scene.effect, t);
  figures(ctx, scene, t, look);
  heading(ctx, scene.heading, t);
  if (look.tint) {
    ctx.fillStyle = look.tint;
    ctx.fillRect(0, 0, W, H);
  }
  const edge = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H);
  edge.addColorStop(0, "rgba(0,0,0,0)");
  edge.addColorStop(1, "rgba(0,0,0,0.38)");
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, W, H);
  if (t < 0.4) {
    ctx.fillStyle = `rgba(0,0,0,${1 - t / 0.4})`;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}
