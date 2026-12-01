const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8');
const sandbox = { console, Math, Number, Date };
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: 'Code.gs' });

const generateAssignment = sandbox.generateAssignment_;
const sanitizeParticipants = sandbox.sanitizeParticipants_;
const filterIdentityCandidates = sandbox.filterIdentityCandidates_;
const identityStep = sandbox.identityStep_;

function samplePeople() {
  return [
    { id: '1', name: 'Ana', group: 'A', traits: ['usa anteojos', 'no le gusta cocinar', 'tiene perro'], recipientId: '4' },
    { id: '2', name: 'Luis', group: 'A', traits: ['no usa anteojos', 'tiene gato', 'juega al fútbol'], recipientId: '3' },
    { id: '3', name: 'Marta', group: 'B', traits: ['tiene perro', 'le gusta cocinar', 'usa anteojos'], recipientId: '1' },
    { id: '4', name: 'Pedro', group: 'B', traits: ['no usa anteojos', 'tiene bicicleta', 'toca la guitarra'], recipientId: '2' }
  ];
}

test('genera sorteos válidos para 10 personas en dos grupos familiares', () => {
  const participants = Array.from({ length: 10 }, (_, index) => ({
    name: `Persona ${index + 1}`,
    group: index < 5 ? 'Familia A' : 'Familia B'
  }));

  for (let run = 0; run < 50; run += 1) {
    const assignment = generateAssignment(participants);
    assert.equal(assignment.length, participants.length);
    assert.equal(new Set(assignment).size, participants.length, 'cada receptor debe aparecer una sola vez');

    assignment.forEach((recipientIndex, giverIndex) => {
      assert.notEqual(recipientIndex, giverIndex, 'nadie puede asignarse a sí mismo');
      assert.notEqual(
        participants[giverIndex].group,
        participants[recipientIndex].group,
        'no puede haber asignaciones dentro del mismo grupo'
      );
    });
  }
});

test('detecta cuando no existe ninguna asignación válida', () => {
  const participants = [
    { name: 'Ana', group: 'Familia A' },
    { name: 'Luis', group: 'Familia A' },
    { name: 'Marta', group: 'Familia A' },
    { name: 'Pedro', group: 'Familia A' }
  ];
  assert.throws(() => generateAssignment(participants), /no existe un sorteo válido/i);
});

test('rechaza grupos familiares que hacen imposible un sorteo completo', () => {
  const participants = [
    ...Array.from({ length: 6 }, (_, index) => ({ name: `Familia A ${index + 1}`, group: 'Familia A' })),
    ...Array.from({ length: 4 }, (_, index) => ({ name: `Familia B ${index + 1}`, group: 'Familia B' }))
  ];
  assert.throws(
    () => sandbox.validateFamilyGroups_(participants),
    /ningún grupo puede superar 5 personas/i
  );
});

test('normaliza mayúsculas y acentos al comparar grupos familiares', () => {
  const participants = [
    { name: 'Ana', group: 'Familia Pérez' },
    { name: 'Luis', group: 'familia PEREZ' },
    { name: 'Marta', group: 'Familia Gómez' },
    { name: 'Pedro', group: 'FAMILIA GOMEZ' }
  ];
  const assignment = generateAssignment(participants);
  assignment.forEach((recipientIndex, giverIndex) => {
    const normalize = value => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    assert.notEqual(normalize(participants[giverIndex].group), normalize(participants[recipientIndex].group));
  });
});

test('admite tres o más grupos familiares sin repetir destinatarios', () => {
  const participants = [
    { name: 'Ana', group: 'A' },
    { name: 'Luis', group: 'A' },
    { name: 'Marta', group: 'B' },
    { name: 'Pedro', group: 'B' },
    { name: 'Eva', group: 'C' },
    { name: 'Juan', group: 'C' }
  ];
  const assignment = generateAssignment(participants);
  assert.equal(new Set(assignment).size, participants.length);
  assignment.forEach((recipientIndex, giverIndex) => {
    assert.notEqual(recipientIndex, giverIndex);
    assert.notEqual(participants[giverIndex].group, participants[recipientIndex].group);
  });
});

test('valida características de Akinator y nombres únicos', () => {
  const valid = [
    { name: 'Ana', group: 'A', traits: ['usa anteojos', 'tiene perro', 'le gusta el mate'] },
    { name: 'Luis', group: 'B', traits: ['usa barba', 'tiene gato', 'juega al fútbol'] }
  ];
  assert.equal(sanitizeParticipants(valid).length, 2);
  assert.throws(() => sanitizeParticipants([
    { name: 'Ana', group: 'A', traits: ['a', 'b'] },
    { name: 'Luis', group: 'B', traits: ['a', 'b', 'c'] }
  ]), /al menos 3 características/i);
  assert.throws(() => sanitizeParticipants([
    { name: 'Ana', group: 'A', traits: ['a', 'b', 'c'] },
    { name: 'ANA', group: 'B', traits: ['d', 'e', 'f'] }
  ]), /nombres repetidos/i);
});

test('filtra candidatos del Akinator respetando respuestas sí/no', () => {
  const people = samplePeople();
  const candidates = filterIdentityCandidates(people, {
    'usa anteojos': true,
    'le gusta cocinar': false
  }, []);
  assert.deepEqual(Array.from(candidates, person => person.name), ['Ana']);
});

test('el Akinator elige una pregunta que divide candidatos y luego identifica', () => {
  // Se inyecta la lista de personas en las funciones de lectura de Apps Script.
  sandbox.readPeople_ = () => samplePeople();
  sandbox.readConfig_ = () => ({ active: 'true' });
  const first = identityStep({ answers: {}, excludedIds: [] });
  assert.equal(first.ok, true);
  assert.equal(first.kind, 'question');
  assert.ok(first.traitKey);
  assert.ok(first.question);

  const answers = { [first.traitKey]: sandbox.knownFactValue_(samplePeople()[0], first.traitKey) === true };
  const next = identityStep({ answers, excludedIds: [] });
  assert.equal(next.ok, true);
  assert.ok(['question', 'guess'].includes(next.kind));
});


test('las preguntas se formulan en positivo y normalizan rasgos negativos', () => {
  const fact = sandbox.parseTraitFact_('no tiene hijos');
  assert.equal(fact.key, 'tiene hijos');
  assert.equal(fact.value, false);
  assert.equal(fact.question, '¿Tenés hijos?');

  const gender = sandbox.parseTraitFact_('es mujer');
  assert.equal(gender.key, 'genero_hombre');
  assert.equal(gender.value, false);
  assert.equal(gender.question, '¿Sos hombre?');
});

test('un rasgo ausente es desconocido y no equivale a No', () => {
  const people = [
    { id: 'm', name: 'Martin', traits: ['es hombre', 'tiene hijos', 'hace asados'] },
    { id: 'g', name: 'Guille', traits: ['es hombre', 'le gusta cocinar'] },
    { id: 'a', name: 'Agus', traits: ['es hombre', 'no tiene hijos', 'hace asados'] }
  ];
  const candidates = filterIdentityCandidates(people, {
    'tiene hijos': true,
    genero_hombre: true,
    'le gusta cocinar': false
  }, []);
  assert.deepEqual(Array.from(candidates, person => person.name), ['Martin']);
});

test('hacer asados no se confunde con cocinar en general', () => {
  const martin = { id: 'm', name: 'Martin', traits: ['es hombre', 'tiene hijos', 'hace asados'] };
  assert.equal(sandbox.knownFactValue_(martin, 'le gusta cocinar'), null);
  assert.equal(sandbox.knownFactValue_(martin, 'hace asados'), true);
  assert.equal(sandbox.questionForTrait_('hace asados'), '¿Hacés asados?');
});

test('recupera directamente la asignación con nombre y palabra válidos sin ejecutar Akinator', () => {
  const people = samplePeople();
  const salt = 'salt-ana';
  const secret = 'nieve-azul';
  const accessValues = [
    ['ID', 'Salt', 'Hash palabra de seguridad'],
    ['1', salt, `${salt}:${secret}`]
  ];
  const accessSheet = {
    getDataRange: () => ({ getValues: () => accessValues }),
    getRange: (row, column) => ({ getValue: () => accessValues[row - 1][column - 1] })
  };
  sandbox.readConfig_ = () => ({ active: 'true' });
  sandbox.readPeople_ = () => people;
  sandbox.SpreadsheetApp = {
    getActiveSpreadsheet: () => ({
      getSheetByName: name => name === 'Seguridad' ? accessSheet : null
    })
  };
  sandbox.hashToken_ = (word, suppliedSalt) => `${suppliedSalt}:${String(word).toLowerCase()}`;

  const result = sandbox.handleRequest_({
    action: 'recoverAssignment',
    playerName: 'ána',
    recoveryWord: secret
  });
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    ok: true,
    playerName: 'Ana',
    recipientName: 'Pedro'
  });
  assert.deepEqual(Object.keys(result).sort(), ['ok', 'playerName', 'recipientName']);
});

test('el acceso directo rechaza una palabra incorrecta y no devuelve la asignación', () => {
  const people = samplePeople();
  const salt = 'salt-ana';
  const accessValues = [
    ['ID', 'Salt', 'Hash palabra de seguridad'],
    ['1', salt, `${salt}:nieve-azul`]
  ];
  const accessSheet = {
    getDataRange: () => ({ getValues: () => accessValues }),
    getRange: (row, column) => ({ getValue: () => accessValues[row - 1][column - 1] })
  };
  sandbox.readConfig_ = () => ({ active: 'true' });
  sandbox.readPeople_ = () => people;
  sandbox.SpreadsheetApp = {
    getActiveSpreadsheet: () => ({ getSheetByName: name => name === 'Seguridad' ? accessSheet : null })
  };
  sandbox.hashToken_ = (word, suppliedSalt) => `${suppliedSalt}:${String(word).toLowerCase()}`;

  assert.throws(() => sandbox.handleRequest_({
    action: 'recoverAssignment', playerName: 'Ana', recoveryWord: 'palabra-equivocada'
  }), /no coincide/i);
});

test('el acceso directo requiere configurar primero una palabra de seguridad', () => {
  const people = samplePeople();
  const accessValues = [
    ['ID', 'Salt', 'Hash palabra de seguridad'],
    ['1', '', '']
  ];
  const accessSheet = {
    getDataRange: () => ({ getValues: () => accessValues }),
    getRange: (row, column) => ({ getValue: () => accessValues[row - 1][column - 1] })
  };
  sandbox.readConfig_ = () => ({ active: 'true' });
  sandbox.readPeople_ = () => people;
  sandbox.SpreadsheetApp = {
    getActiveSpreadsheet: () => ({ getSheetByName: name => name === 'Seguridad' ? accessSheet : null })
  };

  assert.throws(() => sandbox.handleRequest_({
    action: 'recoverAssignment', playerName: 'Ana', recoveryWord: 'nieve-azul'
  }), /primera vez/i);
});

test('los 10 perfiles confirmados tienen exactamente 12 características', () => {
  const profiles = sandbox.perfilesConfirmados_();
  assert.equal(Object.keys(profiles).length, 10);
  for (const [key, profile] of Object.entries(profiles)) {
    assert.equal(profile.traits.length, 12, `${key} debe tener 12 características`);
  }
});

test('las respuestas negativas se almacenan como falso y se preguntan en positivo', () => {
  const cases = [
    ['no tiene auto propio', '¿Tenés auto propio?'],
    ['no tiene mascotas', '¿Tenés mascotas?'],
    ['no tiene gatos', '¿Tenés gatos?'],
    ['no hace actividad fisica', '¿Hacés actividad física?'],
    ['no sale de joda', '¿Salís de joda?'],
    ['no le gusta sacar fotos', '¿Te gusta sacar fotos?'],
    ['no toma alcohol', '¿Tomás alcohol?'],
    ['no usa anteojos', '¿Usás anteojos?']
  ];
  for (const [trait, question] of cases) {
    const fact = sandbox.parseTraitFact_(trait);
    assert.equal(fact.value, false, trait);
    assert.equal(fact.question, question, trait);
  }
});

test('la característica de estudiar una carrera tiene una pregunta natural', () => {
  const fact = sandbox.parseTraitFact_('estudia una carrera');
  assert.equal(fact.question, '¿Estudiás una carrera?');
});

test('actualizarPerfilesConfirmados conserva IDs, grupos y asignaciones', () => {
  const profiles = sandbox.perfilesConfirmados_();
  const names = Object.values(profiles).map(profile => profile.name);
  const rows = [['ID', 'Nombre', 'Grupo familiar', 'Características', 'Recibe ID']];
  names.forEach((name, index) => {
    rows.push([
      `id-${index + 1}`,
      name === 'Nathi' ? 'Nahti' : name,
      `Familia ${index + 1}`,
      'perfil anterior',
      `recibe-${index + 1}`
    ]);
  });
  const sheet = {
    getDataRange: () => ({ getValues: () => rows }),
    getRange: (row, column) => ({
      setValue: value => { rows[row - 1][column - 1] = value; }
    })
  };
  sandbox.SpreadsheetApp = {
    getActiveSpreadsheet: () => ({ getSheetByName: name => name === 'Personas' ? sheet : null })
  };
  sandbox.Logger = { log: () => {} };

  sandbox.actualizarPerfilesConfirmados();

  assert.equal(rows.length, 11);
  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    const expected = Object.values(profiles).find(profile => profile.name === row[1]);
    assert.ok(expected, `debe quedar un nombre reconocido en la fila ${i + 1}`);
    assert.equal(row[0], `id-${i}`, 'el ID no debe cambiar');
    assert.equal(row[2], `Familia ${i}`, 'el grupo familiar no debe cambiar');
    assert.equal(row[3], expected.traits.join(' | '), 'se deben guardar los 12 rasgos');
    assert.equal(row[4], `recibe-${i}`, 'la asignación del sorteo no debe cambiar');
  }
});


test('deriva tener mascotas a partir de perro/gatos y mantiene las negaciones específicas', () => {
  const nathi = { traits: ['tiene gatos'] };
  const tizi = { traits: ['tiene perra', 'no tiene gatos'] };
  const debi = { traits: ['no tiene mascotas'] };
  assert.equal(sandbox.knownFactValue_(nathi, 'tiene mascotas'), true);
  assert.equal(sandbox.knownFactValue_(tizi, 'tiene mascotas'), true);
  assert.equal(sandbox.knownFactValue_(tizi, 'tiene gatos'), false);
  assert.equal(sandbox.knownFactValue_(debi, 'tiene mascotas'), false);
});

test('deriva tomar alcohol a partir de tomar vino', () => {
  assert.equal(sandbox.knownFactValue_({ traits: ['toma vino'] }, 'toma alcohol'), true);
  assert.equal(sandbox.knownFactValue_({ traits: ['no toma alcohol'] }, 'toma alcohol'), false);
  assert.equal(sandbox.knownFactValue_({ traits: ['no toma vino'] }, 'toma alcohol'), null);
});

test('el Akinator puede llegar a identificar a cada uno de los 10 perfiles completos', () => {
  const profiles = Object.values(sandbox.perfilesConfirmados_());
  const people = profiles.map((profile, index) => ({
    id: `person-${index + 1}`,
    name: profile.name,
    group: `Grupo ${index + 1}`,
    traits: profile.traits,
    recipientId: ''
  }));
  sandbox.readPeople_ = () => people;
  sandbox.readConfig_ = () => ({ active: 'true' });

  for (const target of people) {
    const answers = {};
    const excludedIds = [];
    let identified = false;

    for (let step = 0; step < 40; step += 1) {
      const result = sandbox.identityStep_({ answers, excludedIds });
      if (result.kind === 'question') {
        const known = sandbox.knownFactValue_(target, result.traitKey);
        // Si el perfil no conoce el dato, una respuesta cualquiera no debe
        // eliminar al participante objetivo.
        answers[result.traitKey] = known === null ? false : known;
      } else if (result.kind === 'guess') {
        if (result.person.id === target.id) {
          identified = true;
          break;
        }
        excludedIds.push(result.person.id);
      } else {
        break;
      }
    }
    assert.equal(identified, true, `${target.name} debe poder identificarse`);
  }
});
