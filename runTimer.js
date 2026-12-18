export class RunTimer {
  constructor(onTick, onExpire) {
    this.onTick = onTick
    this.onExpire = onExpire
    this.remaining = 0
    this.running = false
    this.deadline = 0
  }

  start(seconds) {
    this.remaining = seconds
    this.deadline = performance.now() + seconds * 1000
    this.running = true
    this.interval = setInterval(() => this.tick(), 100)
    this.onTick(this.remaining)
  }

  tick() {
    if (!this.running) return
    this.remaining = Math.max(0, (this.deadline - performance.now()) / 1000)
    this.onTick(this.remaining)
    if (this.remaining <= 0) {
      this.stop()
      this.onExpire()
    }
  }

  pause() {
    if (!this.running) return
    this.tick()
    this.running = false
    clearInterval(this.interval)
  }

  resume() {
    if (this.running || this.remaining <= 0) return
    this.deadline = performance.now() + this.remaining * 1000
    this.running = true
    this.interval = setInterval(() => this.tick(), 100)
  }

  stop() {
    this.running = false
    clearInterval(this.interval)
  }
}
