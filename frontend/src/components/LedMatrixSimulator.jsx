import React, { useEffect, useRef } from 'react';
import { textToColumns } from '../utils/font5x7';
import { EFFECT_MAP } from '../utils/format';

const ROWS = 8;
const COLS = 32;

function speedToStepMs(speed) {
  const s = Math.max(1, Math.min(100, Number(speed) || 50));
  // Anh xa giong Arduino: map(s, 1, 100, 200, 15)
  return Math.round(200 - ((s - 1) * (200 - 15)) / 99);
}

/**
 * Khung mo phong ma tran LED 8x32 (4 module MAX7219 8x8)
 * Ho tro day du 6 hieu ung: SL, SR, ST, FD, WP, OP + toc do (1..100) + do sang (0..15) + nguon
 */
export default function LedMatrixSimulator({
  power = 1,
  text = '',
  effect = 'SL',
  speed = 50,
  brightness = 8,
  commandJson = '',
}) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const textCols = textToColumns(text || ' ');
    const textWidth = textCols.length;
    const stepMs = speedToStepMs(speed);
    const baseIntensity = Math.max(0.18, 0.22 + (Math.max(0, Math.min(15, Number(brightness) || 0)) / 15) * 0.78);

    // Tao khung tinh can giua cho cac hieu ung ST / FD / WP / OP
    const centeredFrame = new Uint8Array(COLS);
    if (textWidth <= COLS) {
      const startCol = Math.floor((COLS - textWidth) / 2);
      for (let i = 0; i < textWidth; i++) {
        centeredFrame[startCol + i] = textCols[i];
      }
    } else {
      // Neu chu dai hon 32 cot, lay phan giua (hoac dau chu) de hien thi
      for (let i = 0; i < COLS; i++) {
        centeredFrame[i] = textCols[i];
      }
    }

    const drawMatrix = (frameCols, alphaMultiplier = 1) => {
      const w = canvas.width;
      const h = canvas.height;
      const padX = 14;
      const padY = 12;
      const cellW = (w - padX * 2) / COLS;
      const cellH = (h - padY * 2) / ROWS;
      const radius = Math.min(cellW, cellH) * 0.37;

      // Nen den khung quang bao
      ctx.fillStyle = '#0b1017';
      ctx.fillRect(0, 0, w, h);

      // Duong chia nhe giua 4 module 8x8
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      for (let m = 1; m < 4; m++) {
        const mx = padX + m * 8 * cellW;
        ctx.beginPath();
        ctx.moveTo(mx, padY - 4);
        ctx.lineTo(mx, h - padY + 4);
        ctx.stroke();
      }

      const effectiveAlpha = power ? Math.max(0, Math.min(1, baseIntensity * alphaMultiplier)) : 0;

      for (let col = 0; col < COLS; col++) {
        const colBits = power ? frameCols[col] || 0 : 0;
        for (let row = 0; row < ROWS; row++) {
          const cx = padX + (col + 0.5) * cellW;
          const cy = padY + (row + 0.5) * cellH;
          // Font 5x7 nam o hang 0..6 (can giua tren 8 hang -> dich xuong hang 1..7 hoac 0..6)
          const bitRow = row;
          const isLit = bitRow < 7 && ((colBits >> bitRow) & 1) === 1 && effectiveAlpha > 0.02;

          if (isLit) {
            // Hieu ung phat sang LED do quang bao
            const glow = ctx.createRadialGradient(cx, cy, radius * 0.2, cx, cy, radius * 2.1);
            glow.addColorStop(0, `rgba(255, 82, 82, ${0.95 * effectiveAlpha})`);
            glow.addColorStop(0.45, `rgba(239, 68, 68, ${0.48 * effectiveAlpha})`);
            glow.addColorStop(1, 'rgba(239, 68, 68, 0)');
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(cx, cy, radius * 2.1, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = `rgba(255, ${Math.round(90 + 115 * effectiveAlpha)}, ${Math.round(70 + 85 * effectiveAlpha)}, ${effectiveAlpha})`;
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.fill();
          } else {
            // Bong LED tat
            ctx.fillStyle = '#1d2633';
            ctx.beginPath();
            ctx.arc(cx, cy, radius * 0.92, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    };

    if (!power) {
      drawMatrix(new Uint8Array(COLS), 0);
      return;
    }

    let animFrameId = 0;
    const startTime = performance.now();

    const renderLoop = (now) => {
      const elapsed = now - startTime;
      const frame = new Uint8Array(COLS);
      let alpha = 1;

      if (effect === 'ST') {
        frame.set(centeredFrame);
        drawMatrix(frame, 1);
        return; // Dung yen khong can loop lien tuc
      }

      if (effect === 'SL') {
        // Cuon trai: text di tu phai sang trai
        const totalSteps = textWidth + COLS;
        const step = Math.floor(elapsed / stepMs) % totalSteps;
        for (let col = 0; col < COLS; col++) {
          const textIdx = col + step - COLS;
          if (textIdx >= 0 && textIdx < textWidth) {
            frame[col] = textCols[textIdx];
          }
        }
      } else if (effect === 'SR') {
        // Cuon phai: text di tu trai sang phai
        const totalSteps = textWidth + COLS;
        const step = Math.floor(elapsed / stepMs) % totalSteps;
        for (let col = 0; col < COLS; col++) {
          const textIdx = col - step + textWidth;
          if (textIdx >= 0 && textIdx < textWidth) {
            frame[col] = textCols[textIdx];
          }
        }
      } else if (effect === 'FD') {
        // Mo dan: sang dan -> giu 1.2s -> mo dan -> tat ngan
        const fadeDur = Math.max(400, stepMs * 14);
        const holdDur = 1200;
        const offDur = 250;
        const cycle = fadeDur + holdDur + fadeDur + offDur;
        const t = elapsed % cycle;
        frame.set(centeredFrame);
        if (t < fadeDur) {
          alpha = t / fadeDur;
        } else if (t < fadeDur + holdDur) {
          alpha = 1;
        } else if (t < fadeDur * 2 + holdDur) {
          alpha = 1 - (t - fadeDur - holdDur) / fadeDur;
        } else {
          alpha = 0;
        }
      } else if (effect === 'WP') {
        // Quet: hien dan tu trai sang phai -> giu -> quet an tu trai sang phai
        const holdSteps = Math.max(8, Math.round(1200 / stepMs));
        const totalSteps = COLS + holdSteps + COLS + 4;
        const step = Math.floor(elapsed / stepMs) % totalSteps;
        if (step < COLS) {
          for (let c = 0; c <= step; c++) frame[c] = centeredFrame[c];
        } else if (step < COLS + holdSteps) {
          frame.set(centeredFrame);
        } else if (step < COLS * 2 + holdSteps) {
          const hideUpTo = step - COLS - holdSteps;
          for (let c = hideUpTo + 1; c < COLS; c++) frame[c] = centeredFrame[c];
        }
      } else if (effect === 'OP') {
        // Mo ra tu giua -> giu -> dong vao giua
        const half = COLS / 2;
        const holdSteps = Math.max(8, Math.round(1200 / stepMs));
        const totalSteps = half + holdSteps + half + 4;
        const step = Math.floor(elapsed / stepMs) % totalSteps;
        if (step < half) {
          const left = half - 1 - step;
          const right = half + step;
          for (let c = left; c <= right; c++) frame[c] = centeredFrame[c];
        } else if (step < half + holdSteps) {
          frame.set(centeredFrame);
        } else if (step < half * 2 + holdSteps) {
          const shrink = step - half - holdSteps;
          const left = shrink;
          const right = COLS - 1 - shrink;
          for (let c = left; c <= right; c++) frame[c] = centeredFrame[c];
        }
      } else {
        frame.set(centeredFrame);
      }

      drawMatrix(frame, alpha);
      animFrameId = requestAnimationFrame(renderLoop);
    };

    animFrameId = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(animFrameId);
  }, [power, text, effect, speed, brightness]);

  return (
    <div className="led-sim-card">
      <div className="led-sim-header">
        <div>
          <span className="led-sim-title">Mô phỏng ma trận LED 8×32 (MAX7219 4-in-1)</span>
          <span className="led-sim-meta">
            Hiệu ứng: <strong>{EFFECT_MAP[effect] || effect}</strong> · Tốc độ: <strong>{speed}</strong> · Độ sáng:{' '}
            <strong>{brightness}/15</strong> · Nguồn:{' '}
            <strong className={power ? 'text-green' : 'text-red'}>{power ? 'BẬT' : 'TẮT'}</strong>
          </span>
        </div>
        <span className={`pill ${power ? 'pill-success' : 'pill-muted'}`}>
          {power ? 'Đang phát sáng' : 'Đang tắt'}
        </span>
      </div>

      <div className="led-bezel">
        <canvas ref={canvasRef} width={960} height={240} className="led-canvas" />
      </div>

      {commandJson && (
        <div className="led-cmd-strip">
          <span className="led-cmd-label">Lệnh MQTT/UART:</span>
          <code>{commandJson}</code>
        </div>
      )}
    </div>
  );
}
