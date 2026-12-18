"use client";

import { useEffect, useRef } from "react";

interface SpriteThumbProps {
  spriteUrl: string;
  cols: number;
  frameCount: number;
  frameWidth: number;
  frameHeight: number;
  alt: string;
}

export function SpriteThumb({
  spriteUrl,
  cols,
  frameCount,
  frameWidth,
  frameHeight,
  alt,
}: SpriteThumbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const img = new Image();
    img.src = spriteUrl;
    img.onload = () => {
      const midFrame = Math.floor(frameCount / 2);
      const col = midFrame % cols;
      const row = Math.floor(midFrame / cols);
      ctx.clearRect(0, 0, frameWidth, frameHeight);
      ctx.drawImage(
        img,
        col * frameWidth,
        row * frameHeight,
        frameWidth,
        frameHeight,
        0,
        0,
        frameWidth,
        frameHeight
      );
    };
  }, [spriteUrl, cols, frameCount, frameWidth, frameHeight]);

  return (
    <canvas
      ref={canvasRef}
      width={frameWidth}
      height={frameHeight}
      aria-label={alt}
      role="img"
      className="h-full w-full object-cover"
    />
  );
}
