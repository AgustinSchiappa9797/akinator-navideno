(() => {
  const layer = document.getElementById('snowfall');
  if (!layer) return;

  // La nevada es decorativa y se omite si la persona prefiere menos movimiento.
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion) return;

  const count = Math.min(22, Math.max(12, Math.round(window.innerWidth / 65)));
  for (let index = 0; index < count; index += 1) {
    const flake = document.createElement('span');
    const duration = 22 + Math.random() * 16;
    flake.className = 'snowflake';
    flake.textContent = Math.random() > 0.58 ? '❄' : '•';
    flake.setAttribute('aria-hidden', 'true');
    flake.style.setProperty('--snow-left', `${Math.random() * 100}%`);
    flake.style.setProperty('--snow-size', `${7 + Math.random() * 8}px`);
    flake.style.setProperty('--snow-opacity', `${0.20 + Math.random() * 0.26}`);
    flake.style.setProperty('--snow-duration', `${duration.toFixed(1)}s`);
    flake.style.setProperty('--snow-delay', `${(-Math.random() * duration).toFixed(1)}s`);
    flake.style.setProperty('--snow-drift', `${Math.round(-42 + Math.random() * 84)}px`);
    layer.appendChild(flake);
  }
})();
