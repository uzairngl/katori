// A spring described the way Apple does: damping 1 means no overshoot,
// response is roughly how quickly it gets there, in seconds.
export function spring({ from, to, velocity = 0, damping = 1, response = 0.35, onUpdate, onDone }) {
  const omega = (2 * Math.PI) / response;
  let x = from;
  let v = velocity;
  let last = performance.now();
  let frame = 0;
  let stopped = false;

  const finish = () => {
    stopped = true;
    x = to;
    onUpdate(to);
    onDone?.();
  };
  const tick = (now) => {
    if (stopped) return;
    let dt = Math.max(0, Math.min(0.1,(now - last) / 1000));
    last = now;
    while (dt > 0) {
      const step = Math.min(dt, 0.004);
      v += (-omega * omega * (x - to) - 2 * damping * omega * v) * step;
      x += v * step;
      dt -= step;
    }
    if (Math.abs(x - to) < 0.4 && Math.abs(v) < 8) return finish();
    onUpdate(x);
    frame = requestAnimationFrame(tick);
  };
  // Frames stop in a hidden page, so don't wait for them there.
  if (document.hidden) finish();
  else frame = requestAnimationFrame(tick);

  return {
    /** Stops where it is on screen. */
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
    },
  };
}

/** Where a flick would come to rest (Apple's scroll deceleration). */
export const project = (velocity, rate = 0.998) => ((velocity / 1000) * rate) / (1 - rate);

export const rubberband = (over, size, c = 0.55) => (over * size * c) / (size + c * Math.abs(over));
