export function verdictFor({ mistakes, mistakeLimit = 3, timedOut = false, gaveUp = false }) {
  if (gaveUp || timedOut || mistakes >= mistakeLimit) return 'incorrect'
  return 'correct'
}
