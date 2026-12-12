/** Декоративная графика: спрайт шишки, ветка на главной, лес и споры. */

const SCALE_PATH =
  'M0 -3.9 C3.1 -3.9 4.9 -1.1 4.9 1.2 L0 4.9 L-4.9 1.2 C-4.9 -1.1 -3.1 -3.9 0 -3.9 Z';

const SCALE_FILLS = ['#96643b', '#7c4f2c', '#a97446', '#6f4626', '#8c5c35'];

const ROWS = [
  { y: 12.5, xs: [-5.4, 0, 5.4], rx: 4.8, ry: 3.9 },
  { y: 18.6, xs: [-8.2, -2.8, 2.8, 8.2], rx: 5.0, ry: 4.0 },
  { y: 24.8, xs: [-9.2, -3.1, 3.1, 9.2], rx: 5.2, ry: 4.15 },
  { y: 31.2, xs: [-9.2, -3.1, 3.1, 9.2], rx: 5.2, ry: 4.2 },
  { y: 37.6, xs: [-8.6, -2.9, 2.9, 8.6], rx: 5.0, ry: 4.1 },
  { y: 44.0, xs: [-7.2, -2.4, 2.4, 7.2], rx: 4.6, ry: 3.85 },
  { y: 50.0, xs: [-5.0, 0, 5.0], rx: 4.0, ry: 3.45 },
  { y: 55.0, xs: [-2.6, 2.6], rx: 3.3, ry: 3.0 },
  { y: 58.8, xs: [0], rx: 2.4, ry: 2.2 },
];

function scalesMarkup() {
  let markup = '';
  ROWS.forEach((row, rowIndex) => {
    row.xs.forEach((x, colIndex) => {
      const fill = SCALE_FILLS[(rowIndex + colIndex) % SCALE_FILLS.length];
      const tilt = x * 1.1;
      const sx = row.rx / 4.3;
      const sy = row.ry / 4.2;
      markup += `<path d="${SCALE_PATH}" fill="${fill}" stroke="#3d2513" stroke-opacity=".55" stroke-width=".7" transform="translate(${(24 + x).toFixed(2)} ${row.y}) rotate(${tilt.toFixed(2)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)})"/>`;
    });
  });
  return markup;
}

function sprite() {
  return `
  <svg class="sprite" aria-hidden="true" width="0" height="0" focusable="false">
    <defs>
      <linearGradient id="cone-body" x1="0" y1="0" x2=".9" y2="1">
        <stop offset="0" stop-color="#714a29"/>
        <stop offset=".55" stop-color="#55351c"/>
        <stop offset="1" stop-color="#33200f"/>
      </linearGradient>
      <radialGradient id="cone-halo" cx="50%" cy="45%" r="55%">
        <stop offset="0" stop-color="#e7b269" stop-opacity=".4"/>
        <stop offset="1" stop-color="#e7b269" stop-opacity="0"/>
      </radialGradient>
      <filter id="soft" x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="10"/>
      </filter>
    </defs>
    <symbol id="cone-sym" viewBox="0 0 48 64">
      <path
        d="M24 4.6 C17.4 8.6 12.9 15.6 12.1 24.8 C11.1 36 14.4 49 24 61 C33.6 49 36.9 36 35.9 24.8 C35.1 15.6 30.6 8.6 24 4.6 Z"
        fill="url(#cone-body)"
      />
      ${scalesMarkup()}
      <path
        d="M24 4.2 C20.7 6.6 18.2 10.4 16.9 15.2"
        stroke="#8a5f38"
        stroke-opacity=".5"
        stroke-width="1.4"
        fill="none"
        stroke-linecap="round"
      />
      <path
        d="M15.2 17.5 C12.8 26 13.4 38.6 18.7 48.6"
        stroke="#ffe0b0"
        stroke-opacity=".12"
        stroke-width="4.6"
        fill="none"
        stroke-linecap="round"
      />
      <path
        d="M24 4.4 C23.4 2.4 24.2 1 25.8 .2"
        stroke="#6b4a2b"
        stroke-width="2.4"
        fill="none"
        stroke-linecap="round"
      />
    </symbol>
  </svg>`;
}

function heroArt() {
  const cone = (x, y, rotate, scale) =>
    `<g transform="translate(${x} ${y}) rotate(${rotate}) scale(${scale})"><use href="#cone-sym" x="-24" y="-32" width="48" height="64"/></g>`;

  return `
  <svg viewBox="0 0 300 172" role="img" aria-label="Три шишки на ветке">
    <ellipse cx="150" cy="96" rx="86" ry="54" fill="url(#cone-halo)" filter="url(#soft)"/>
    <path d="M6 124 C74 106 126 100 174 82 C220 65 254 54 294 46"
      stroke="#35220f" stroke-width="6.5" fill="none" stroke-linecap="round"/>
    <path d="M10 119 C78 102 128 96 176 78 C222 61 256 50 292 43"
      stroke="#5d3d22" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-opacity=".7"/>
    <g stroke="#3a2612" stroke-width="2.2" stroke-linecap="round" fill="none" stroke-opacity=".85">
      <path d="M56 110 C50 100 44 96 36 93"/>
      <path d="M92 101 C86 91 80 87 71 85"/>
      <path d="M188 77 C184 66 180 61 172 57"/>
      <path d="M236 60 C234 50 231 45 224 40"/>
    </g>
    ${cone(74, 112, -17, 1.02)}
    ${cone(150, 92, 3, 1.22)}
    ${cone(220, 72, 17, 0.92)}
  </svg>`;
}

function seededRandom(seed) {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) % 4294967296;
    return value / 4294967296;
  };
}

function treelineMarkup() {
  const random = seededRandom(20240513);
  let back = '';
  let front = '';

  for (let i = 0; i < 34; i += 1) {
    const x = i * 13 + random() * 10 - 6;
    const height = 120 + random() * 96;
    const width = 24 + random() * 22;
    back += `<path d="M${x.toFixed(1)} 220 L${(x + width / 2).toFixed(1)} ${(220 - height).toFixed(1)} L${(x + width).toFixed(1)} 220 Z"/>`;
  }

  for (let i = 0; i < 26; i += 1) {
    const x = i * 17 + random() * 14 - 8;
    const height = 54 + random() * 66;
    const width = 18 + random() * 16;
    front += `<path d="M${x.toFixed(1)} 220 L${(x + width / 2).toFixed(1)} ${(220 - height).toFixed(1)} L${(x + width).toFixed(1)} 220 Z"/>`;
  }

  return `
    <g fill="#040a06">${back}</g>
    <g fill="#081209" opacity=".92">${front}</g>`;
}

function mountSpores() {
  const holder = document.getElementById('spores');
  if (!holder) return;
  const random = seededRandom(424242);
  const count = 16;
  for (let i = 0; i < count; i += 1) {
    const spore = document.createElement('span');
    const left = random() * 100;
    const size = 2 + random() * 2.4;
    const duration = 16 + random() * 20;
    const delay = -random() * 30;
    spore.style.left = `${left.toFixed(2)}%`;
    spore.style.width = `${size.toFixed(2)}px`;
    spore.style.height = `${size.toFixed(2)}px`;
    spore.style.animationDuration = `${duration.toFixed(2)}s`;
    spore.style.animationDelay = `${delay.toFixed(2)}s`;
    spore.style.setProperty('--dx', `${(random() * 80 - 40).toFixed(1)}px`);
    holder.appendChild(spore);
  }
}

export function mountArt() {
  if (document.querySelector('.sprite')) return;
  document.body.insertAdjacentHTML('afterbegin', sprite());

  const hero = document.getElementById('hero-art');
  if (hero) hero.innerHTML = heroArt();

  const treeline = document.getElementById('treeline');
  if (treeline) treeline.innerHTML = treelineMarkup();

  mountSpores();
}
