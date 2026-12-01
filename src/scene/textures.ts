import * as THREE from 'three';
import {
  CodonEntry,
  KEY_COLORS,
  Nucleotide,
  NUCLEOTIDE_COLORS,
} from '../data/geneticCode';

function configureColorTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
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
  ctx.closePath();
}

/**
 * Generates an ultra-sharp 1:1 aspect-matched keycap top face texture
 * (matching exact world face proportions ~2.36 x 0.46 -> 1280 x 250) so lettering
 * has zero horizontal or vertical distortion.
 */
export function createKeycapFaceTexture(
  entry: CodonEntry,
  worldW: number,
  worldH: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const width = 1280;
  const height = Math.max(128, Math.round(width * (worldH / worldW)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Rich saturated base fill
  ctx.fillStyle = entry.keyColor;
  ctx.fillRect(0, 0, width, height);

  // Subtle molded PBT keycap top shading
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
  grad.addColorStop(0.16, 'rgba(255, 255, 255, 0.02)');
  grad.addColorStop(0.65, 'rgba(0, 0, 0, 0.06)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Crisp inner recessed dish border
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 6;
  drawRoundedRect(ctx, 14, 14, width - 28, height - 28, 32);
  ctx.stroke();

  // Sharp top catchlight line
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(52, 18);
  ctx.lineTo(width - 52, 18);
  ctx.stroke();

  // Optional crisp role glyph for Start (AUG) / Stop (UAA, UAG, UGA)
  if (entry.role === 'start') {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(54, height / 2 - 36);
    ctx.lineTo(54, height / 2 + 36);
    ctx.lineTo(110, height / 2);
    ctx.closePath();
    ctx.fill();
  } else if (entry.role === 'stop') {
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, 52, height / 2 - 30, 56, 56, 8);
    ctx.fill();
  }

  // Vertical hairline divider between codon triplet and amino acid
  const dividerX = entry.role === 'coding' ? 700 : 736;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(dividerX, 46);
  ctx.lineTo(dividerX, height - 46);
  ctx.stroke();

  // Tight text shadow for razor-sharp edge contrast
  ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
  ctx.shadowBlur = 7;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 3;

  // Codon triplet (undistorted crisp bold monospace)
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `700 ${Math.round(height * 0.64)}px "JetBrains Mono", monospace`;
  const tripletX = entry.role === 'coding' ? 92 : 146;
  ctx.fillText(entry.codon, tripletX, height / 2 + 6);

  // Amino acid 3-letter abbreviation
  ctx.textAlign = 'center';
  const aaCenterX = dividerX + (width - 28 - dividerX) / 2;
  if (entry.role === 'stop') {
    ctx.font = `700 ${Math.round(height * 0.52)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Stop', aaCenterX, height / 2 + 4);
  } else if (entry.role === 'start') {
    ctx.font = `700 ${Math.round(height * 0.46)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Met', aaCenterX, height / 2 - 26);
    ctx.font = `700 ${Math.round(height * 0.22)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = '#F3E8FF';
    ctx.fillText('START', aaCenterX, height / 2 + 56);
  } else {
    ctx.font = `700 ${Math.round(height * 0.54)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(entry.aminoAcidCode3, aaCenterX, height / 2 + 4);
  }

  return configureColorTexture(canvas, maxAnisotropy);
}

/**
 * Generates ultra-sharp square 1:1 nucleotide coordinate block face texture (U, C, A, G).
 */
export function createNucleotideBlockTexture(
  base: Nucleotide,
  variant: 'large' | 'compact',
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const size = variant === 'large' ? 512 : 384;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const palette = NUCLEOTIDE_COLORS[base];

  ctx.fillStyle = palette.hex;
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.2)');
  grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.0)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.24)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = variant === 'large' ? 10 : 8;
  drawRoundedRect(ctx, 18, 18, size - 36, size - 36, 36);
  ctx.stroke();

  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 5;

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font =
    variant === 'large'
      ? '800 300px "JetBrains Mono", monospace'
      : '800 236px "JetBrains Mono", monospace';
  ctx.fillText(base, size / 2, size / 2 + 10);

  return configureColorTexture(canvas, maxAnisotropy);
}

/**
 * Generates 1:1 aspect-matched engraved top title plaque: "BẢNG MÃ DI TRUYỀN (64 CODON mARN)".
 */
export function createHeaderPlaqueTexture(
  worldW: number,
  worldH: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const width = 2560;
  const height = Math.max(128, Math.round(width * (worldH / worldW)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#0B1220');
  bg.addColorStop(0.5, '#131D2E');
  bg.addColorStop(1, '#0A101B');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.lineWidth = 1;
  for (let y = 0; y < height; y += 3) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(226, 232, 240, 0.34)';
  ctx.fillRect(48, 12, width - 96, 3);
  ctx.fillStyle = 'rgba(226, 232, 240, 0.2)';
  ctx.fillRect(48, height - 15, width - 96, 3);

  ctx.fillStyle = '#0D9488';
  ctx.fillRect(48, height / 2 - 26, 12, 52);
  ctx.fillStyle = '#DC2626';
  ctx.fillRect(width - 60, height / 2 - 26, 12, 52);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(height * 0.56)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillText('BẢNG MÃ DI TRUYỀN (64 CODON mARN)', width / 2, height / 2 + 4);

  return configureColorTexture(canvas, maxAnisotropy);
}

/**
 * Generates 1:1 aspect-matched bottom legend strip showing Start (Purple) and Stop (Orange).
 */
export function createFooterLegendTexture(
  worldW: number,
  worldH: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const width = 2560;
  const height = Math.max(96, Math.round(width * (worldH / worldW)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0D1422';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = 'rgba(226, 232, 240, 0.24)';
  ctx.fillRect(48, 8, width - 96, 3);

  const fontSize = Math.round(height * 0.46);
  const swatchSize = Math.round(height * 0.46);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;

  const text1 = 'Mở đầu (Initiation) — AUG';
  const sep = '   •   ';
  const text2 = 'Kết thúc (Termination) — UAA, UAG, UGA';

  const w1 = swatchSize + 20 + ctx.measureText(text1).width;
  const wSep = ctx.measureText(sep).width;
  const w2 = swatchSize + 20 + ctx.measureText(text2).width;
  const totalW = w1 + wSep + w2;
  const startX = (width - totalW) / 2;
  const centerY = height / 2 + 3;

  // Item 1: Purple = Mở đầu (Initiation)
  ctx.fillStyle = KEY_COLORS.start;
  drawRoundedRect(ctx, startX, centerY - swatchSize / 2, swatchSize, swatchSize, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(text1, startX + swatchSize + 20, centerY);

  // Separator
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(sep, startX + w1, centerY);

  // Item 2: Orange = Kết thúc (Termination)
  const x2 = startX + w1 + wSep;
  ctx.fillStyle = KEY_COLORS.stop;
  drawRoundedRect(ctx, x2, centerY - swatchSize / 2, swatchSize, swatchSize, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(text2, x2 + swatchSize + 20, centerY);

  return configureColorTexture(canvas, maxAnisotropy);
}

/**
 * Generates sharp 1:1 aspect-matched coordinate axis title plaques (horizontal or vertical)
 * so text is large, bold, and completely free of stretching.
 */
export function createAxisLabelTexture(
  label: string,
  orientation: 'horizontal' | 'vertical-left' | 'vertical-right',
  worldW: number,
  worldH: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const pxPerUnit = 240;
  const width = Math.min(2560, Math.max(128, Math.round(worldW * pxPerUnit)));
  const height = Math.min(2560, Math.max(128, Math.round(worldH * pxPerUnit)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, width, height);

  // Subtle metallic gradient depth
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.0)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(226, 232, 240, 0.34)';
  ctx.lineWidth = 6;
  drawRoundedRect(ctx, 8, 8, width - 16, height - 16, 20);
  ctx.stroke();

  ctx.save();
  ctx.translate(width / 2, height / 2);
  if (orientation === 'vertical-left') {
    ctx.rotate(-Math.PI / 2);
  } else if (orientation === 'vertical-right') {
    ctx.rotate(Math.PI / 2);
  }

  // Size font relative to the bar's cross-sectional thickness for bold, undistorted legibility
  const thickness = orientation === 'horizontal' ? height : width;
  const fontSize = Math.round(thickness * 0.6);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 2;

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillText(label, 0, 3);
  ctx.restore();

  return configureColorTexture(canvas, maxAnisotropy);
}

/**
 * Generates a clean bright architectural lab wall texture (#F1F5F9).
 */
export function createLabWallTexture(
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#F8FAFC');
  grad.addColorStop(0.45, '#F1F5F9');
  grad.addColorStop(1, '#E2E8F0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 2;
  for (let x = 256; x < size; x += 256) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(15, 23, 42, 0.012)';
  for (let i = 0; i < 4000; i++) {
    const x = (i * 1973) % size;
    const y = (i * 3517) % size;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = configureColorTexture(canvas, maxAnisotropy);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Generates a deep obsidian brushed anodized metal texture for the outer frame.
 */
export function createBrushedMetalTexture(
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#141B26';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const alpha = 0.025 + ((y * 73) % 17) * 0.004;
    ctx.fillStyle = y % 2 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.fillRect(0, y, size, 1);
  }

  const tex = configureColorTexture(canvas, maxAnisotropy);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 3);
  return tex;
}

/**
 * Generates a rich soft drop shadow texture placed directly behind the wall-mounted frame.
 */
export function createWallDropShadowTexture(): THREE.CanvasTexture {
  const width = 512;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, width, height);

  const layers = [
    { blur: 48, offsetY: 18, padX: 46, padY: 44, alpha: 0.24 },
    { blur: 24, offsetY: 11, padX: 54, padY: 50, alpha: 0.26 },
    { blur: 10, offsetY: 5, padX: 60, padY: 56, alpha: 0.28 },
  ];

  for (const layer of layers) {
    ctx.save();
    ctx.filter = `blur(${layer.blur}px)`;
    ctx.fillStyle = `rgba(15, 23, 42, ${layer.alpha})`;
    drawRoundedRect(
      ctx,
      layer.padX,
      layer.padY + layer.offsetY,
      width - layer.padX * 2,
      height - layer.padY * 2,
      26,
    );
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
