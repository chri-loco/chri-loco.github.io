// The "Don't click" button: a small joke that ends with the page falling apart.
//
// Steps: the first click shows "Please don't."; then the button runs away from the pointer
// DODGES times; the next approach asks "Are you sure?", then "Are you REALLY SURE?"; a second
// yes makes every block of the page fall, shows a screen of falling binary digits with
// "Everything is a lie. We live in a simulation.", and OK puts everything back as it was.
// A "no" at either question starts over. With prefers-reduced-motion the page fades instead of
// falling and the digits stay still.
//
// A classic script, not a module, so the button also works when index.html is opened from disk
// (browsers refuse module scripts from file://). Everything lives in the `DontClick` object; the
// decisions (`step`, `pickSpot`) are pure and tested in tests/egg.test.mjs, `install` wires them
// to the page.

// eslint-disable-next-line no-unused-vars
const DontClick = (() => {
  /** Times the button runs away before the first question. */
  const DODGES = 3;

  /**
   * @typedef {{ phase: 'idle' | 'warned' | 'asked' | 'asked-again' | 'collapsed', dodges: number }} State
   * @typedef {'click' | 'approach' | 'yes' | 'no' | 'ok'} Event
   * @typedef {'warn' | 'dodge' | 'ask' | 'ask-again' | 'collapse' | 'reset' | null} Action
   */

  /** @type {State} */
  const START = { phase: 'idle', dodges: 0 };

  /**
   * Advance the joke by one event.
   *
   * @param {State} state - Where it is.
   * @param {Event} event - What the visitor did: a click, an approach (hover, or a tap or key press
   *   once warned), or an answer.
   * @returns {{ state: State, action: Action }} The next state and what the page should do.
   */
  function step(state, event) {
    switch (state.phase) {
      case 'idle':
        return event === 'click' ? { state: { phase: 'warned', dodges: 0 }, action: 'warn' } : { state, action: null };
      case 'warned':
        if (event !== 'approach' && event !== 'click') {
          return { state, action: null };
        }
        if (state.dodges < DODGES) {
          return { state: { phase: 'warned', dodges: state.dodges + 1 }, action: 'dodge' };
        }
        return { state: { phase: 'asked', dodges: state.dodges }, action: 'ask' };
      case 'asked':
      case 'asked-again':
        if (event === 'no') {
          return { state: START, action: 'reset' };
        }
        if (event !== 'yes') {
          return { state, action: null };
        }
        return state.phase === 'asked'
          ? { state: { phase: 'asked-again', dodges: state.dodges }, action: 'ask-again' }
          : { state: { phase: 'collapsed', dodges: state.dodges }, action: 'collapse' };
      case 'collapsed':
        return event === 'ok' ? { state: START, action: 'reset' } : { state, action: null };
    }
    return { state, action: null };
  }

  /**
   * A random place for the button inside the viewport, away from where it was and from the pointer.
   *
   * @param {() => number} random - Uniform numbers in [0, 1).
   * @param {{ width: number, height: number }} view - Viewport size.
   * @param {{ width: number, height: number }} size - Button size.
   * @param {{ x: number, y: number }[]} avoid - Points to keep away from (old centre, pointer).
   * @returns {{ left: number, top: number }} Top-left corner, fully inside the viewport.
   */
  function pickSpot(random, view, size, avoid) {
    const margin = 16;
    const spanX = Math.max(0, view.width - size.width - 2 * margin);
    const spanY = Math.max(0, view.height - size.height - 2 * margin);
    const far = Math.min(view.width, view.height) * 0.3;
    let best = { left: margin, top: margin };
    let bestDistance = -1;
    for (let attempt = 0; attempt < 24; attempt++) {
      const left = margin + random() * spanX;
      const top = margin + random() * spanY;
      const cx = left + size.width / 2;
      const cy = top + size.height / 2;
      const distance = Math.min(...avoid.map((p) => Math.hypot(p.x - cx, p.y - cy)), Infinity);
      if (distance >= far) {
        return { left, top };
      }
      if (distance > bestDistance) {
        best = { left, top };
        bestDistance = distance;
      }
    }
    return best;
  }

  /**
   * Wire the joke to the page.
   *
   * @param {Document} doc - The page.
   */
  function install(doc) {
    const win = doc.defaultView;
    const button = doc.getElementById('dont-click');
    const sure = doc.getElementById('egg-sure');
    const reallySure = doc.getElementById('egg-really-sure');
    const screen = doc.getElementById('egg-simulation');
    const canvas = doc.getElementById('egg-binary');
    const ok = doc.getElementById('egg-ok');
    if (!win || !button || !sure || !reallySure || !screen || !canvas || !ok) {
      return;
    }
    const reduced = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    /** @type {State} */
    let state = START;
    let pointer = { x: -1e4, y: -1e4 };
    let lastApproach = 0;
    let rain = 0;

    win.addEventListener('pointermove', (e) => {
      pointer = { x: e.clientX, y: e.clientY };
    });

    const toast = doc.createElement('p');
    toast.className = 'egg-toast';
    toast.setAttribute('role', 'status');
    doc.body.append(toast);
    let toastTimer = 0;

    /**
     * Show a short message under the button.
     *
     * @param {string} text - The message.
     */
    function say(text) {
      const box = button.getBoundingClientRect();
      toast.textContent = text;
      toast.style.left = `${box.left + box.width / 2}px`;
      toast.style.top = `${box.bottom + 10}px`;
      toast.classList.add('show');
      win.clearTimeout(toastTimer);
      toastTimer = win.setTimeout(() => toast.classList.remove('show'), 2200);
    }

    /** Move the button somewhere else on the screen. */
    function dodge() {
      const box = button.getBoundingClientRect();
      const spot = pickSpot(
        Math.random,
        { width: win.innerWidth, height: win.innerHeight },
        { width: box.width, height: box.height },
        [{ x: box.left + box.width / 2, y: box.top + box.height / 2 }, pointer],
      );
      button.classList.add('loose');
      button.style.left = `${spot.left}px`;
      button.style.top = `${spot.top}px`;
      toast.classList.remove('show');
    }

    /** The blocks that fall apart. */
    function pieces() {
      return [...doc.querySelectorAll('.portrait, .hero-grid > div > *, .projects h2, .projects .lead, .card, .footer p')];
    }

    /** Make every block fall off the screen, then show the simulation. */
    function collapse() {
      doc.documentElement.classList.add('egg-falling');
      button.style.visibility = 'hidden';
      const height = win.innerHeight;
      for (const piece of pieces()) {
        const box = piece.getBoundingClientRect();
        const drop = Math.max(height - box.top, 0) + box.height + 120;
        const delay = Math.random() * 0.5;
        piece.style.transition = reduced
          ? 'opacity 0.6s ease'
          : `transform 1.3s cubic-bezier(0.55, 0, 1, 0.45) ${delay}s, opacity 0.4s ease ${delay + 0.9}s`;
        piece.style.transform = reduced
          ? ''
          : `translate(${(Math.random() - 0.5) * 240}px, ${drop}px) rotate(${(Math.random() - 0.5) * 70}deg)`;
        piece.style.opacity = '0';
      }
      win.setTimeout(showSimulation, reduced ? 700 : 2000);
    }

    /** The screen of binary digits. */
    function showSimulation() {
      screen.hidden = false;
      const ctx = canvas.getContext('2d');
      const size = 18;
      const resize = () => {
        canvas.width = win.innerWidth;
        canvas.height = win.innerHeight;
      };
      resize();
      const columns = Math.ceil(canvas.width / size);
      const drops = Array.from({ length: columns }, () => Math.random() * -40);
      const draw = () => {
        if (!ctx) {
          return;
        }
        ctx.fillStyle = 'rgba(0, 0, 0, 0.12)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.font = `${size}px ui-monospace, Consolas, monospace`;
        ctx.fillStyle = '#3ddc84';
        drops.forEach((y, i) => {
          ctx.fillText(Math.random() < 0.5 ? '0' : '1', i * size, y * size);
          drops[i] = y * size > canvas.height && Math.random() > 0.97 ? 0 : y + 1;
        });
        if (!reduced) {
          rain = win.requestAnimationFrame(draw);
        }
      };
      if (reduced) {
        for (let i = 0; i < 60; i++) {
          draw();
        }
      } else {
        rain = win.requestAnimationFrame(draw);
      }
      ok.focus();
    }

    /** Put everything back as it was. */
    function reset() {
      win.cancelAnimationFrame(rain);
      screen.hidden = true;
      for (const piece of pieces()) {
        piece.style.transition = 'transform 0.6s ease, opacity 0.6s ease';
        piece.style.transform = '';
        piece.style.opacity = '';
      }
      win.setTimeout(() => {
        for (const piece of pieces()) {
          piece.style.transition = '';
        }
        doc.documentElement.classList.remove('egg-falling');
      }, 650);
      button.classList.remove('loose');
      button.style.left = '';
      button.style.top = '';
      button.style.visibility = '';
      toast.classList.remove('show');
    }

    /**
     * Feed an event to the state machine and do what it says.
     *
     * @param {Event} event - What happened.
     */
    function on(event) {
      const next = step(state, event);
      state = next.state;
      switch (next.action) {
        case 'warn':
          say("Please don't.");
          break;
        case 'dodge':
          dodge();
          break;
        case 'ask':
          // Escape keeps the last returnValue, so clear it: closing without an answer means no.
          sure.returnValue = '';
          sure.showModal();
          break;
        case 'ask-again':
          reallySure.returnValue = '';
          reallySure.showModal();
          break;
        case 'collapse':
          collapse();
          break;
        case 'reset':
          reset();
          break;
      }
    }

    button.addEventListener('pointerenter', () => {
      if (state.phase === 'warned') {
        lastApproach = Date.now();
        on('approach');
      }
    });
    button.addEventListener('click', () => {
      // A hover already counted this approach; a click alone (keyboard) counts on its own.
      if (state.phase === 'warned' && Date.now() - lastApproach < 600) {
        return;
      }
      on(state.phase === 'idle' ? 'click' : 'approach');
    });
    for (const dialog of [sure, reallySure]) {
      dialog.addEventListener('close', () => on(dialog.returnValue === 'yes' ? 'yes' : 'no'));
    }
    ok.addEventListener('click', () => on('ok'));
  }

  return { DODGES, START, step, pickSpot, install };
})();

if (typeof document !== 'undefined') {
  DontClick.install(document);
}
