(function () {
  var intro = document.getElementById('orbix-preloader-root');
  if (!intro) return;
  var pathname = window.location && typeof window.location.pathname === 'string' ? window.location.pathname : null;
  var normalizedPath = pathname && pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  var isLandingRoute = normalizedPath === null || normalizedPath === '/' || normalizedPath === '/clubs';
  if (!isLandingRoute) {
    intro.remove();
    return;
  }

  var counter = intro.querySelector('.orbix-intro__counter');
  var start = performance.now();
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var targetProgress = 0;
  var displayFloat = 0;
  var displayedProgress = 0;
  var lastNow = null;
  var frame;
  var watchdog;
  var exitTimer;
  var exiting = false;
  var recovering = false;

  function remove() {
    cancelAnimationFrame(frame);
    clearTimeout(watchdog);
    clearTimeout(exitTimer);
    window.removeEventListener('orbix:ready', ready);
    window.removeEventListener('orbix:progress', onProgress);
    document.removeEventListener('visibilitychange', visibilityChanged);
    intro.remove();
  }
  function onProgress(event) {
    if (exiting || !event || !event.detail || typeof event.detail.progress !== 'number') return;
    var nextTarget = Math.max(0, Math.min(100, Math.round(event.detail.progress)));
    if (nextTarget > targetProgress) targetProgress = nextTarget;
  }
  function ready() {
    if (exiting) return;
    exiting = true;
    cancelAnimationFrame(frame);
    clearTimeout(watchdog);
    displayFloat = 100;
    displayedProgress = 100;
    targetProgress = 100;
    if (counter) counter.textContent = '100';
    if (reducedMotion || document.hidden) { remove(); return; }
    intro.classList.add('is-leaving');
    intro.addEventListener('animationend', function (event) {
      if (event.target === intro) remove();
    });
    // Fallback timeout matches the 920ms bottom-to-top shutter reveal plus buffer.
    exitTimer = window.setTimeout(remove, 1000);
  }
  function tick(now) {
    if (exiting || recovering || document.hidden || reducedMotion) return;
    var elapsed = Math.max(0, now - start);
    var dt = lastNow === null || now <= lastNow ? 16 : Math.min(50, now - lastNow);
    lastNow = now;
    // Smooth continuous bootstrap curve so early numerals climb steadily without stalling.
    var bootstrapFloor = Math.min(19, 19 * (1 - Math.exp(-elapsed / 280)));
    var effectiveTarget = Math.max(targetProgress, bootstrapFloor);
    if (displayFloat < effectiveTarget) {
      var gap = effectiveTarget - displayFloat;
      // Frame-rate independent easing with a max velocity cap so 60Hz/120Hz never blur past numbers.
      var easedStep = gap * (1 - Math.exp(-dt / 42));
      var maxStep = dt * 0.27;
      var minStep = dt * 0.085;
      var step = gap <= 0.4 ? gap : Math.min(gap, Math.max(minStep, Math.min(maxStep, easedStep)));
      displayFloat = Math.min(effectiveTarget, displayFloat + step);
      displayedProgress = effectiveTarget >= 100 && gap <= 0.4 ? 100 : Math.min(100, Math.round(displayFloat));
    }
    var next = String(displayedProgress).padStart(3, '0');
    if (counter && counter.textContent !== next) counter.textContent = next;
    frame = requestAnimationFrame(tick);
  }
  function visibilityChanged() {
    cancelAnimationFrame(frame);
    lastNow = null;
    if (document.hidden && exiting) { remove(); return; }
    if (!document.hidden && !exiting && !recovering && !reducedMotion) frame = requestAnimationFrame(tick);
  }
  function recover() {
    if (exiting) return;
    recovering = true;
    cancelAnimationFrame(frame);
    if (typeof intro.setAttribute === 'function') {
      intro.setAttribute('data-orbix-intro-timed-out', 'true');
    }

    var handled = false;
    if (typeof window.dispatchEvent === 'function') {
      var ev = typeof CustomEvent === 'function'
        ? new CustomEvent('orbix:intro-timeout', { cancelable: true })
        : (typeof document.createEvent === 'function' ? (function () {
            var e = document.createEvent('Event');
            e.initEvent('orbix:intro-timeout', false, true);
            return e;
          }()) : null);
      if (ev) handled = !window.dispatchEvent(ev);
    }
    if (handled) return;

    // Pre-React fallback only if ToastProvider has not mounted yet (e.g., JS bundle failed to load).
    if (typeof document.createElement !== 'function' || typeof intro.appendChild !== 'function') return;
    var recovery = document.createElement('div');
    recovery.className = 'orbix-intro__recovery';
    recovery.setAttribute('role', 'alert');

    var copy = document.createElement('div');
    copy.className = 'orbix-intro__recovery-copy';
    var title = document.createElement('h4');
    title.className = 'orbix-intro__recovery-title';
    title.textContent = 'Loading Delayed';
    var message = document.createElement('p');
    message.className = 'orbix-intro__recovery-message';
    message.textContent = 'Orbix is taking longer than expected.';
    copy.append(title, message);

    var retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'orbix-intro__recovery-btn';
    retry.textContent = 'Reload page';
    retry.addEventListener('click', function () { window.location.reload(); });

    recovery.append(copy, retry);
    intro.appendChild(recovery);
  }
  window.addEventListener('orbix:ready', ready);
  window.addEventListener('orbix:progress', onProgress);
  document.addEventListener('visibilitychange', visibilityChanged);
  watchdog = window.setTimeout(recover, 15000);
  visibilityChanged();
}());
