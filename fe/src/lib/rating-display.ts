export function ratingLabel(score: number): string {
  if (score >= 4.5) return 'Xuất sắc'
  if (score >= 4.0) return 'Rất tốt'
  if (score >= 3.5) return 'Tốt'
  if (score >= 3.0) return 'Khá'
  return 'Trung bình'
}

export function formatRatingScore(score: number): string {
  return score.toFixed(1)
}
