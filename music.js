(() => {
  const audio = document.getElementById('christmasMusic');
  const button = document.getElementById('musicToggle');
  const label = document.getElementById('musicToggleLabel');

  if (!audio || !button || !label) return;

  // La reproducción comienza solamente después de una acción explícita del usuario.
  // Esto evita bloqueos de autoplay y respeta la preferencia de no reproducir sonido
  // inesperadamente al abrir el enlace compartido.
  audio.volume = 0.32;

  function updateControl(isPlaying) {
    button.setAttribute('aria-pressed', String(isPlaying));
    button.setAttribute(
      'aria-label',
      isPlaying ? 'Pausar música navideña' : 'Activar música navideña'
    );
    label.textContent = isPlaying ? 'Pausar música' : 'Activar música';
    button.classList.toggle('is-playing', isPlaying);
  }

  button.addEventListener('click', async () => {
    if (!audio.paused) {
      audio.pause();
      updateControl(false);
      return;
    }

    try {
      await audio.play();
      updateControl(true);
    } catch (error) {
      console.error('No se pudo iniciar la música navideña:', error);
      label.textContent = 'No se pudo reproducir';
      button.setAttribute('aria-label', 'No se pudo reproducir la música navideña');
      button.classList.remove('is-playing');
      button.setAttribute('aria-pressed', 'false');
    }
  });

  audio.addEventListener('play', () => updateControl(true));
  audio.addEventListener('pause', () => updateControl(false));
  audio.addEventListener('error', () => {
    label.textContent = 'Audio no disponible';
    button.disabled = true;
    button.setAttribute('aria-label', 'Audio navideño no disponible');
  });

  updateControl(false);
})();
