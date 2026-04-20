const canvas = document.getElementById("talismanCanvas");
const ctx = canvas.getContext("2d");
const targetName = document.getElementById("targetName");
const scoreText = document.getElementById("scoreText");
const feedback = document.getElementById("feedback");
const spellList = document.getElementById("spellList");
const prevBtn = document.getElementById("prevBtn");
const nextBtn = document.getElementById("nextBtn");
const clearBtn = document.getElementById("clearBtn");
const practiceBtn = document.getElementById("practiceBtn");
const freeBtn = document.getElementById("freeBtn");

const SAMPLE_COUNT = 64;
const ACCEPT_SCORE = 0.72;
const PAPER = { x: 82, y: 34, w: 356, h: 692 };
const DRAW_AREA = { x: 146, y: 205, w: 228, h: 350 };

const spells = [
  {
    id: "thunder",
    name: "雷符",
    command: "玄雷令",
    effect: "落雷破防",
    color: "#ffe15a",
    points: [
      [0.44, 0.05], [0.63, 0.28], [0.50, 0.31], [0.69, 0.58],
      [0.43, 0.49], [0.55, 0.95],
    ],
  },
  {
    id: "fire",
    name: "火符",
    command: "赤火令",
    effect: "爆燃灼烧",
    color: "#ff6c31",
    points: [
      [0.50, 0.06], [0.37, 0.33], [0.48, 0.49], [0.28, 0.78],
      [0.50, 0.61], [0.72, 0.78], [0.53, 0.49], [0.63, 0.30],
      [0.50, 0.06],
    ],
  },
  {
    id: "seal",
    name: "镇符",
    command: "镇山令",
    effect: "立印封镇",
    color: "#7ee091",
    points: [
      [0.28, 0.18], [0.72, 0.18], [0.72, 0.70], [0.28, 0.70],
      [0.28, 0.18], [0.50, 0.18], [0.50, 0.95],
    ],
  },
  {
    id: "wind",
    name: "风符",
    command: "行风令",
    effect: "疾风推移",
    color: "#7ddcff",
    points: [
      [0.70, 0.08], [0.34, 0.22], [0.38, 0.43], [0.69, 0.49],
      [0.63, 0.72], [0.30, 0.88],
    ],
  },
  {
    id: "water",
    name: "水符",
    command: "归水令",
    effect: "回流缓速",
    color: "#59a9ff",
    points: [
      [0.18, 0.48], [0.30, 0.36], [0.43, 0.48], [0.56, 0.61],
      [0.70, 0.47], [0.84, 0.36], [0.61, 0.80], [0.45, 0.95],
    ],
  },
];

let mode = "practice";
let activeIndex = 0;
let isDrawing = false;
let rawPoints = [];
let lastResult = null;
let particles = [];
let shake = 0;
let animationFrame = 0;
let revealedSpell = null;
let revealStartTime = 0;
let revealDuration = 1500;

const templates = spells.map((spell) => ({
  ...spell,
  normalized: normalize(spell.points.map(([x, y]) => ({
    x: DRAW_AREA.x + x * DRAW_AREA.w,
    y: DRAW_AREA.y + y * DRAW_AREA.h,
  }))),
}));

function getPointerPos(event) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY,
  };
}

function beginDraw(event) {
  event.preventDefault();
  isDrawing = true;
  rawPoints = [getPointerPos(event)];
  lastResult = null;
  revealedSpell = null;
  revealStartTime = 0;
  scoreText.textContent = "--";
  feedback.textContent = "凝神，一笔不断。";
  if (canvas.setPointerCapture) {
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch (_) {
      // Synthetic pointer events in automated tests do not always create a capturable pointer.
    }
  }
}

function moveDraw(event) {
  if (!isDrawing) return;
  const point = getPointerPos(event);
  const prev = rawPoints[rawPoints.length - 1];
  if (distance(point, prev) > 2) rawPoints.push(point);
}

function endDraw(event) {
  if (!isDrawing) return;
  isDrawing = false;
  if (canvas.releasePointerCapture) {
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch (_) {
      // Matching guard for synthetic events and older pointer implementations.
    }
  }

  if (pathLength(rawPoints) < 40) {
    feedback.textContent = "笔势太短，符形未成。";
    return;
  }

  const result = recognize(rawPoints);
  scoreText.textContent = `${Math.round(result.score * 100)}%`;

  const target = templates[activeIndex];
  const accepted = mode === "free"
    ? result.score >= ACCEPT_SCORE
    : result.score >= ACCEPT_SCORE && result.spell.id === target.id;

  if (accepted) {
    lastResult = result.spell;
    revealedSpell = result.spell;
    revealStartTime = performance.now();
    createBurst(result.spell);
    shake = 12;
    feedback.textContent = mode === "free"
      ? `符成：${result.spell.command}。${result.spell.effect}。`
      : `${target.name}已成。${target.effect}。`;
  } else if (mode === "practice" && result.spell.id !== target.id) {
    feedback.textContent = `符意偏向${result.spell.name}，当前要画${target.name}。`;
  } else {
    feedback.textContent = "符形不稳，重画时放慢一点，让折角和走势更清楚。";
  }
}

function recognize(points) {
  const normalized = normalize(points);
  let best = null;
  let bestDistance = Infinity;

  for (const template of templates) {
    const d = pathDistance(normalized, template.normalized);
    if (d < bestDistance) {
      bestDistance = d;
      best = template;
    }
  }

  const maxDistance = 0.42;
  const score = Math.max(0, 1 - bestDistance / maxDistance);
  return { spell: best, score };
}

function normalize(points) {
  let sampled = resample(points, SAMPLE_COUNT);
  sampled = scaleToUnit(sampled);
  sampled = translateToOrigin(sampled);
  return sampled;
}

function resample(points, count) {
  const pts = points.map((p) => ({ x: p.x, y: p.y }));
  const interval = pathLength(pts) / (count - 1);
  let d = 0;
  const newPoints = [pts[0]];

  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const segment = distance(prev, curr);
    if (segment === 0) continue;

    if (d + segment >= interval) {
      const t = (interval - d) / segment;
      const point = {
        x: prev.x + t * (curr.x - prev.x),
        y: prev.y + t * (curr.y - prev.y),
      };
      newPoints.push(point);
      pts.splice(i, 0, point);
      d = 0;
    } else {
      d += segment;
    }
  }

  while (newPoints.length < count) {
    newPoints.push({ ...pts[pts.length - 1] });
  }

  return newPoints.slice(0, count);
}

function scaleToUnit(points) {
  const box = boundingBox(points);
  const size = Math.max(box.w, box.h) || 1;
  return points.map((p) => ({
    x: (p.x - box.x) / size,
    y: (p.y - box.y) / size,
  }));
}

function translateToOrigin(points) {
  const c = centroid(points);
  return points.map((p) => ({ x: p.x - c.x, y: p.y - c.y }));
}

function pathDistance(a, b) {
  let sum = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    sum += distance(a[i], b[i]);
  }
  return sum / Math.min(a.length, b.length);
}

function pathLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += distance(points[i - 1], points[i]);
  }
  return total;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function boundingBox(points) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX,
    y: minY,
    w: Math.max(...xs) - minX,
    h: Math.max(...ys) - minY,
  };
}

function centroid(points) {
  const sum = points.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
  return { x: sum.x / points.length, y: sum.y / points.length };
}

function draw() {
  animationFrame += 1;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();

  if (shake > 0) {
    ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    shake *= 0.82;
  }

  drawTable();
  drawPaper();
  drawPaperGrain();
  drawPrecastPaper();
  drawStroke(rawPoints, lastResult ? lastResult.color : "#c92617", lastResult ? 8 : 9, lastResult ? 0.58 : 0.96);
  if (revealedSpell) {
    const progress = Math.min(1, (performance.now() - revealStartTime) / revealDuration);
    drawRevealedTalisman(revealedSpell, progress);
  }
  drawParticles();
  ctx.restore();
  requestAnimationFrame(draw);
}

function drawTable() {
  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  grad.addColorStop(0, "#30281c");
  grad.addColorStop(1, "#151614");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function drawPaper() {
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 16;
  roundedRect(PAPER.x, PAPER.y, PAPER.w, PAPER.h, 7);
  const grad = ctx.createLinearGradient(PAPER.x, PAPER.y, PAPER.x + PAPER.w, PAPER.y + PAPER.h);
  grad.addColorStop(0, "#e3c34e");
  grad.addColorStop(0.55, "#c79b34");
  grad.addColorStop(1, "#8e6520");
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = "#5c3716";
  ctx.lineWidth = 3;
  roundedRect(PAPER.x, PAPER.y, PAPER.w, PAPER.h, 7);
  ctx.stroke();
}

function drawPaperGrain() {
  ctx.save();
  ctx.globalAlpha = 0.12;
  ctx.strokeStyle = "#5c3716";
  for (let y = PAPER.y + 18; y < PAPER.y + PAPER.h; y += 19) {
    ctx.beginPath();
    ctx.moveTo(PAPER.x + 16, y + Math.sin(y) * 2);
    ctx.lineTo(PAPER.x + PAPER.w - 16, y + Math.cos(y) * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.18;
  for (let i = 0; i < 150; i += 1) {
    const x = PAPER.x + 10 + ((i * 97) % (PAPER.w - 20));
    const y = PAPER.y + 10 + ((i * 53) % (PAPER.h - 20));
    ctx.fillStyle = i % 2 ? "#6b3f13" : "#f4df8b";
    ctx.fillRect(x, y, 1.2, 1.2);
  }
  ctx.restore();
}

function drawGuide() {
  if (mode !== "practice" || isDrawing || lastResult) return;
  const spell = templates[activeIndex];
  const pts = spell.points.map(([x, y]) => ({
    x: DRAW_AREA.x + x * DRAW_AREA.w,
    y: DRAW_AREA.y + y * DRAW_AREA.h,
  }));
  drawStroke(pts, "#7d2a18", 5, 0.25, [14, 13]);
}

function drawPrecastPaper() {
  drawGuide();
}

function drawRevealedTalisman(spell, progress) {
  const head = segmentProgress(progress, 0.00, 0.28);
  const body = segmentProgress(progress, 0.12, 0.56);
  const side = segmentProgress(progress, 0.28, 0.70);
  const tail = segmentProgress(progress, 0.56, 0.88);
  const seal = segmentProgress(progress, 0.76, 1.00);

  drawPseudoFuluHeader(spell, head);
  drawEnhancedBodyStroke(spell, body);
  drawAuxiliaryRunes(spell, side);
  drawPseudoFuluTail(spell, tail);
  drawPseudoSeal(spell, seal);
  drawCompletionGlow(spell, progress);
}

function drawPseudoFuluHeader(spell, progress) {
  if (progress <= 0) return;
  const paths = [
    [{ x: 260, y: 74 }, { x: 260, y: 124 }, { x: 239, y: 106 }, { x: 282, y: 106 }, { x: 270, y: 145 }],
    [{ x: 219, y: 86 }, { x: 245, y: 86 }, { x: 235, y: 117 }, { x: 205, y: 127 }, { x: 238, y: 138 }],
    [{ x: 302, y: 85 }, { x: 282, y: 96 }, { x: 311, y: 119 }, { x: 289, y: 139 }, { x: 319, y: 145 }],
    [{ x: 224, y: 161 }, { x: 296, y: 161 }, { x: 274, y: 176 }, { x: 314, y: 184 }],
  ];
  drawSegmentedPaths(paths, progress, "#a91e12", 7, 0.92);
  drawProgressDots([
    { x: 199, y: 101 }, { x: 321, y: 101 }, { x: 260, y: 154 },
  ], progress, spell.color, 4.5);
}

function drawEnhancedBodyStroke(spell, progress) {
  if (progress <= 0 || rawPoints.length < 2) return;
  ctx.save();
  ctx.shadowColor = spell.color;
  ctx.shadowBlur = 14 * progress;
  drawStrokeProgress(rawPoints, progress, "#f4cf43", 18, 0.26);
  drawStrokeProgress(rawPoints, progress, "#c92617", 10, 0.96);
  drawStrokeProgress(rawPoints, progress, spell.color, 4, 0.55);
  ctx.restore();
}

function drawAuxiliaryRunes(spell, progress) {
  if (progress <= 0) return;
  const left = sideRunePaths(PAPER.x + 45, 210, 1);
  const right = sideRunePaths(PAPER.x + PAPER.w - 45, 210, -1);
  drawSegmentedPaths([...left, ...right], progress, "#a91e12", 5.5, 0.88);

  const tickProgress = segmentProgress(progress, 0.55, 1);
  drawProgressDots([
    { x: PAPER.x + 62, y: 255 }, { x: PAPER.x + 59, y: 361 }, { x: PAPER.x + 68, y: 476 },
    { x: PAPER.x + PAPER.w - 62, y: 255 }, { x: PAPER.x + PAPER.w - 59, y: 361 }, { x: PAPER.x + PAPER.w - 68, y: 476 },
  ], tickProgress, "#8e170f", 3.5);
}

function sideRunePaths(x, y, dir) {
  return [
    [{ x, y }, { x: x + dir * 19, y: y + 20 }, { x: x - dir * 6, y: y + 34 }, { x: x + dir * 18, y: y + 48 }],
    [{ x: x + dir * 7, y: y + 72 }, { x: x - dir * 15, y: y + 88 }, { x: x + dir * 14, y: y + 108 }, { x: x - dir * 10, y: y + 126 }],
    [{ x, y: y + 154 }, { x: x + dir * 20, y: y + 168 }, { x: x - dir * 12, y: y + 190 }, { x: x + dir * 16, y: y + 210 }],
    [{ x: x + dir * 10, y: y + 238 }, { x: x - dir * 12, y: y + 260 }, { x: x + dir * 18, y: y + 278 }, { x: x - dir * 4, y: y + 302 }],
  ];
}

function drawPseudoFuluTail(spell, progress) {
  if (progress <= 0) return;
  const baseY = 587;
  const paths = [
    [{ x: 212, y: baseY }, { x: 199, y: baseY + 69 }, { x: 232, y: baseY + 88 }],
    [{ x: 260, y: baseY - 4 }, { x: 260, y: baseY + 78 }, { x: 279, y: baseY + 100 }],
    [{ x: 311, y: baseY }, { x: 321, y: baseY + 70 }, { x: 303, y: baseY + 101 }],
    [{ x: 224, y: baseY + 42 }, { x: 294, y: baseY + 36 }, { x: 292, y: baseY + 77 }, { x: 224, y: baseY + 83 }],
  ];
  drawSegmentedPaths(paths, progress, "#a91e12", 6.5, 0.92);
  drawProgressDots([
    { x: 241, y: baseY + 30 }, { x: 260, y: baseY + 30 }, { x: 279, y: baseY + 30 },
  ], segmentProgress(progress, 0.38, 1), spell.color, 7);
}

function drawPseudoSeal(spell, progress) {
  if (progress <= 0) return;
  const p = easeOutCubic(progress);
  const x = canvas.width / 2;
  const y = 684;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.08);
  ctx.globalAlpha = 0.18 * p;
  ctx.fillStyle = "#8e170f";
  ctx.fillRect(-52, -31, 104, 62);
  ctx.globalAlpha = 0.95;
  const sealPaths = [
    [{ x: -52, y: -31 }, { x: 52, y: -31 }, { x: 52, y: 31 }, { x: -52, y: 31 }, { x: -52, y: -31 }],
    [{ x: -31, y: -18 }, { x: -6, y: -18 }, { x: -6, y: 5 }, { x: -28, y: 5 }, { x: -28, y: 20 }],
    [{ x: 8, y: -20 }, { x: 31, y: -20 }, { x: 24, y: 3 }, { x: 36, y: 20 }, { x: 5, y: 20 }],
    [{ x: -40, y: -2 }, { x: 40, y: -2 }],
  ];
  drawSegmentedPaths(sealPaths, p, "#8e170f", 4, 0.92);
  ctx.restore();
}

function drawCompletionGlow(spell, progress) {
  if (progress < 0.86) return;
  const p = segmentProgress(progress, 0.86, 1);
  ctx.save();
  ctx.globalAlpha = 0.2 * Math.sin(p * Math.PI);
  ctx.strokeStyle = spell.color;
  ctx.lineWidth = 5;
  ctx.shadowColor = spell.color;
  ctx.shadowBlur = 18;
  roundedRect(PAPER.x + 10, PAPER.y + 10, PAPER.w - 20, PAPER.h - 20, 6);
  ctx.stroke();
  ctx.restore();
}

function drawSegmentedPaths(paths, progress, color, width, alpha) {
  const count = paths.length;
  paths.forEach((path, index) => {
    const p = segmentProgress(progress, index / count, (index + 1) / count);
    drawStrokeProgress(path, p, color, width, alpha);
  });
}

function drawProgressDots(points, progress, color, radius) {
  if (progress <= 0) return;
  const count = Math.floor(points.length * Math.min(1, progress));
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.82;
  for (let i = 0; i < count; i += 1) {
    ctx.beginPath();
    ctx.arc(points[i].x, points[i].y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawStrokeProgress(points, progress, color, width, alpha) {
  if (!points || points.length < 2 || progress <= 0) return;
  const total = pathLength(points);
  const target = total * Math.min(1, progress);
  let drawn = 0;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);

  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const segment = distance(prev, curr);
    if (drawn + segment <= target) {
      ctx.lineTo(curr.x, curr.y);
      drawn += segment;
      continue;
    }

    const remain = Math.max(0, target - drawn);
    const t = segment === 0 ? 0 : remain / segment;
    ctx.lineTo(prev.x + (curr.x - prev.x) * t, prev.y + (curr.y - prev.y) * t);
    break;
  }

  ctx.stroke();
  ctx.restore();
}

function segmentProgress(value, start, end) {
  if (value <= start) return 0;
  if (value >= end) return 1;
  return easeOutCubic((value - start) / (end - start));
}

function easeOutCubic(value) {
  return 1 - Math.pow(1 - value, 3);
}

function drawStroke(points, color, width, alpha, dash) {
  if (!points || points.length < 2) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (dash) ctx.setLineDash(dash);

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i += 1) {
    const mid = {
      x: (points[i].x + points[i + 1].x) / 2,
      y: (points[i].y + points[i + 1].y) / 2,
    };
    ctx.quadraticCurveTo(points[i].x, points[i].y, mid.x, mid.y);
  }
  ctx.lineTo(points[points.length - 1].x, points[points.length - 1].y);
  ctx.stroke();

  if (!dash) {
    ctx.globalAlpha = alpha * 0.35;
    ctx.lineWidth = width + 8;
    ctx.stroke();
  }
  ctx.restore();
}

function createBurst(spell) {
  for (let i = 0; i < 56; i += 1) {
    const angle = (Math.PI * 2 * i) / 56;
    const speed = 1.4 + (i % 7) * 0.32;
    particles.push({
      x: canvas.width / 2,
      y: 392,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 44 + (i % 14),
      color: spell.color,
    });
  }
}

function drawParticles() {
  particles = particles.filter((p) => p.life > 0);
  for (const p of particles) {
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.015;
    p.life -= 1;
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life / 58);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function roundedRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
}

function setActive(index) {
  activeIndex = (index + spells.length) % spells.length;
  targetName.textContent = mode === "practice" ? spells[activeIndex].name : "自由画符";
  scoreText.textContent = "--";
  rawPoints = [];
  lastResult = null;
  revealedSpell = null;
  revealStartTime = 0;
  feedback.textContent = mode === "practice"
    ? `临摹${spells[activeIndex].name}：${spells[activeIndex].effect}。`
    : "自由模式：画任意已收录符胆，系统会判断最接近的符。";
  renderSpellList();
}

function renderSpellList() {
  spellList.innerHTML = "";
  spells.forEach((spell, index) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = `spell-item${index === activeIndex ? " active" : ""}`;
    item.innerHTML = `
      <canvas class="spell-glyph" width="34" height="34"></canvas>
      <span><span class="spell-name">${spell.name}</span><br><span class="spell-effect">${spell.effect}</span></span>
      <span>${index + 1}</span>
    `;
    item.addEventListener("click", () => {
      mode = "practice";
      practiceBtn.classList.add("active");
      freeBtn.classList.remove("active");
      setActive(index);
    });
    spellList.appendChild(item);
    drawMiniGlyph(item.querySelector("canvas"), spell);
  });
}

function drawMiniGlyph(miniCanvas, spell) {
  const c = miniCanvas.getContext("2d");
  c.clearRect(0, 0, 34, 34);
  c.strokeStyle = spell.color;
  c.lineWidth = 3;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.beginPath();
  spell.points.forEach(([x, y], index) => {
    const px = 4 + x * 26;
    const py = 3 + y * 28;
    if (index === 0) c.moveTo(px, py);
    else c.lineTo(px, py);
  });
  c.stroke();
}

prevBtn.addEventListener("click", () => setActive(activeIndex - 1));
nextBtn.addEventListener("click", () => setActive(activeIndex + 1));
clearBtn.addEventListener("click", () => setActive(activeIndex));

practiceBtn.addEventListener("click", () => {
  mode = "practice";
  practiceBtn.classList.add("active");
  freeBtn.classList.remove("active");
  setActive(activeIndex);
});

freeBtn.addEventListener("click", () => {
  mode = "free";
  freeBtn.classList.add("active");
  practiceBtn.classList.remove("active");
  setActive(activeIndex);
});

window.addEventListener("keydown", (event) => {
  if (event.key >= "1" && event.key <= String(spells.length)) {
    mode = "practice";
    practiceBtn.classList.add("active");
    freeBtn.classList.remove("active");
    setActive(Number(event.key) - 1);
  } else if (event.key === "Backspace" || event.key.toLowerCase() === "r") {
    setActive(activeIndex);
  }
});

canvas.addEventListener("pointerdown", beginDraw);
canvas.addEventListener("pointermove", moveDraw);
canvas.addEventListener("pointerup", endDraw);
canvas.addEventListener("pointercancel", endDraw);

setActive(0);
draw();
