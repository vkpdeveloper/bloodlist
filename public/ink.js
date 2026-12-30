const canvas = document.querySelector(".ink canvas");
const motion = matchMedia("(prefers-reduced-motion: reduce)");

async function animateInk(canvas) {
  const field = canvas.parentElement;
  const print = field.querySelector("img");
  const context = canvas.getContext("2d");
  if (!context) return;
  await print.decode();
  const { width, height } = canvas;
  context.drawImage(print, 0, 0, width, height);
  const source = context.getImageData(0, 0, width, height);
  const colors = new Uint32Array(source.data.buffer);
  const frame = context.createImageData(width, height);
  const output = new Uint32Array(frame.data.buffer);

  // Each visible grain has a fixed home in the original print and its own momentum.
  const homes = [];
  for (let i = 0; i < colors.length; i++) {
    if (source.data[i * 4] > 24) homes.push(i);
  }
  const x = new Float32Array(homes.length);
  const y = new Float32Array(homes.length);
  const vx = new Float32Array(homes.length);
  const vy = new Float32Array(homes.length);
  let last = 0;
  let running = false;
  let pointer = null;

  function tick(now) {
    const dt = Math.min(1 / 30, (now - last) / 1000);
    last = now;
    const damping = Math.exp(-11 * dt);
    const hit = pointer;
    pointer = null;
    let active = false;
    output.fill(0);
    for (let i = 0; i < homes.length; i++) {
      const home = homes[i];
      const col = home % width;
      const row = Math.floor(home / width);
      if (hit) {
        const dx = col + x[i] - hit.x;
        const dy = row + y[i] - hit.y;
        const radiusSquared = dx * dx + dy * dy;
        if (radiusSquared < hit.radius * hit.radius) {
          const distance = Math.sqrt(radiusSquared);
          const force =
            (hit.strength *
              (1 - distance / hit.radius) *
              (0.3 + Math.random())) /
            (distance + 1);
          vx[i] += (dx - dy * 0.5) * force;
          vy[i] += (dy + dx * 0.5) * force;
        }
      }
      vx[i] = (vx[i] - x[i] * 64 * dt) * damping;
      vy[i] = (vy[i] - y[i] * 64 * dt) * damping;
      x[i] += vx[i] * dt;
      y[i] += vy[i] * dt;
      const px = col + Math.round(x[i]);
      const py = row + Math.round(y[i]);
      if (px >= 0 && px < width && py >= 0 && py < height)
        output[py * width + px] = colors[home];
      if (
        Math.abs(x[i]) + Math.abs(y[i]) > 0.5 ||
        Math.abs(vx[i]) + Math.abs(vy[i]) > 3
      )
        active = true;
    }
    if (!active || motion.matches || document.hidden) {
      field.classList.remove("moving");
      running = false;
      return;
    }
    context.putImageData(frame, 0, 0);
    field.classList.add("moving");
    requestAnimationFrame(tick);
  }

  function start() {
    if (running || motion.matches) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(tick);
  }
  function scatter(event) {
    if (motion.matches || event.target.closest("a, button, input")) return;
    const bounds = canvas.getBoundingClientRect();
    const px = ((event.clientX - bounds.left) * width) / bounds.width;
    const py = ((event.clientY - bounds.top) * height) / bounds.height;
    if (px < 0 || py < 0 || px >= width || py >= height) return;
    const tap = event.type === "pointerdown";
    pointer = {
      x: px,
      y: py,
      radius: tap ? 125 : 78,
      strength: tap ? 1500 : 410,
    };
    start();
  }
  window.addEventListener("pointermove", scatter, { passive: true });
  window.addEventListener("pointerdown", scatter, { passive: true });

  if (!location.hash && !motion.matches) {
    for (let i = 0; i < homes.length; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spread = Math.random() ** 2 * 240;
      x[i] = Math.cos(angle) * spread - 130 * Math.random();
      y[i] = Math.sin(angle) * spread + 40 * Math.random();
      vx[i] = -y[i] * 4;
      vy[i] = x[i] * 2;
    }
    start();
  }
}

if (canvas && !motion.matches)
  animateInk(canvas).catch(() =>
    canvas.parentElement.classList.remove("moving"),
  );
