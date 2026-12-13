export function certificateGrade(score: number | null): 'A' | 'B' | 'C' | 'D' | null {
  if (score === null) return null
  if (score < 60) return 'D'
  if (score < 70) return 'C'
  if (score < 90) return 'B'
  return 'A'
}
