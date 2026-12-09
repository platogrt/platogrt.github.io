/* Coloring Plato's Cave: page behavior.
   - videos load only when they come near the screen, and play only while visible
   - each gallery has a row of scene tabs; switching keeps the same point in the orbit
   - "compare" galleries cut the 4-panel orbit video into input / PlatoNeRF / ours,
     with a draggable diagonal divider between our depth and our RGB
   - click a result to pause or resume it */

/* ------------------------------------------------------------------ */
/* Visibility. Observed elements are videos, or containers holding one in ._video. */

const visible = new WeakSet();
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const v = e.target._video || e.target;
    if (e.isIntersecting) {
      visible.add(v);
      if (!v.getAttribute("src") && v.dataset.src) v.src = v.dataset.src;
      if (!v.dataset.userPaused) v.play().catch(() => {});
    } else {
      visible.delete(v);
      v.pause();
    }
  }
}, { rootMargin: "150px 0px", threshold: 0.05 });

document.querySelectorAll("video.lazy").forEach((v) => io.observe(v));

function togglePause(v) {
  if (v.paused) { delete v.dataset.userPaused; v.play().catch(() => {}); }
  else { v.dataset.userPaused = "1"; v.pause(); }
}

/* Swap a video's source, keeping the orbit position and play state. */
function swapSource(v, src, poster) {
  const frac = v.duration ? v.currentTime / v.duration : 0;
  v.dataset.src = src;
  if (poster !== undefined) v.poster = poster;
  if (v.getAttribute("src") || visible.has(v)) {
    // preload="none" would stop a new src from loading on its own, so load it explicitly
    v.preload = "auto";
    v.src = src;
    v.addEventListener("loadedmetadata", () => { v.currentTime = frac * v.duration; }, { once: true });
    if (!v.dataset.userPaused && visible.has(v)) v.play().catch(() => {});
    else v.load();
  }
}

function parseScenes(el) {
  return el.dataset.scenes.split(",").map((s) => {
    const i = s.indexOf(":");
    return [s.slice(0, i).trim(), s.slice(i + 1).trim()];
  });
}

function tabsHtml(scenes) {
  return `<div class="tabs" role="group">${scenes.map(([id, label], i) =>
    `<button type="button" data-id="${id}" aria-pressed="${i === 0}">${label}</button>`).join("")}</div>`;
}

function onTab(gallery, fn) {
  gallery.querySelector(".tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.getAttribute("aria-pressed") === "true") return;
    gallery.querySelectorAll(".tabs button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    fn(b.dataset.id);
  });
}

/* ------------------------------------------------------------------ */
/* Plain galleries: one video per scene */

document.querySelectorAll(".gallery:not(.compare)").forEach((gallery) => {
  const kind = gallery.dataset.kind;
  const scenes = parseScenes(gallery);
  gallery.innerHTML = `${tabsHtml(scenes)}<div class="frame"><video muted loop playsinline preload="none"></video></div>`;

  const v = gallery.querySelector("video");
  const src = (id) => `static/videos/${id}_${kind}.mp4`;
  const poster = (id) => `static/images/${id}_${kind}.jpg`;
  v.dataset.src = src(scenes[0][0]);
  v.poster = poster(scenes[0][0]);
  io.observe(v);
  v.addEventListener("click", () => togglePause(v));
  onTab(gallery, (id) => swapSource(v, src(id), poster(id)));
});

/* ------------------------------------------------------------------ */
/* Compare galleries: input | PlatoNeRF depth | ours (depth / RGB divider) */

// Panel layout inside every *_orbit.mp4: 512 px panels at these x offsets, labels in the top 34 px.
// A 2 px inset keeps the white gutters out of the crops.
// Each layout names where its panels sit in the video. The divider shows `left` on the
// left of the diagonal and `right` on the right; `extra` is an optional middle panel.
const LAYOUTS = {
  default: { // simulated + real: input | PlatoNeRF depth | ours depth | ours RGB
    input: 0, extra: { x: 520, label: "PlatoNeRF (depth only)" },
    left: { x: 1040, tag: "Depth" }, right: { x: 1560, tag: "RGB" }, caption: "Ours",
  },
  ood: { // input | ours depth | ours RGB
    input: 0, left: { x: 520, tag: "Depth" }, right: { x: 1040, tag: "RGB" }, caption: "Ours",
  },
  refine: { // degraded / three-bounce: input | LiDAR-only depth | RGB-refined depth
    input: 0, left: { x: 520, tag: "LiDAR only" }, right: { x: 1040, tag: "RGB refined" }, caption: "Ours, depth",
  },
};
const INSET = 2, TOP = 34 + INSET, SIZE = 512 - 2 * INSET;
const SLANT = 0.14; // half the horizontal run of the diagonal, as a fraction of the panel width

document.querySelectorAll(".gallery.compare").forEach((gallery) => {
  const scenes = parseScenes(gallery);
  const PANEL = LAYOUTS[gallery.dataset.layout] || LAYOUTS.default;
  const hasPn = !!PANEL.extra;
  gallery.innerHTML = `
    ${tabsHtml(scenes)}
    <div class="cmp${hasPn ? "" : " cmp-2"}">
      <figure><canvas class="c-input" width="${SIZE}" height="${SIZE}"></canvas><figcaption>Input view</figcaption></figure>
      ${hasPn ? `<figure><canvas class="c-pn" width="${SIZE}" height="${SIZE}"></canvas><figcaption>${PANEL.extra.label}</figcaption></figure>` : ""}
      <figure class="ours">
        <div class="ours-wrap">
          <video class="src-video" muted loop playsinline preload="none" aria-hidden="true"></video>
          <canvas class="c-ours" width="${SIZE}" height="${SIZE}" aria-label="${PANEL.caption}. Drag to move the divider between ${PANEL.left.tag} and ${PANEL.right.tag}."></canvas>
          <span class="tag tag-l">${PANEL.left.tag}</span><span class="tag tag-r">${PANEL.right.tag}</span>
        </div>
        <figcaption><b>${PANEL.caption}</b></figcaption>
      </figure>
    </div>`;

  const cmp = gallery.querySelector(".cmp");
  const v = cmp.querySelector("video");
  const cIn = cmp.querySelector(".c-input").getContext("2d");
  const cPn = hasPn ? cmp.querySelector(".c-pn").getContext("2d") : null;
  const oursCanvas = cmp.querySelector(".c-ours");
  const cOurs = oursCanvas.getContext("2d");
  const tagL = cmp.querySelector(".tag-l");
  const tagR = cmp.querySelector(".tag-r");
  cmp._video = v;

  const poster = new Image();
  let split = SIZE / 2; // divider x at mid-height, in canvas pixels

  const src = (id) => `static/videos/${id}_orbit.mp4`;
  const posterSrc = (id) => `static/images/${id}_orbit.jpg`;

  function draw() {
    const from = v.readyState >= 2 ? v : poster.complete && poster.naturalWidth ? poster : null;
    if (!from) return;
    const W = SIZE, H = SIZE, s = SLANT * W;
    const crop = (ctx, x) => ctx.drawImage(from, x + INSET, TOP, SIZE, SIZE, 0, 0, W, H);
    crop(cIn, PANEL.input);
    if (cPn) crop(cPn, PANEL.extra.x);

    // ours: right panel everywhere, left panel on the left of the diagonal "/"
    crop(cOurs, PANEL.right.x);
    const xTop = split + s, xBot = split - s;
    cOurs.save();
    cOurs.beginPath();
    cOurs.moveTo(0, 0); cOurs.lineTo(xTop, 0); cOurs.lineTo(xBot, H); cOurs.lineTo(0, H);
    cOurs.closePath(); cOurs.clip();
    crop(cOurs, PANEL.left.x);
    cOurs.restore();

    // divider line and grip
    cOurs.strokeStyle = "#fff";
    cOurs.lineWidth = 3;
    cOurs.beginPath(); cOurs.moveTo(xTop, 0); cOurs.lineTo(xBot, H); cOurs.stroke();
    const gx = split, gy = H / 2, r = 17;
    cOurs.fillStyle = "#fff";
    cOurs.beginPath(); cOurs.arc(gx, gy, r, 0, Math.PI * 2); cOurs.fill();
    cOurs.fillStyle = "#15171b";
    cOurs.beginPath(); cOurs.moveTo(gx - 3, gy - 6); cOurs.lineTo(gx - 10, gy); cOurs.lineTo(gx - 3, gy + 6); cOurs.fill();
    cOurs.beginPath(); cOurs.moveTo(gx + 3, gy - 6); cOurs.lineTo(gx + 10, gy); cOurs.lineTo(gx + 3, gy + 6); cOurs.fill();

    // hide a corner tag once its side is fully covered
    const k = SIZE / (oursCanvas.clientWidth || SIZE); // CSS px -> canvas px
    tagL.style.opacity = xTop < (tagL.offsetLeft + tagL.offsetWidth + 6) * k ? 0 : 1;
    tagR.style.opacity = xTop > (tagR.offsetLeft - 6) * k ? 0 : 1; // tags sit at the top edge
  }

  // Redraw on every animation frame while playing (only when the video time moved).
  // Per-frame video callbacks are not used: browsers may skip them for a video they
  // consider hidden, which froze the canvas in some browsers.
  let raf = 0, lastT = -1;
  function tick() {
    raf = 0;
    if (v.paused || v.ended) return;
    if (v.currentTime !== lastT && v.readyState >= 2) { lastT = v.currentTime; draw(); }
    raf = requestAnimationFrame(tick);
  }
  const start = () => { if (!raf) raf = requestAnimationFrame(tick); };
  ["play", "playing", "timeupdate"].forEach((ev) => v.addEventListener(ev, start));
  ["loadeddata", "seeked", "pause", "emptied"].forEach((ev) => v.addEventListener(ev, () => { lastT = -1; draw(); }));
  poster.addEventListener("load", draw);

  // dragging the divider
  let dragging = false;
  function moveTo(e) {
    const r = oursCanvas.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * SIZE;
    const py = ((e.clientY - r.top) / r.height) * SIZE;
    const s = SLANT * SIZE;
    split = Math.max(-s, Math.min(SIZE + s, px - s * (1 - (2 * py) / SIZE)));
    draw();
  }
  oursCanvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    oursCanvas.setPointerCapture(e.pointerId);
    moveTo(e);
  });
  oursCanvas.addEventListener("pointermove", (e) => { if (dragging) moveTo(e); });
  ["pointerup", "pointercancel"].forEach((ev) => oursCanvas.addEventListener(ev, () => { dragging = false; }));

  // keyboard: arrow keys move the divider
  oursCanvas.tabIndex = 0;
  oursCanvas.addEventListener("keydown", (e) => {
    const step = SIZE / 20, s = SLANT * SIZE;
    if (e.key === "ArrowLeft") split = Math.max(-s, split - step);
    else if (e.key === "ArrowRight") split = Math.min(SIZE + s, split + step);
    else return;
    e.preventDefault();
    draw();
  });

  cmp.querySelectorAll(".c-input, .c-pn").forEach((c) => c.addEventListener("click", () => togglePause(v)));

  function load(id) {
    poster.src = posterSrc(id);
    swapSource(v, src(id));
  }
  v.dataset.src = src(scenes[0][0]);
  poster.src = posterSrc(scenes[0][0]);
  io.observe(cmp);
  onTab(gallery, load);
});
