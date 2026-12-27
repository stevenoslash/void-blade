# VOID BLADE

The void responds to you. An interactive cinematic wallpaper in plain JavaScript and WebGL2, with no runtime dependencies.

## Run

The source is native ES modules, so any static server works:

```bash
python3 -m http.server 5173 --bind 127.0.0.1
```

Then open http://localhost:5173. Opening `index.html` through `file://` does not work, because browsers block modules there.

With Node.js 22.12+ (optional, for the minified build):

```bash
npm install
npm run dev
npm run build
```

## Controls

| Input | Effect |
| --- | --- |
| Move | Parallax, moving highlights, blade energy near the cursor, trail when fast |
| Click / Space | Slash |
| Hold and release | Charge, then a stronger crossed slash |
| F / corner button | Fullscreen (Esc exits) |

URL options: `?skip` starts without the intro, `?theme=name` picks a theme, `?debug` exposes `window.voidblade`.

## Deploy to GitHub Pages

No build is required. Push this folder to a repository, then choose Settings > Pages > Deploy from a branch > `main` / root.
On Vercel, import the repository: it runs `npm run build` and serves `dist`.

## Make a new edition

Copy the `crimson` entry of `THEMES` in `src/config.js`, rename it and change the values: colours, energy, particle count, motion, trail, slash, charge and post-processing all live there. The still image, icon and title accent are separate crimson assets.

## Files

| File | Role |
| --- | --- |
| `src/config.js` | Themes and quality limits |
| `src/katana.js` | Procedural sword geometry |
| `src/shaders.js` | Metal, energy, smoke, slash, bloom and composite shaders |
| `src/scene.js` | World state and render passes |
| `src/particles.js`, `src/slash.js`, `src/effects.js` | Embers, slashes, trail and shake |
| `src/interaction.js` | Pointer, touch and keyboard |
| `src/main.js` | Intro, main loop, adaptive resolution, fullscreen |
| `src/assets/void-blade-still.jpg` | 3840x2160 still, also the fallback without WebGL2 |
