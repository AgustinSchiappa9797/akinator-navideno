(() => {
  'use strict';

  const MAX_PARTICIPANTS = 18;
  const DEFAULT_PARTICIPANTS = 10;
  const $ = (selector) => document.querySelector(selector);

  const organizerView = $('#organizerView');
  const participantView = $('#participantView');
  const peopleList = $('#peopleList');
  const apiInput = $('#apiUrl');
  const adminTokenInput = $('#adminToken');
  const siteUrlInput = $('#siteUrl');
  const drawTitleInput = $('#drawTitle');

  let apiUrl = '';
  let currentIdentity = null;
  let answers = {};
  let excludedIdentityIds = [];
  let questionCount = 0;
  let recipientOptions = [];
  let recoveryWord = '';
  let clueIndex = 0;
  let currentClues = [];
  let directRecoveryMode = false;

  function setMessage(element, message, type = '') {
    element.textContent = message;
    element.className = `message${type ? ` ${type}` : ''}`;
  }

  function normalizedUrl(value, label) {
    let url;
    try { url = new URL(value.trim()); }
    catch { throw new Error(`${label}: ingresá una URL válida.`); }
    if (url.protocol !== 'https:') throw new Error(`${label}: la URL debe comenzar con https://.`);
    return url.toString();
  }

  function randomNonce() {
    const bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
      return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    }
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  }

  // Apps Script responde dentro de un iframe porque ContentService/HtmlService
  // no permite una respuesta CORS convencional a una web alojada en GitHub Pages.
  function apiRequest(endpoint, payload, timeoutMs = 40000) {
    return new Promise((resolve, reject) => {
      const nonce = randomNonce();
      const frameName = `sorteo_frame_${nonce}`;
      const iframe = document.createElement('iframe');
      iframe.name = frameName;
      iframe.title = 'Conexión con el sorteo';
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.position = 'absolute';
      iframe.style.width = '1px';
      iframe.style.height = '1px';
      iframe.style.opacity = '0';
      iframe.style.pointerEvents = 'none';

      const form = document.createElement('form');
      form.method = 'POST';
      form.action = endpoint;
      form.target = frameName;
      form.enctype = 'application/x-www-form-urlencoded';
      form.style.display = 'none';

      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = 'payload';
      input.value = JSON.stringify({ ...payload, nonce });
      form.appendChild(input);

      let settled = false;
      const cleanup = () => {
        window.removeEventListener('message', onMessage);
        window.clearTimeout(timeoutId);
        form.remove();
        iframe.remove();
      };
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        cleanup();
        callback(value);
      };
      const onMessage = (event) => {
        const message = event.data;
        // HtmlService ejecuta la respuesta dentro de un iframe sandbox. En algunos
        // navegadores el origen del postMessage es ese iframe interno, no el iframe
        // usado como target del formulario. Por eso no comparamos event.source:
        // el nonce aleatorio de 128 bits vincula la respuesta con esta petición.
        if (!message || message.channel !== 'sorteo-navideno' || message.nonce !== nonce) return;
        finish(resolve, message.result);
      };
      const timeoutId = window.setTimeout(() => {
        finish(reject, new Error('No llegó la confirmación de Apps Script. La operación podría haberse guardado; comprobá el estado antes de volver a sortear.'));
      }, timeoutMs);

      window.addEventListener('message', onMessage);
      document.body.append(iframe, form);
      try { form.submit(); }
      catch (error) { finish(reject, error); }
    });
  }

  function makePersonRow(name = '', group = '', traits = '') {
    const row = document.createElement('div');
    row.className = 'person-row';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.maxLength = 80;
    nameInput.placeholder = 'Nombre';
    nameInput.setAttribute('aria-label', 'Nombre del participante');
    nameInput.dataset.field = 'name';
    nameInput.value = name;

    const groupInput = document.createElement('input');
    groupInput.type = 'text';
    groupInput.maxLength = 60;
    groupInput.placeholder = 'Ej. Familia Pérez';
    groupInput.setAttribute('aria-label', 'Grupo familiar');
    groupInput.dataset.field = 'group';
    groupInput.value = group;

    const traitsInput = document.createElement('input');
    traitsInput.type = 'text';
    traitsInput.maxLength = 500;
    traitsInput.placeholder = 'usa anteojos, tiene perro, le gusta el mate';
    traitsInput.setAttribute('aria-label', 'Características separadas por comas');
    traitsInput.dataset.field = 'traits';
    traitsInput.value = traits;

    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'remove-person';
    removeButton.textContent = '×';
    removeButton.setAttribute('aria-label', 'Quitar participante');
    removeButton.addEventListener('click', () => {
      if (peopleList.children.length <= 2) {
        setMessage($('#setupMessage'), 'El sorteo necesita al menos 2 participantes.', 'error');
        return;
      }
      row.remove();
      updatePeopleCount();
    });

    row.append(nameInput, groupInput, traitsInput, removeButton);
    peopleList.appendChild(row);
    updatePeopleCount();
  }

  function updatePeopleCount() {
    const count = peopleList.children.length;
    $('#peopleCount').textContent = `${count} ${count === 1 ? 'persona' : 'personas'}`;
    $('#addPersonButton').disabled = count >= MAX_PARTICIPANTS;
  }

  function collectParticipants() {
    const rows = Array.from(peopleList.querySelectorAll('.person-row'));
    const participants = rows.map((row) => ({
      name: row.querySelector('[data-field="name"]').value.trim(),
      group: row.querySelector('[data-field="group"]').value.trim(),
      traits: row.querySelector('[data-field="traits"]').value
        .split(/[;,]/)
        .map(value => value.trim())
        .filter(Boolean)
    }));
    if (participants.length < 2) throw new Error('Agregá al menos 2 participantes.');
    if (participants.length > MAX_PARTICIPANTS) throw new Error(`El máximo permitido es ${MAX_PARTICIPANTS}.`);

    const seenNames = new Set();
    participants.forEach((person, index) => {
      if (!person.name) throw new Error(`Falta el nombre de la persona ${index + 1}.`);
      if (!person.group) throw new Error(`Falta el grupo familiar de ${person.name}.`);
      if (person.traits.length < 3) throw new Error(`${person.name}: cargá al menos 3 características separadas por coma.`);
      if (person.traits.length > 12) throw new Error(`${person.name}: usá como máximo 12 características.`);
      const nameKey = normalizeText(person.name);
      if (seenNames.has(nameKey)) throw new Error(`Hay nombres repetidos: ${person.name}.`);
      seenNames.add(nameKey);
      const normalizedTraits = person.traits.map(normalizeText);
      if (new Set(normalizedTraits).size !== normalizedTraits.length) {
        throw new Error(`${person.name}: hay características repetidas.`);
      }
    });
    return participants;
  }

  function normalizeText(value) {
    return String(value || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function getAdminSettings() {
    const endpoint = normalizedUrl(apiInput.value, 'Apps Script');
    const adminToken = adminTokenInput.value.trim();
    if (!adminToken) throw new Error('Ingresá la clave de administración.');
    return { endpoint, adminToken };
  }

  function publicSiteBase() {
    const raw = siteUrlInput.value.trim() || `${window.location.origin}${window.location.pathname}`;
    const url = new URL(normalizedUrl(raw, 'URL pública de la web'));
    url.search = '';
    url.hash = '';
    return url;
  }

  function makeSharedLink(endpoint) {
    const url = publicSiteBase();
    url.searchParams.set('api', endpoint);
    return url.toString();
  }

  async function copyText(text, button) {
    const original = button.textContent;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const temp = document.createElement('textarea');
        temp.value = text;
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        const ok = document.execCommand('copy');
        temp.remove();
        if (!ok) throw new Error('No se pudo copiar automáticamente.');
      }
      button.textContent = 'Copiado';
    } catch {
      button.textContent = 'No se pudo copiar';
    }
    window.setTimeout(() => { button.textContent = original; }, 1800);
  }

  function showActiveDraw(settings, summary) {
    $('#existingSummary').classList.remove('hidden');
    $('#existingSummary').textContent = `${summary.title} · ${summary.count} participantes · creado ${summary.createdAt}.`;
    $('#shareUrl').value = makeSharedLink(settings.endpoint);
    $('#sharePanel').classList.remove('hidden');
    $('#resetDrawButton').disabled = false;
  }

  async function createDraw() {
    const button = $('#createDrawButton');
    const message = $('#setupMessage');
    let settings = null;
    let requestStarted = false;
    try {
      settings = getAdminSettings();
      const participants = collectParticipants();
      const title = drawTitleInput.value.trim() || 'Akinator de Navidad';
      button.disabled = true;
      button.textContent = 'Sorteando…';
      setMessage(message, 'Comprobando las reglas y guardando las asignaciones…');
      requestStarted = true;
      const response = await apiRequest(settings.endpoint, {
        action: 'createDraw', adminToken: settings.adminToken, title, participants
      });
      if (!response || !response.ok) throw new Error(response?.error || 'No se pudo crear el sorteo.');
      setMessage(message, 'Sorteo generado y guardado. Ya podés compartir un único enlace.', 'success');
      $('#sharePanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
      try { await checkDraw(false); } catch { /* El sorteo principal ya fue confirmado. */ }
    } catch (error) {
      // Un POST puede guardar en Sheets y perder solo el mensaje de vuelta. Antes
      // de mostrar error o permitir otro intento, consultamos si ya hay un sorteo.
      if (requestStarted && settings) {
        try {
          const status = await apiRequest(settings.endpoint, {
            action: 'adminSummary', adminToken: settings.adminToken
          }, 18000);
          if (status && status.ok && status.summary) {
            showActiveDraw(settings, status.summary);
            setMessage(message, 'Encontré el sorteo guardado. Recuperé el enlace y no generé otro.', 'success');
            $('#sharePanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
          }
        } catch { /* Conservamos el error original si tampoco se pudo consultar. */ }
      }
      setMessage(message, error.message || 'Ocurrió un error.', 'error');
    } finally {
      button.disabled = false;
      button.innerHTML = 'Sortear y guardar <span aria-hidden="true">→</span>';
    }
  }

  async function checkDraw(showMessage = true) {
    const button = $('#checkDrawButton');
    const message = $('#existingMessage');
    try {
      const settings = getAdminSettings();
      button.disabled = true;
      if (showMessage) setMessage(message, 'Consultando el sorteo…');
      const response = await apiRequest(settings.endpoint, { action: 'adminSummary', adminToken: settings.adminToken });
      if (!response || !response.ok) throw new Error(response?.error || 'No se pudo consultar el sorteo.');
      const summary = response.summary;
      showActiveDraw(settings, summary);
      if (showMessage) setMessage(message, 'Sorteo encontrado.', 'success');
      return settings;
    } catch (error) {
      $('#existingSummary').classList.add('hidden');
      $('#resetDrawButton').disabled = true;
      if (showMessage) setMessage(message, error.message || 'Ocurrió un error.', 'error');
      throw error;
    } finally {
      button.disabled = false;
    }
  }

  async function resetDraw() {
    if (!window.confirm('¿Seguro que querés borrar el sorteo? Se eliminarán las asignaciones y las palabras de seguridad.')) return;
    const button = $('#resetDrawButton');
    try {
      const settings = getAdminSettings();
      button.disabled = true;
      setMessage($('#existingMessage'), 'Borrando el sorteo…');
      const response = await apiRequest(settings.endpoint, { action: 'resetDraw', adminToken: settings.adminToken });
      if (!response || !response.ok) throw new Error(response?.error || 'No se pudo reiniciar el sorteo.');
      $('#existingSummary').classList.add('hidden');
      $('#sharePanel').classList.add('hidden');
      setMessage($('#existingMessage'), 'Sorteo eliminado. Ya podés crear uno nuevo.', 'success');
    } catch (error) {
      setMessage($('#existingMessage'), error.message || 'Ocurrió un error.', 'error');
    } finally {
      button.disabled = false;
    }
  }

  function resetPlayerGame() {
    currentIdentity = null;
    answers = {};
    excludedIdentityIds = [];
    questionCount = 0;
    recipientOptions = [];
    recoveryWord = '';
    clueIndex = 0;
    currentClues = [];

    $('#gameTitle').textContent = '¡Vamos a conocerte!';
    $('#gamePrompt').textContent = 'Pensá en vos. Te voy a hacer algunas preguntas para descubrir quién sos.';
    directRecoveryMode = false;
    $('#questionArea').classList.remove('hidden');
    $('#identityGuessArea').classList.add('hidden');
    $('#securityArea').classList.add('hidden');
    $('#directRecoveryArea').classList.add('hidden');
    $('#guessArea').classList.add('hidden');
    $('#revealArea').classList.add('hidden');
    $('#gamePrompt').classList.remove('hidden');
    $('#directPlayerName').value = '';
    $('#directRecoveryWord').value = '';
    $('#restartGameButton').classList.add('hidden');
    $('#questionCounter').textContent = '';
    $('#securityWord').value = '';
    setMessage($('#gameMessage'), '');
    requestIdentityStep();
  }

  async function requestIdentityStep() {
    if (directRecoveryMode) return;
    const yes = $('#yesButton');
    const no = $('#noButton');
    yes.disabled = true;
    no.disabled = true;
    setMessage($('#gameMessage'), 'El genio está pensando…');
    try {
      const response = await apiRequest(apiUrl, {
        action: 'identityStep', answers, excludedIds: excludedIdentityIds
      });
      if (directRecoveryMode) return;
      if (!response || !response.ok) throw new Error(response?.error || 'No pude analizar tus respuestas.');
      $('#questionArea').classList.add('hidden');
      $('#identityGuessArea').classList.add('hidden');
      if (response.kind === 'question') {
        questionCount += 1;
        window.currentAkinatorTrait = response.traitKey;
        $('#questionText').textContent = response.question || `¿Esto te describe: ${response.trait || response.traitKey}?`;
        $('#questionArea').classList.remove('hidden');
        $('#questionCounter').textContent = `Pregunta ${questionCount}`;
        $('#gameTitle').textContent = 'Una pregunta más…';
      } else if (response.kind === 'guess') {
        currentIdentity = response.person;
        $('#identityGuessName').textContent = response.person.name;
        $('#identityGuessNote').textContent = response.candidateCount > 1
          ? `Me quedan ${response.candidateCount} posibilidades, pero esta es mi mejor sospecha.`
          : '¡Estoy bastante seguro de haber acertado!';
        $('#identityGuessArea').classList.remove('hidden');
        $('#gameTitle').textContent = '¡Creo que ya sé quién sos!';
        $('#questionCounter').textContent = `${questionCount} preguntas respondidas`;
      } else if (response.kind === 'none') {
        throw new Error('No logré encontrarte con esas respuestas. Volvé a empezar y revisá cómo se cargaron las características.');
      }
      setMessage($('#gameMessage'), '');
    } catch (error) {
      if (directRecoveryMode) return;
      setMessage($('#gameMessage'), error.message || 'Ocurrió un error.', 'error');
      $('#restartGameButton').classList.remove('hidden');
    } finally {
      yes.disabled = false;
      no.disabled = false;
    }
  }

  function answerIdentity(value) {
    // El backend devuelve una clave canónica (por ejemplo, "tiene hijos"),
    // aunque el perfil esté escrito como "no tiene hijos".
    const traitKey = window.currentAkinatorTrait;
    if (!traitKey) {
      setMessage($('#gameMessage'), 'No pude registrar esa respuesta. Reiniciá la partida.', 'error');
      return;
    }
    answers[traitKey] = value;
    requestIdentityStep();
  }

  async function acceptIdentity() {
    if (!currentIdentity) return;
    $('#identityYesButton').disabled = true;
    $('#identityNoButton').disabled = true;
    try {
      const response = await apiRequest(apiUrl, {
        action: 'authenticate', giverId: currentIdentity.id, answers, excludedIds: excludedIdentityIds
      });
      if (!response || !response.ok) throw new Error(response?.error || 'No pude validar tu identidad.');
      $('#securityArea').classList.remove('hidden');
      $('#questionArea').classList.add('hidden');
      $('#identityGuessArea').classList.add('hidden');
      if (response.needsSetup) {
        $('#securityIntro').textContent = `¡Hola, ${response.playerName}! Creá una palabra de seguridad para recuperar tu asignación cuando vuelvas a entrar.`;
        $('#securityLabel').textContent = 'Creá tu palabra de seguridad';
        $('#securityHelp').textContent = 'Elegí algo fácil de recordar y que no uses como contraseña en otros sitios. Mínimo 4 caracteres.';
        $('#securityWord').placeholder = 'Tu palabra nueva';
      } else {
        $('#securityIntro').textContent = `¡Hola otra vez, ${response.playerName}! Para recuperar tu asignación, ingresá tu palabra de seguridad.`;
        $('#securityLabel').textContent = 'Tu palabra de seguridad';
        $('#securityHelp').textContent = 'La palabra se guarda como hash SHA-256 con sal aleatoria; no se almacena en texto legible.';
        $('#securityWord').placeholder = 'Tu palabra de seguridad';
      }
      $('#securityWord').value = '';
      $('#securityWord').focus();
      $('#gameTitle').textContent = 'Una última comprobación';
      setMessage($('#gameMessage'), '');
    } catch (error) {
      setMessage($('#gameMessage'), error.message || 'Ocurrió un error.', 'error');
    } finally {
      $('#identityYesButton').disabled = false;
      $('#identityNoButton').disabled = false;
    }
  }

  async function continueWithSecurityWord() {
    const word = $('#securityWord').value.trim();
    if (word.length < 4) {
      setMessage($('#gameMessage'), 'La palabra de seguridad debe tener al menos 4 caracteres.', 'error');
      return;
    }
    const button = $('#securityContinueButton');
    button.disabled = true;
    button.textContent = 'Validando…';
    try {
      const response = await apiRequest(apiUrl, {
        action: 'authenticate', giverId: currentIdentity.id, answers, excludedIds: excludedIdentityIds, recoveryWord: word
      });
      if (!response || !response.ok) throw new Error(response?.error || 'No se pudo validar la palabra de seguridad.');
      if (response.needsSetup || response.needsWord) throw new Error('No se pudo completar la verificación. Volvé a intentarlo.');
      recoveryWord = word;
      recipientOptions = response.options || [];
      currentClues = response.clues || [];
      // El destinatario no se entrega al cliente hasta que acierta o decide revelar.
      clueIndex = 0;
      $('#securityArea').classList.add('hidden');
      $('#guessArea').classList.remove('hidden');
      $('#playerGreeting').textContent = `${response.playerName}, el genio ya encontró tu asignación.`;
      renderRecipientOptions();
      showClue();
      $('#gameTitle').textContent = 'Adiviná quién te tocó';
      setMessage($('#gameMessage'), '');
    } catch (error) {
      setMessage($('#gameMessage'), error.message || 'Ocurrió un error.', 'error');
    } finally {
      button.disabled = false;
      button.innerHTML = 'Continuar <span aria-hidden="true">→</span>';
    }
  }

  function openDirectRecovery() {
    directRecoveryMode = true;
    $('#questionArea').classList.add('hidden');
    $('#identityGuessArea').classList.add('hidden');
    $('#securityArea').classList.add('hidden');
    $('#guessArea').classList.add('hidden');
    $('#revealArea').classList.add('hidden');
    $('#gamePrompt').classList.add('hidden');
    $('#directRecoveryArea').classList.remove('hidden');
    $('#gameTitle').textContent = 'Consultá tu asignación';
    $('#questionCounter').textContent = '';
    $('#directPlayerName').value = '';
    $('#directRecoveryWord').value = '';
    setMessage($('#gameMessage'), '');
    $('#directPlayerName').focus();
  }

  async function recoverDirectly() {
    const playerName = $('#directPlayerName').value.trim();
    const word = $('#directRecoveryWord').value.trim();
    if (!playerName) {
      setMessage($('#gameMessage'), 'Ingresá tu nombre tal como figura en el sorteo.', 'error');
      $('#directPlayerName').focus();
      return;
    }
    if (word.length < 4) {
      setMessage($('#gameMessage'), 'Ingresá tu palabra de seguridad (al menos 4 caracteres).', 'error');
      $('#directRecoveryWord').focus();
      return;
    }

    const button = $('#directRecoverySubmitButton');
    button.disabled = true;
    button.textContent = 'Consultando…';
    try {
      const response = await apiRequest(apiUrl, {
        action: 'recoverAssignment', playerName, recoveryWord: word
      });
      if (!response || !response.ok) throw new Error(response?.error || 'No se pudo recuperar tu asignación.');
      $('#directRecoveryArea').classList.add('hidden');
      revealRecipient(response.recipientName);
    } catch (error) {
      setMessage($('#gameMessage'), error.message || 'Ocurrió un error.', 'error');
    } finally {
      button.disabled = false;
      button.innerHTML = 'Ver mi asignación <span aria-hidden="true">→</span>';
    }
  }

  function renderRecipientOptions() {
    const container = $('#recipientOptions');
    container.replaceChildren();
    recipientOptions.forEach((person) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'recipient-option';
      button.textContent = person.name;
      button.addEventListener('click', () => submitRecipientGuess(person.id));
      container.appendChild(button);
    });
  }

  function showClue() {
    if (!currentClues.length) {
      $('#clueText').textContent = 'La persona que te tocó es parte de tu familia. ¡Probá suerte!';
    } else {
      const safeIndex = Math.min(clueIndex, currentClues.length - 1);
      $('#clueText').textContent = currentClues[safeIndex];
    }
    $('#clueNumber').textContent = String(clueIndex + 1);
  }

  async function submitRecipientGuess(guessedId) {
    const container = $('#recipientOptions');
    Array.from(container.querySelectorAll('button')).forEach(button => { button.disabled = true; });
    try {
      const response = await apiRequest(apiUrl, {
        action: 'guessRecipient', giverId: currentIdentity.id, recoveryWord, guessedId, clueIndex
      });
      if (!response || !response.ok) throw new Error(response?.error || 'No se pudo comprobar tu respuesta.');
      if (response.correct) {
        revealRecipient(response.recipientName);
      } else {
        if (response.nextClue) {
          clueIndex = response.nextClueIndex;
          showClue();
          setMessage($('#gameMessage'), '¡Todavía no! Te doy otra pista.', 'error');
        } else {
          setMessage($('#gameMessage'), 'No era esa persona. Podés probar con otra opción o revelar el resultado.', 'error');
        }
      }
    } catch (error) {
      setMessage($('#gameMessage'), error.message || 'Ocurrió un error.', 'error');
    } finally {
      Array.from(container.querySelectorAll('button')).forEach(button => { button.disabled = false; });
    }
  }

  async function giveUp() {
    const button = $('#giveUpButton');
    button.disabled = true;
    try {
      const response = await apiRequest(apiUrl, {
        action: 'revealAssignment', giverId: currentIdentity.id, recoveryWord
      });
      if (!response || !response.ok) throw new Error(response?.error || 'No se pudo recuperar tu asignación.');
      revealRecipient(response.recipientName);
    } catch (error) {
      setMessage($('#gameMessage'), error.message || 'Ocurrió un error.', 'error');
    } finally {
      button.disabled = false;
    }
  }

  function revealRecipient(name) {
    $('#questionArea').classList.add('hidden');
    $('#identityGuessArea').classList.add('hidden');
    $('#securityArea').classList.add('hidden');
    $('#directRecoveryArea').classList.add('hidden');
    $('#guessArea').classList.add('hidden');
    $('#gamePrompt').classList.add('hidden');
    $('#revealArea').classList.remove('hidden');
    $('#recipientName').textContent = name;
    $('#gameTitle').textContent = '¡Misión cumplida!';
    $('#restartGameButton').classList.remove('hidden');
    setMessage($('#gameMessage'), 'Asignación recuperada correctamente.', 'success');
  }

  function rejectIdentityGuess() {
    if (currentIdentity && !excludedIdentityIds.includes(currentIdentity.id)) {
      excludedIdentityIds.push(currentIdentity.id);
    }
    currentIdentity = null;
    requestIdentityStep();
  }

  function initOrganizerView() {
    organizerView.classList.remove('hidden');
    participantView.classList.add('hidden');
    for (let i = 0; i < DEFAULT_PARTICIPANTS; i += 1) makePersonRow();
    $('#addPersonButton').addEventListener('click', () => {
      if (peopleList.children.length < MAX_PARTICIPANTS) makePersonRow();
    });
    $('#createDrawButton').addEventListener('click', createDraw);
    $('#copyShareButton').addEventListener('click', () => copyText($('#shareUrl').value, $('#copyShareButton')));
    $('#checkDrawButton').addEventListener('click', () => checkDraw(true).catch(() => {}));
    $('#resetDrawButton').addEventListener('click', resetDraw);
  }

  function initParticipantView(endpoint) {
    organizerView.classList.add('hidden');
    participantView.classList.remove('hidden');
    try { apiUrl = normalizedUrl(endpoint, 'Enlace del sorteo'); }
    catch (error) {
      setMessage($('#gameMessage'), error.message, 'error');
      return;
    }

    $('#yesButton').addEventListener('click', () => answerIdentity(true));
    $('#noButton').addEventListener('click', () => answerIdentity(false));
    $('#identityYesButton').addEventListener('click', acceptIdentity);
    $('#identityNoButton').addEventListener('click', rejectIdentityGuess);
    $('#securityContinueButton').addEventListener('click', continueWithSecurityWord);
    $('#securityWord').addEventListener('keydown', event => {
      if (event.key === 'Enter') continueWithSecurityWord();
    });
    $('#giveUpButton').addEventListener('click', giveUp);
    $('#openDirectRecoveryButton').addEventListener('click', openDirectRecovery);
    $('#directRecoverySubmitButton').addEventListener('click', recoverDirectly);
    $('#directRecoveryBackButton').addEventListener('click', resetPlayerGame);
    $('#directPlayerName').addEventListener('keydown', event => {
      if (event.key === 'Enter') $('#directRecoveryWord').focus();
    });
    $('#directRecoveryWord').addEventListener('keydown', event => {
      if (event.key === 'Enter') recoverDirectly();
    });
    $('#restartGameButton').addEventListener('click', resetPlayerGame);
    resetPlayerGame();
  }

  function init() {
    const params = new URLSearchParams(window.location.search);
    const endpoint = params.get('api');
    if (endpoint) {
      initParticipantView(endpoint);
    } else {
      initOrganizerView();
    }
  }

  init();
})();
