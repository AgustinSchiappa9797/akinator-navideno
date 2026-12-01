/**
 * Akinator de Navidad — backend de Google Apps Script.
 *
 * Instalación resumida:
 * 1. Crear una hoja de cálculo privada y abrir Extensiones > Apps Script.
 * 2. Pegar este archivo completo en Code.gs y guardar.
 * 3. Ejecutar setup() una vez y copiar ADMIN_TOKEN desde el registro de ejecución.
 * 4. Implementar como aplicación web: ejecutar como propietario; acceso: cualquiera.
 *
 * REGLAS DEL JUEGO:
 * - Una persona no puede regalarse a sí misma.
 * - Una persona no puede regalar dentro de su propio grupo familiar.
 * - Cada participante recibe exactamente un regalo; cada destinatario aparece una vez.
 * - El sorteo se genera una sola vez y queda guardado hasta que el organizador lo reinicie.
 * - Akinator identifica mediante preguntas binarias sobre rasgos cotidianos no sensibles.
 *
 * El frontend usa POST de formulario dentro de un iframe y postMessage como
 * transporte. No requiere CORS. La hoja de cálculo debe permanecer privada.
 */

const SHEET_PEOPLE = 'Personas';
const SHEET_ACCESS = 'Seguridad';
const SHEET_CONFIG = 'Configuracion';
const MAX_PARTICIPANTS = 18;
const MIN_TRAITS = 3;
const MAX_TRAITS = 12;

function setup() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('Este proyecto debe estar vinculado a una hoja de cálculo.');

  ensureSheet_(spreadsheet, SHEET_PEOPLE, ['ID', 'Nombre', 'Grupo familiar', 'Características', 'Recibe ID']);
  ensureSheet_(spreadsheet, SHEET_ACCESS, ['ID', 'Salt', 'Hash palabra de seguridad']);
  ensureSheet_(spreadsheet, SHEET_CONFIG, ['Clave', 'Valor']);

  const properties = PropertiesService.getScriptProperties();
  let adminToken = properties.getProperty('ADMIN_TOKEN');
  if (!adminToken) {
    adminToken = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    properties.setProperty('ADMIN_TOKEN', adminToken);
  }
  Logger.log('Configuración lista. Guardá esta clave de administración en un lugar privado:');
  Logger.log('ADMIN_TOKEN=' + adminToken);
  Logger.log('No compartas la hoja de cálculo ni esta clave.');
}

function doGet() {
  return HtmlService.createHtmlOutput('API del Akinator de Navidad activa. Usá el enlace público de GitHub Pages para jugar.');
}

function doPost(e) {
  let payload = {};
  let result;
  try {
    const raw = e && e.parameter ? e.parameter.payload : '';
    if (!raw) throw new Error('No se recibió información.');
    payload = JSON.parse(raw);
    result = handleRequest_(payload);
  } catch (error) {
    result = { ok: false, error: safeErrorMessage_(error) };
  }

  const message = {
    channel: 'sorteo-navideno',
    nonce: payload && payload.nonce ? String(payload.nonce) : '',
    result: result
  };
  const serialized = JSON.stringify(message)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
  const html = '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
    '<script>window.top.postMessage(' + serialized + ', "*");</script></body></html>';
  return HtmlService.createHtmlOutput(html)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function handleRequest_(payload) {
  const action = String(payload.action || '');
  switch (action) {
    case 'createDraw':
      requireAdmin_(payload.adminToken);
      return createDraw_(payload);
    case 'adminSummary':
      requireAdmin_(payload.adminToken);
      return adminSummary_();
    case 'resetDraw':
      requireAdmin_(payload.adminToken);
      return resetDraw_();
    case 'identityStep':
      return identityStep_(payload);
    case 'authenticate':
      return authenticate_(payload);
    case 'recoverAssignment':
      return recoverAssignment_(payload);
    case 'guessRecipient':
      return guessRecipient_(payload);
    case 'revealAssignment':
      return revealAssignment_(payload);
    default:
      throw new Error('Acción no reconocida.');
  }
}

function createDraw_(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    ensureAllSheets_(spreadsheet);
    const config = readConfig_();
    if (config.active === 'true') {
      throw new Error('Ya existe un sorteo activo. Comprobá su estado o reinicialo antes de crear otro.');
    }

    const title = cleanText_(payload.title, 80) || 'Akinator de Navidad';
    const participants = sanitizeParticipants_(payload.participants);
    const assignment = generateAssignment_(participants);
    const ids = participants.map(function () { return Utilities.getUuid(); });
    const rows = [['ID', 'Nombre', 'Grupo familiar', 'Características', 'Recibe ID']];

    participants.forEach(function (person, index) {
      rows.push([
        ids[index],
        person.name,
        person.group,
        person.traits.join(' | '),
        ids[assignment[index]]
      ]);
    });

    const peopleSheet = spreadsheet.getSheetByName(SHEET_PEOPLE);
    peopleSheet.clearContents();
    peopleSheet.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
    peopleSheet.setFrozenRows(1);

    const accessRows = [['ID', 'Salt', 'Hash palabra de seguridad']];
    ids.forEach(function (id) { accessRows.push([id, '', '']); });
    const accessSheet = spreadsheet.getSheetByName(SHEET_ACCESS);
    accessSheet.clearContents();
    accessSheet.getRange(1, 1, accessRows.length, 3).setValues(accessRows);
    accessSheet.setFrozenRows(1);

    const createdAt = new Date().toISOString();
    writeConfig_({
      active: 'true',
      title: title,
      createdAt: createdAt,
      count: String(participants.length)
    });
    return { ok: true, title: title, count: participants.length, createdAt: formatDate_(createdAt) };
  } finally {
    lock.releaseLock();
  }
}

function adminSummary_() {
  const config = readConfig_();
  if (config.active !== 'true') throw new Error('Todavía no hay un sorteo activo.');
  const people = readPeople_();
  return {
    ok: true,
    summary: {
      title: config.title || 'Akinator de Navidad',
      count: people.length,
      createdAt: formatDate_(config.createdAt)
    }
  };
}

function resetDraw_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    ensureAllSheets_(spreadsheet);
    const people = spreadsheet.getSheetByName(SHEET_PEOPLE);
    const access = spreadsheet.getSheetByName(SHEET_ACCESS);
    people.clearContents();
    access.clearContents();
    people.getRange(1, 1, 1, 5).setValues([['ID', 'Nombre', 'Grupo familiar', 'Características', 'Recibe ID']]);
    access.getRange(1, 1, 1, 3).setValues([['ID', 'Salt', 'Hash palabra de seguridad']]);
    writeConfig_({ active: 'false', title: '', createdAt: '', count: '0' });
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Elige una pregunta que separe a los candidatos usando hechos conocidos.
 * MUY IMPORTANTE: que una característica no figure en la ficha significa
 * DESCONOCIDO, no significa "No". Solo se descarta a alguien cuando hay un
 * dato explícito que contradice la respuesta.
 */
function identityStep_(payload) {
  const people = readPeople_();
  if (!people.length || readConfig_().active !== 'true') throw new Error('Todavía no hay un sorteo activo.');

  const candidates = filterIdentityCandidates_(people, payload.answers, payload.excludedIds);
  if (!candidates.length) return { ok: true, kind: 'none' };
  if (candidates.length === 1) {
    return { ok: true, kind: 'guess', person: { id: candidates[0].id, name: candidates[0].name }, candidateCount: 1 };
  }

  const answers = normalizeIdentityAnswers_(payload.answers);
  const available = {};
  candidates.forEach(function (person) {
    person.traits.forEach(function (rawTrait) {
      const fact = parseTraitFact_(rawTrait);
      if (!answers.hasOwnProperty(fact.key) && !available[fact.key]) {
        available[fact.key] = { key: fact.key, question: fact.question };
      }
    });
  });

  let best = null;
  let bestScore = Number.MAX_SAFE_INTEGER;
  Object.keys(available).forEach(function (key) {
    let yesCount = 0;
    let noCount = 0;
    let unknownCount = 0;
    candidates.forEach(function (person) {
      const value = knownFactValue_(person, key);
      if (value === true) yesCount += 1;
      else if (value === false) noCount += 1;
      else unknownCount += 1;
    });

    // No preguntar algo si la base no conoce al menos un Sí y un No.
    if (yesCount === 0 || noCount === 0) return;

    // Preferimos divisiones equilibradas y penalizamos preguntas con demasiados desconocidos.
    const score = Math.abs(yesCount - noCount) + (unknownCount * 0.35);
    if (score < bestScore) {
      bestScore = score;
      best = available[key];
    }
  });

  if (best) {
    return {
      ok: true,
      kind: 'question',
      traitKey: best.key,
      question: best.question,
      candidateCount: candidates.length
    };
  }

  // Si los datos no permiten separar más, prueba candidatos de a uno.
  // Al responder "No", el frontend excluye solo esa sospecha y vuelve a consultar.
  return { ok: true, kind: 'guess', person: { id: candidates[0].id, name: candidates[0].name }, candidateCount: candidates.length };
}


/**
 * Valida la identidad por las respuestas del Akinator y, en la primera visita,
 * registra una palabra de recuperación. Solo se almacena su hash SHA-256.
 */
function authenticate_(payload) {
  if (readConfig_().active !== 'true') throw new Error('Este sorteo no está activo.');
  const giverId = String(payload.giverId || '');
  const people = readPeople_();
  const giver = people.find(function (person) { return person.id === giverId; });
  if (!giver) throw new Error('No encontré a la persona reconocida. Volvé a jugar al Akinator.');

  const candidates = filterIdentityCandidates_(people, payload.answers, payload.excludedIds);
  if (!candidates.some(function (person) { return person.id === giverId; })) {
    throw new Error('Las respuestas no coinciden con esa identidad. Volvé a intentarlo.');
  }

  const accessSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_ACCESS);
  const row = findAccessRow_(accessSheet, giverId);
  if (!row) throw new Error('No se encontró el registro de seguridad. Contactá a quien organizó el sorteo.');
  let salt = String(accessSheet.getRange(row, 2).getValue() || '');
  let storedHash = String(accessSheet.getRange(row, 3).getValue() || '');
  const word = cleanText_(payload.recoveryWord, 40);

  if (!storedHash) {
    if (!word) return { ok: true, needsSetup: true, playerName: giver.name };
    if (word.length < 4) throw new Error('La palabra de seguridad debe tener al menos 4 caracteres.');
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      salt = String(accessSheet.getRange(row, 2).getValue() || '');
      storedHash = String(accessSheet.getRange(row, 3).getValue() || '');
      if (!storedHash) {
        salt = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
        storedHash = hashToken_(word, salt);
        accessSheet.getRange(row, 2, 1, 2).setValues([[salt, storedHash]]);
      }
    } finally {
      lock.releaseLock();
    }
  }

  if (!word) return { ok: true, needsWord: true, playerName: giver.name };
  if (hashToken_(word, salt) !== storedHash) throw new Error('La palabra de seguridad no coincide. Revisá que esté bien escrita.');
  return gameData_(giver, people);
}

function gameData_(giver, people) {
  const recipient = people.find(function (person) { return person.id === giver.recipientId; });
  if (!recipient) throw new Error('No pude encontrar la asignación guardada. Contactá a quien organizó el sorteo.');
  return {
    ok: true,
    playerName: giver.name,
    options: people.filter(function (person) { return person.id !== giver.id; }).map(function (person) {
      return { id: person.id, name: person.name };
    }),
    clues: shuffle_(recipient.traits.slice()),
    clueCount: recipient.traits.length
  };
}

/**
 * Recupera directamente la asignación sin ejecutar el Akinator.
 * Requiere el nombre del participante y la palabra de seguridad ya registrada.
 * La API devuelve únicamente el destinatario de la persona autenticada.
 */
function recoverAssignment_(payload) {
  if (readConfig_().active !== 'true') throw new Error('Este sorteo no está activo.');

  const playerName = cleanText_(payload.playerName, 80);
  const word = cleanText_(payload.recoveryWord, 40);
  if (!playerName) throw new Error('Ingresá tu nombre tal como figura en el sorteo.');
  if (word.length < 4) throw new Error('Ingresá tu palabra de seguridad (al menos 4 caracteres).');

  const people = readPeople_();
  const giver = people.find(function (person) {
    return normalize_(person.name) === normalize_(playerName);
  });
  if (!giver) throw new Error('No encontré ese nombre en este sorteo. Revisá cómo está escrito.');

  const accessSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_ACCESS);
  const row = findAccessRow_(accessSheet, giver.id);
  if (!row) throw new Error('No se encontró tu registro de seguridad. Contactá a quien organizó el sorteo.');

  const salt = String(accessSheet.getRange(row, 2).getValue() || '');
  const storedHash = String(accessSheet.getRange(row, 3).getValue() || '');
  if (!storedHash) {
    throw new Error('Todavía no configuraste una palabra de seguridad. La primera vez necesitás identificarte con el Akinator y crearla.');
  }
  if (hashToken_(word, salt) !== storedHash) {
    throw new Error('La palabra de seguridad no coincide. Revisá que esté bien escrita.');
  }

  const recipient = people.find(function (person) { return person.id === giver.recipientId; });
  if (!recipient) throw new Error('No pude encontrar la asignación guardada. Contactá a quien organizó el sorteo.');
  return { ok: true, playerName: giver.name, recipientName: recipient.name };
}

function guessRecipient_(payload) {
  const giver = authenticateGiverWithWord_(payload);
  const people = readPeople_();
  const guessedId = String(payload.guessedId || '');
  const recipient = people.find(function (person) { return person.id === giver.recipientId; });
  if (!recipient) throw new Error('La asignación no está disponible.');
  if (guessedId === recipient.id) {
    return { ok: true, correct: true, recipientName: recipient.name };
  }

  const clueIndex = Math.max(0, Number(payload.clueIndex) || 0);
  const clues = shuffleStable_(recipient.traits);
  const nextClueIndex = clueIndex + 1;
  return {
    ok: true,
    correct: false,
    nextClue: nextClueIndex < clues.length,
    nextClueIndex: nextClueIndex,
    clueCount: clues.length
  };
}

function revealAssignment_(payload) {
  const giver = authenticateGiverWithWord_(payload);
  const people = readPeople_();
  const recipient = people.find(function (person) { return person.id === giver.recipientId; });
  if (!recipient) throw new Error('La asignación no está disponible.');
  return { ok: true, recipientName: recipient.name };
}

function authenticateGiverWithWord_(payload) {
  const giverId = String(payload.giverId || '');
  const word = cleanText_(payload.recoveryWord, 40);
  if (!giverId || word.length < 4) throw new Error('Volvé a identificarte e ingresá tu palabra de seguridad.');
  const accessSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_ACCESS);
  const row = findAccessRow_(accessSheet, giverId);
  if (!row) throw new Error('No se encontró tu registro de seguridad.');
  const salt = String(accessSheet.getRange(row, 2).getValue() || '');
  const storedHash = String(accessSheet.getRange(row, 3).getValue() || '');
  if (!storedHash || hashToken_(word, salt) !== storedHash) throw new Error('La palabra de seguridad no coincide.');
  const people = readPeople_();
  const giver = people.find(function (person) { return person.id === giverId; });
  if (!giver) throw new Error('No se encontró tu asignación.');
  return giver;
}

/**
 * Convierte una característica cargada en una afirmación positiva/negativa.
 * Ejemplos:
 * - "tiene hijos"   => key=tiene hijos, value=true
 * - "no tiene hijos"=> key=tiene hijos, value=false
 * - "es hombre" y "es mujer" comparten la pregunta "¿Sos hombre?"
 * - "es rubia" y "es morocho/morocha" comparten la pregunta del pelo rubio.
 */
function parseTraitFact_(rawTrait) {
  const original = cleanText_(rawTrait, 100);
  let text = normalize_(original);
  let negative = false;
  if (/^no\s+/.test(text)) {
    negative = true;
    text = text.replace(/^no\s+/, '').trim();
  }

  if (text === 'es hombre' || text === 'es mujer') {
    const isManFact = text === 'es hombre';
    return {
      key: 'genero_hombre',
      value: negative ? !isManFact : isManFact,
      question: '¿Sos hombre?'
    };
  }

  if (text === 'es rubia' || text === 'es rubio' || text === 'es morocho' || text === 'es morocha') {
    const isBlondFact = text === 'es rubia' || text === 'es rubio';
    return {
      key: 'cabello_rubio',
      value: negative ? !isBlondFact : isBlondFact,
      question: '¿Tenés el pelo rubio?'
    };
  }

  if (text === 'tiene perra' || text === 'tiene perro') {
    return {
      key: 'tiene perro',
      value: !negative,
      question: '¿Tenés perro?'
    };
  }

  return {
    key: text,
    value: !negative,
    question: questionForTrait_(text)
  };
}

function questionForTrait_(trait) {
  const t = normalize_(trait);
  const exactQuestions = {
    'tiene hijos': '¿Tenés hijos?',
    'hace actividad fisica': '¿Hacés actividad física?',
    'tiene gatos': '¿Tenés gatos?',
    'tiene mascotas': '¿Tenés mascotas?',
    'tiene auto propio': '¿Tenés auto propio?',
    'tiene plantas y le gusta cuidarlas': '¿Tenés plantas y te gusta cuidarlas?',
    'le gusta leer libros': '¿Te gusta leer libros?',
    'tiene tatuajes': '¿Tenés tatuajes?',
    'suele usar reloj': '¿Solés usar reloj?',
    'le gusta la playa': '¿Te gusta la playa?',
    'sale de joda': '¿Salís de joda?',
    'le gusta sacar fotos': '¿Te gusta sacar fotos?',
    'viaja mucho': '¿Viajás mucho?',
    'duerme poco': '¿Dormís poco?',
    'le gusta cocinar': '¿Te gusta cocinar?',
    'hace asados': '¿Hacés asados?',
    'come picante': '¿Comés picante?',
    'toma vino': '¿Tomás vino?',
    'siempre repite plato': '¿Sos de repetir el plato?',
    'le gusta jugar al burako': '¿Te gusta jugar al burako?',
    'tiene mas de 80 anos': '¿Tenés más de 80 años?',
    'toma mate todos los dias': '¿Tomás mate todos los días?',
    'suele organizar los encuentros familiares': '¿Solés organizar los encuentros familiares?',
    'le gusta andar en bicicleta': '¿Te gusta andar en bicicleta?',
    'le gusta tomar sol': '¿Te gusta tomar sol?',
    'toma alcohol': '¿Tomás alcohol?',
    'estudia una carrera': '¿Estudiás una carrera?',
    'usa anteojos': '¿Usás anteojos?',
    'ensena': '¿Trabajás enseñando?'
  };
  if (exactQuestions[t]) return exactQuestions[t];

  let match;
  if ((match = t.match(/^tiene (.+)$/))) return '¿Tenés ' + match[1] + '?';
  if ((match = t.match(/^es (.+)$/))) return '¿Sos ' + match[1] + '?';
  if ((match = t.match(/^hace (.+)$/))) return '¿Hacés ' + match[1] + '?';
  if ((match = t.match(/^le gusta (.+)$/))) return '¿Te gusta ' + match[1] + '?';
  if ((match = t.match(/^come (.+)$/))) return '¿Comés ' + match[1] + '?';
  if ((match = t.match(/^toma (.+)$/))) return '¿Tomás ' + match[1] + '?';
  if ((match = t.match(/^duerme (.+)$/))) return '¿Dormís ' + match[1] + '?';
  if ((match = t.match(/^sale (.+)$/))) return '¿Salís ' + match[1] + '?';
  if ((match = t.match(/^viaja (.+)$/))) return '¿Viajás ' + match[1] + '?';
  if ((match = t.match(/^usa (.+)$/))) return '¿Usás ' + match[1] + '?';
  if ((match = t.match(/^suele (.+)$/))) return '¿Solés ' + match[1] + '?';
  if ((match = t.match(/^estudia (.+)$/))) return '¿Estudiás ' + match[1] + '?';
  return '¿Esto te describe: ' + trait + '?';
}

/**
 * Devuelve true/false si la ficha conoce el dato; null si es desconocido o contradictorio.
 * Deriva algunas categorías generales de rasgos específicos sin alterar la tabla:
 * - tener perro/gato implica tener mascotas;
 * - tomar vino implica tomar alcohol.
 */
function knownFactValue_(person, requestedKey) {
  const derivedKeys = {
    'tiene mascotas': ['tiene perro', 'tiene gato', 'tiene gatos', 'tiene mascotas'],
    'toma alcohol': ['toma vino', 'toma alcohol']
  };
  const acceptedKeys = derivedKeys[requestedKey] || [requestedKey];
  let found = null;

  for (let i = 0; i < person.traits.length; i += 1) {
    const fact = parseTraitFact_(person.traits[i]);
    if (acceptedKeys.indexOf(fact.key) === -1) continue;
    // Para las categorías derivadas, una negación específica (por ejemplo,
    // "no tiene gatos") no significa que no tenga ninguna mascota.
    if (requestedKey === 'tiene mascotas' && fact.key !== 'tiene mascotas' && fact.value === false) continue;
    if (requestedKey === 'toma alcohol' && fact.key !== 'toma alcohol' && fact.value === false) continue;
    if (found !== null && found !== fact.value) return null;
    found = fact.value;
  }
  return found;
}

/**
 * Acepta las claves nuevas del frontend. También tolera sesiones antiguas que
 * enviaban el texto literal de la característica, invirtiendo correctamente
 * respuestas a frases negativas como "no tiene hijos".
 */
function normalizeIdentityAnswers_(answers) {
  const result = {};
  if (!answers || typeof answers !== 'object') return result;
  Object.keys(answers).forEach(function (rawKey) {
    const normalizedKey = normalize_(rawKey);
    const answer = Boolean(answers[rawKey]);
    if (normalizedKey === 'genero_hombre' || normalizedKey === 'cabello_rubio') {
      result[normalizedKey] = answer;
      return;
    }
    const fact = parseTraitFact_(rawKey);
    result[fact.key] = answer ? fact.value : !fact.value;
  });
  return result;
}

function filterIdentityCandidates_(people, answers, excludedIds) {
  const normalizedAnswers = normalizeIdentityAnswers_(answers);
  const excluded = Array.isArray(excludedIds) ? excludedIds.map(String) : [];
  return people.filter(function (person) {
    if (excluded.indexOf(person.id) !== -1) return false;
    for (const key in normalizedAnswers) {
      const knownValue = knownFactValue_(person, key);
      // Desconocido no equivale a No: el candidato permanece hasta tener datos.
      if (knownValue !== null && knownValue !== normalizedAnswers[key]) return false;
    }
    return true;
  });
}

function normalizeAnswerKeys_(answers) {
  const result = {};
  const normalized = normalizeIdentityAnswers_(answers);
  Object.keys(normalized).forEach(function (key) { result[key] = true; });
  return result;
}

function sanitizeParticipants_(input) {
  if (!Array.isArray(input)) throw new Error('La lista de participantes no es válida.');
  if (input.length < 2) throw new Error('Agregá al menos 2 participantes.');
  if (input.length > MAX_PARTICIPANTS) throw new Error('El máximo permitido es ' + MAX_PARTICIPANTS + ' participantes.');

  const seenNames = {};
  const participants = input.map(function (item, index) {
    const name = cleanText_(item && item.name, 80);
    const group = cleanText_(item && item.group, 60);
    if (!name) throw new Error('Falta el nombre de la persona ' + (index + 1) + '.');
    if (!group) throw new Error('Falta el grupo familiar de ' + name + '.');
    const key = normalize_(name);
    if (seenNames[key]) throw new Error('Hay nombres repetidos. Diferenciá a las personas: ' + name + '.');
    seenNames[key] = true;

    const rawTraits = Array.isArray(item && item.traits) ? item.traits : [];
    const traits = [];
    const seenTraits = {};
    rawTraits.forEach(function (trait) {
      const clean = cleanText_(trait, 100);
      const normalized = normalize_(clean);
      if (clean && !seenTraits[normalized]) {
        traits.push(clean);
        seenTraits[normalized] = true;
      }
    });
    if (traits.length < MIN_TRAITS) throw new Error(name + ': cargá al menos ' + MIN_TRAITS + ' características.');
    if (traits.length > MAX_TRAITS) throw new Error(name + ': usá como máximo ' + MAX_TRAITS + ' características.');
    return { name: name, group: group, traits: traits };
  });

  validateFamilyGroups_(participants);
  return participants;
}

/**
 * Con la única restricción de no asignar dentro del mismo grupo, una solución
 * existe si ningún grupo supera la mitad de los participantes. Por ejemplo,
 * con 10 personas el grupo más grande puede tener como máximo 5.
 */
function validateFamilyGroups_(participants) {
  const counts = {};
  const labels = {};
  participants.forEach(function (person) {
    const key = normalize_(person.group);
    counts[key] = (counts[key] || 0) + 1;
    labels[key] = person.group;
  });

  let largestKey = '';
  Object.keys(counts).forEach(function (key) {
    if (!largestKey || counts[key] > counts[largestKey]) largestKey = key;
  });

  const maxAllowed = Math.floor(participants.length / 2);
  if (largestKey && counts[largestKey] > maxAllowed) {
    throw new Error(
      'El grupo "' + labels[largestKey] + '" tiene ' + counts[largestKey] +
      ' de ' + participants.length + ' participantes. Con la regla de no asignar ' +
      'dentro del mismo grupo, ningún grupo puede superar ' + maxAllowed +
      ' personas. Revisá cómo agrupaste a la familia.'
    );
  }
}

/**
 * Selecciona uniformemente entre todas las asignaciones válidas.
 * Nadie se asigna a sí mismo, nadie recibe dentro de su propio grupo,
 * y cada destinatario aparece exactamente una vez.
 */
function generateAssignment_(participants) {
  const n = participants.length;
  if (n < 2 || n > MAX_PARTICIPANTS) throw new Error('Cantidad de participantes no válida.');
  const groups = participants.map(function (person) { return normalize_(person.group); });
  const memo = Object.create(null);

  function candidates_(giverIndex, usedMask) {
    const candidates = [];
    for (let recipientIndex = 0; recipientIndex < n; recipientIndex += 1) {
      const bit = 1 << recipientIndex;
      if ((usedMask & bit) !== 0) continue;
      if (giverIndex === recipientIndex) continue;
      if (groups[giverIndex] === groups[recipientIndex]) continue;
      candidates.push(recipientIndex);
    }
    return candidates;
  }

  function countWays_(giverIndex, usedMask) {
    if (giverIndex === n) return 1;
    const memoKey = giverIndex + ':' + usedMask;
    if (Object.prototype.hasOwnProperty.call(memo, memoKey)) return memo[memoKey];
    let total = 0;
    const options = candidates_(giverIndex, usedMask);
    for (let i = 0; i < options.length; i += 1) {
      total += countWays_(giverIndex + 1, usedMask | (1 << options[i]));
    }
    memo[memoKey] = total;
    return total;
  }

  const totalWays = countWays_(0, 0);
  if (totalWays === 0) {
    throw new Error('Con estos grupos no existe un sorteo válido. Revisá los grupos familiares: todos deben poder asignar y recibir fuera de su grupo.');
  }

  const assignment = [];
  let usedMask = 0;
  for (let giverIndex = 0; giverIndex < n; giverIndex += 1) {
    const options = candidates_(giverIndex, usedMask).map(function (recipientIndex) {
      return {
        recipientIndex: recipientIndex,
        ways: countWays_(giverIndex + 1, usedMask | (1 << recipientIndex))
      };
    }).filter(function (option) { return option.ways > 0; });

    const total = options.reduce(function (sum, option) { return sum + option.ways; }, 0);
    let ticket = Math.random() * total;
    let chosen = options[options.length - 1];
    for (let i = 0; i < options.length; i += 1) {
      ticket -= options[i].ways;
      if (ticket < 0) {
        chosen = options[i];
        break;
      }
    }
    assignment.push(chosen.recipientIndex);
    usedMask |= (1 << chosen.recipientIndex);
  }
  return assignment;
}

function readPeople_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PEOPLE);
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  const people = [];
  for (let i = 1; i < values.length; i += 1) {
    if (!values[i][0]) continue;
    people.push({
      id: String(values[i][0]),
      name: String(values[i][1]),
      group: String(values[i][2]),
      traits: String(values[i][3] || '').split(' | ').filter(Boolean),
      recipientId: String(values[i][4])
    });
  }
  return people;
}

function findAccessRow_(sheet, id) {
  if (!sheet) return 0;
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i += 1) {
    if (String(values[i][0]) === String(id)) return i + 1;
  }
  return 0;
}

function ensureAllSheets_(spreadsheet) {
  ensureSheet_(spreadsheet, SHEET_PEOPLE, ['ID', 'Nombre', 'Grupo familiar', 'Características', 'Recibe ID']);
  ensureSheet_(spreadsheet, SHEET_ACCESS, ['ID', 'Salt', 'Hash palabra de seguridad']);
  ensureSheet_(spreadsheet, SHEET_CONFIG, ['Clave', 'Valor']);
}

function ensureSheet_(spreadsheet, name, headers) {
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet) sheet = spreadsheet.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readConfig_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_CONFIG);
  if (!sheet) return {};
  const values = sheet.getDataRange().getValues();
  const config = {};
  for (let i = 1; i < values.length; i += 1) {
    if (values[i][0]) config[String(values[i][0])] = String(values[i][1] || '');
  }
  return config;
}

function writeConfig_(config) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_CONFIG);
  const rows = [['Clave', 'Valor']];
  Object.keys(config).forEach(function (key) { rows.push([key, String(config[key])]); });
  sheet.clearContents();
  sheet.getRange(1, 1, rows.length, 2).setValues(rows);
  sheet.setFrozenRows(1);
}

function requireAdmin_(token) {
  const expected = PropertiesService.getScriptProperties().getProperty('ADMIN_TOKEN');
  if (!expected || String(token || '') !== expected) throw new Error('Clave de administración incorrecta.');
}

function hashToken_(token, salt) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(salt || '') + '::' + String(token).toLowerCase(),
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(digest).replace(/=+$/g, '');
}

function cleanText_(value, maxLength) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLength);
}

function normalize_(value) {
  return String(value == null ? '' : value)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function formatDate_(value) {
  if (!value) return 'fecha no disponible';
  const date = new Date(value);
  if (isNaN(date.getTime())) return String(value);
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm');
}

function shuffle_(items) {
  const output = items.slice();
  for (let i = output.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = output[i];
    output[i] = output[j];
    output[j] = temp;
  }
  return output;
}

// Mantiene el orden de las pistas estable dentro de una partida.
function shuffleStable_(items) {
  return items;
}

/**
 * Padrón confirmado de los 10 participantes.
 * Cada persona tiene 12 hechos conocidos. Los rasgos negativos se escriben
 * como "no ..."; el Akinator los convierte en preguntas positivas de Sí/No.
 */
function perfilesConfirmados_() {
  return {
    'agus': {
      name: 'Agus', traits: ['es hombre', 'hace actividad fisica', 'tiene gatos', 'no tiene hijos', 'hace asados', 'come picante', 'toma vino', 'siempre repite plato', 'duerme poco', 'le gusta leer libros', 'tiene tatuajes', 'suele usar reloj']
    },
    'nathi': {
      name: 'Nathi', traits: ['es mujer', 'hace actividad fisica', 'tiene gatos', 'no tiene hijos', 'tiene plantas y le gusta cuidarlas', 'le gusta leer libros', 'tiene tatuajes', 'suele usar reloj', 'no tiene auto propio', 'le gusta la playa', 'no sale de joda', 'no le gusta sacar fotos']
    },
    'debi': {
      name: 'Debi', traits: ['es mujer', 'tiene auto propio', 'viaja mucho', 'es rubia', 'le gusta sacar fotos', 'duerme poco', 'tiene hijos', 'no tiene mascotas', 'no hace actividad fisica', 'no toma mate todos los dias', 'le gusta cocinar', 'no le gusta la playa']
    },
    'pilu': {
      name: 'Pilu', traits: ['es mujer', 'hace actividad fisica', 'sale de joda', 'enseña', 'no tiene hijos', 'toma vino', 'le gusta sacar fotos', 'le gusta leer libros', 'tiene tatuajes', 'suele usar reloj', 'no tiene auto propio', 'no tiene mascotas']
    },
    'lina': {
      name: 'Lina', traits: ['es mujer', 'le gusta cocinar', 'es rubia', 'le gusta jugar al burako', 'tiene mas de 80 años', 'toma mate todos los dias', 'toma vino', 'duerme poco', 'suele organizar los encuentros familiares', 'tiene plantas y le gusta cuidarlas', 'tiene hijos', 'no tiene mascotas']
    },
    'guille': {
      name: 'Guille', traits: ['es hombre', 'tiene auto propio', 'le gusta cocinar', 'es morocho', 'le gusta jugar al burako', 'hace asados', 'come picante', 'toma vino', 'siempre repite plato', 'suele organizar los encuentros familiares', 'le gusta leer libros', 'suele usar reloj']
    },
    'martin': {
      name: 'Martin', traits: ['es hombre', 'tiene hijos', 'hace actividad fisica', 'tiene perra', 'tiene auto propio', 'le gusta la playa', 'es morocho', 'hace asados', 'come picante', 'toma vino', 'siempre repite plato', 'le gusta andar en bicicleta']
    },
    'caro': {
      name: 'Caro', traits: ['es mujer', 'hace actividad fisica', 'tiene perra', 'le gusta la playa', 'enseña', 'es morocha', 'le gusta andar en bicicleta', 'tiene hijos', 'no tiene auto propio', 'no tiene gatos', 'le gusta tomar sol', 'no toma alcohol']
    },
    'tizi': {
      name: 'Tizi', traits: ['es mujer', 'hace actividad fisica', 'tiene perra', 'le gusta la playa', 'sale de joda', 'enseña', 'no tiene hijos', 'no tiene auto propio', 'no tiene gatos', 'le gusta sacar fotos', 'estudia una carrera', 'tiene tatuajes']
    },
    'juani': {
      name: 'Juani', traits: ['es mujer', 'hace actividad fisica', 'tiene perra', 'le gusta la playa', 'sale de joda', 'no tiene hijos', 'le gusta jugar al burako', 'no tiene auto propio', 'no tiene gatos', 'le gusta sacar fotos', 'es menor de edad', 'no usa anteojos']
    }
  };
}

/**
 * Actualiza SOLO el nombre visible y la columna Características de Personas.
 * Conserva IDs, grupos familiares y Recibe ID: NO vuelve a sortear.
 * Verifica antes que estén los 10 nombres, una sola vez cada uno, con 12 rasgos.
 * Ejecutar manualmente una sola vez para aplicar las respuestas confirmadas.
 */
function actualizarPerfilesConfirmados() {
  const profiles = perfilesConfirmados_();
  const aliases = { nahti: 'nathi' };
  Object.keys(profiles).forEach(function (key) {
    if (profiles[key].traits.length !== 12) {
      throw new Error('El perfil de ' + profiles[key].name + ' no tiene exactamente 12 características.');
    }
  });

  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PEOPLE);
  if (!sheet) throw new Error('No existe la pestaña Personas.');
  const values = sheet.getDataRange().getValues();
  const rowsByProfile = {};

  for (let row = 1; row < values.length; row += 1) {
    const rawName = normalize_(values[row][1]);
    const key = aliases[rawName] || rawName;
    if (!profiles[key]) continue;
    if (!rowsByProfile[key]) rowsByProfile[key] = [];
    rowsByProfile[key].push(row + 1);
  }

  const missing = [];
  const duplicates = [];
  Object.keys(profiles).forEach(function (key) {
    const rows = rowsByProfile[key] || [];
    if (rows.length === 0) missing.push(profiles[key].name);
    if (rows.length > 1) duplicates.push(profiles[key].name);
  });
  if (missing.length || duplicates.length) {
    const details = [];
    if (missing.length) details.push('No encontrados: ' + missing.join(', '));
    if (duplicates.length) details.push('Duplicados: ' + duplicates.join(', '));
    throw new Error('No se actualizó ninguna fila. ' + details.join('. '));
  }

  const updated = [];
  Object.keys(profiles).forEach(function (key) {
    const profile = profiles[key];
    const row = rowsByProfile[key][0];
    // Columna B: nombre visible. Columna D: características.
    // Columnas A (ID), C (grupo) y E (Recibe ID) quedan intactas.
    sheet.getRange(row, 2).setValue(profile.name);
    sheet.getRange(row, 4).setValue(profile.traits.join(' | '));
    updated.push(profile.name + ' (' + profile.traits.length + ' datos)');
  });

  Logger.log('Perfiles actualizados sin modificar IDs, grupos ni asignaciones: ' + updated.join(', '));
  Logger.log('Se actualizaron ' + updated.length + ' perfiles con exactamente 12 características cada uno.');
  Logger.log('No se ejecutó un nuevo sorteo. La columna Recibe ID quedó intacta.');
}
function resetRecoveryWord(name) {
  const target = normalize_(name);
  const person = readPeople_().find(function (item) { return normalize_(item.name) === target; });
  if (!person) throw new Error('No se encontró a esa persona en el sorteo actual.');
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_ACCESS);
  const row = findAccessRow_(sheet, person.id);
  if (!row) throw new Error('No se encontró su registro de seguridad.');
  sheet.getRange(row, 2, 1, 2).clearContent();
  Logger.log('Palabra de seguridad reiniciada para ' + person.name + '.');
}

function safeErrorMessage_(error) {
  const message = error && error.message ? String(error.message) : 'Ocurrió un error inesperado.';
  return message.slice(0, 400);
}
