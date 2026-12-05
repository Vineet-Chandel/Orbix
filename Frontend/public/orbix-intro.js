(function () {
  var intro = document.getElementById('orbix-preloader-root');
  if (!intro) return;
  var counter = intro.querySelector('.orbix-intro__counter');
  var start = performance.now();
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
    document.removeEventListener('visibilitychange', visibilityChanged);
    intro.remove();
  }
  function ready() {
    if (exiting) return;
    exiting = true;
    cancelAnimationFrame(frame);
    clearTimeout(watchdog);
    if (counter) counter.textContent = '100';
    if (reducedMotion || document.hidden) { remove(); return; }
    intro.classList.add('is-leaving');
    intro.addEventListener('animationend', function (event) {
      if (event.target === intro) remove();
    });
    // Only the short exit animation remains; readiness has no minimum delay.
    exitTimer = window.setTimeout(remove, 240);
  }
  function tick(now) {
    if (exiting || recovering || document.hidden || reducedMotion) return;
    var elapsed = now - start;
    var next = String(Math.min(94, Math.round(94 * (1 - Math.exp(-elapsed / 650))))).padStart(3, '0');
    if (counter && counter.textContent !== next) counter.textContent = next;
    frame = requestAnimationFrame(tick);
  }
  function visibilityChanged() {
    cancelAnimationFrame(frame);
    if (document.hidden && exiting) { remove(); return; }
    if (!document.hidden && !exiting && !recovering && !reducedMotion) frame = requestAnimationFrame(tick);
  }
  function recover() {
    if (exiting) return;
    recovering = true;
    cancelAnimationFrame(frame);
    var recovery = document.createElement('div');
    recovery.className = 'orbix-intro__recovery';
    recovery.setAttribute('role', 'alert');
    var message = document.createElement('span');
    message.textContent = 'Orbix is taking longer than expected.';
    var retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Reload page';
    retry.addEventListener('click', function () { window.location.reload(); });
    recovery.append(message, retry);
    intro.appendChild(recovery);
  }
  window.addEventListener('orbix:ready', ready);
  document.addEventListener('visibilitychange', visibilityChanged);
  watchdog = window.setTimeout(recover, 15000);
  visibilityChanged();
}());
