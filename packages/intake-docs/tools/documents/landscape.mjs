// A landscape drawn with the canvas: the picture that holds nothing to read.

/** A line of hills from edge to edge at `level` (fraction of the height), filled down to the bottom. */
function hills(context, next, { level, high, colour }) {
  const { width, height } = context.canvas;
  const waves = [1.3, 2.9, 6.1].map((n) => ({ n, shift: next() * 7, high: (high * height) / n }));
  context.beginPath();
  context.moveTo(0, height);
  for (let x = 0; x <= width; x += 4) {
    const rise = waves.reduce(
      (sum, w) => sum + w.high * Math.sin((x / width) * Math.PI * w.n + w.shift),
      0,
    );
    context.lineTo(x, level * height - rise);
  }
  context.lineTo(width, height);
  context.closePath();
  context.fillStyle = colour;
  context.fill();
}

function firTree(context, x, foot, high) {
  context.fillStyle = '#3b2f25';
  context.fillRect(x - high * 0.02, foot - high * 0.12, high * 0.04, high * 0.12);
  context.fillStyle = '#1f3b2c';
  for (let i = 0; i < 4; i += 1) {
    const top = foot - high + i * high * 0.19;
    const half = high * (0.1 + i * 0.045);
    context.beginPath();
    context.moveTo(x, top);
    context.lineTo(x + half, top + high * 0.32);
    context.lineTo(x - half, top + high * 0.32);
    context.closePath();
    context.fill();
  }
}

export function drawLandscape(context, next) {
  const { width, height } = context.canvas;
  const band = (from, to, colours) => {
    const fall = context.createLinearGradient(0, from * height, 0, to * height);
    colours.forEach((colour, i) => {
      fall.addColorStop(i / (colours.length - 1), colour);
    });
    context.fillStyle = fall;
    context.fillRect(0, from * height, width, (to - from) * height);
  };
  band(0, 0.62, ['#6fa3cf', '#b9d3e4', '#f3dfc2']);
  context.fillStyle = '#fff3d0';
  context.beginPath();
  context.arc(width * 0.71, height * 0.33, height * 0.045, 0, Math.PI * 2);
  context.fill();
  hills(context, next, { level: 0.53, high: 0.09, colour: '#8fa6b8' });
  hills(context, next, { level: 0.58, high: 0.06, colour: '#647f86' });
  band(0.62, 0.84, ['#c8d3d0', '#7d9fb0', '#4f7488']);
  context.fillStyle = 'rgb(255 255 255 / 0.35)';
  for (let i = 0; i < 90; i += 1) {
    const y = 0.64 + next() * 0.18;
    context.fillRect(next() * width, y * height, (0.01 + next() * 0.05) * width, 1.5);
  }
  hills(context, next, { level: 0.86, high: 0.025, colour: '#5d7a45' });
  for (let i = 0; i < 16; i += 1) {
    const x = (i < 9 ? next() * 0.34 : 0.78 + next() * 0.22) * width;
    firTree(context, x, (0.88 + next() * 0.08) * height, (0.16 + next() * 0.16) * height);
  }
}
