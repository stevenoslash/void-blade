// Everything that defines a "VOID BLADE: ___" edition lives here.
// Colours are authored as sRGB hex and converted to linear light at load.

const lin = (hex) => [1, 3, 5].map((i) => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

export const THEMES = {
  crimson: {
    colors: {
      void: '#08090D',
      obsidian: '#12141A',
      deep: '#971C31',
      energy: '#F14C58',
      metal: '#B8BDC8',
      highlight: '#F5F5F5',
    },
    energy: { idle: 0.36, proximity: 0.95, charge: 1.5, pulseSpeed: 0.85 },
    particles: { max: 1100, ambient: 120 },
    motion: { bob: 0.075, sway: 0.03, parallax: 0.15, damping: 5 },
    trail: { minSpeed: 5, maxSpeed: 38, width: 0.26, life: 0.46 },
    slash: { duration: 0.68, cooldown: 0.2, width: 0.42, shake: 0.05 },
    charge: { holdDelay: 0.22, fullAfter: 1.5 },
    post: { exposure: 1.12, bloom: 0.62, grain: 0.016, distortion: 0.02 },
  },
};

export const QUALITY = {
  maxDpr: 2,
  minDpr: 1.5, // supersample standard-density displays; adaptive scaling backs off if needed
  maxPixels: 5.2e6, // ~ 3040x1710; larger canvases are upscaled by the browser
  minScale: 0.5,
  msaa: 4,
  blurredFps: 24,
};

export function loadTheme(name) {
  const theme = THEMES[Object.hasOwn(THEMES, name) ? name : 'crimson'];
  const linear = {};
  for (const key in theme.colors) linear[key] = lin(theme.colors[key]);
  return { ...theme, linear };
}
