import type { Map as MapboxMap } from 'mapbox-gl'

function createPinImageData(
  fillColor: string,
  strokeColor: string,
): { width: number; height: number; data: Uint8ClampedArray } {
  const size = 40
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return { width: size, height: size, data: new Uint8ClampedArray(size * size * 4) }

  const cx = size / 2
  const cy = 17
  const r = 11

  // Subtle shadow
  ctx.beginPath()
  ctx.ellipse(cx, 35, 7, 3, 0, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(15, 23, 42, 0.22)'
  ctx.fill()

  // Teardrop pin path
  ctx.beginPath()
  ctx.arc(cx, cy, r, Math.PI * 0.8, Math.PI * 0.2, false)
  ctx.lineTo(cx, 35)
  ctx.closePath()
  ctx.fillStyle = fillColor
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = strokeColor
  ctx.stroke()

  // Inner white dot
  ctx.beginPath()
  ctx.arc(cx, cy, 4.2, 0, Math.PI * 2)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()

  const imageData = ctx.getImageData(0, 0, size, size)
  return { width: size, height: size, data: imageData.data }
}

export function registerPoiPinIcons(map: MapboxMap) {
  if (!map.hasImage('poi-pin-default')) {
    map.addImage('poi-pin-default', createPinImageData('#0F766E', '#FFFFFF'), { pixelRatio: 2 })
  }
  if (!map.hasImage('poi-pin-selected')) {
    map.addImage('poi-pin-selected', createPinImageData('#D97706', '#FFFFFF'), { pixelRatio: 2 })
  }
}
