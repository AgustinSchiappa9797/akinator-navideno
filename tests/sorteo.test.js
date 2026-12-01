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
    { id: '1', name: 'Ana', group: 'A', traits: ['usa anteojos', 'tiene perro', 'le gusta el mate'], recipientId: '4' },
    { id: '2', name: 'Luis', group: 'A', traits: ['usa barba', 'tiene gato', 'juega al fútbol'], recipientId: '3' },
    { id: '3', name: 'Marta', group: 'B', traits: ['tiene perro', 'le gusta cocinar', 'usa anteojos'], recipientId: '1' },
    { id: '4', name: 'Pedro', group: 'B', traits: ['tiene bicicleta', 'le gusta el mate', 'toca la guitarra'], recipientId: '2' }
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
  assert.ok(first.trait);

  const answers = { [first.trait]: samplePeople()[0].traits.includes(first.trait) };
  const next = identityStep({ answers, excludedIds: [] });
  assert.equal(next.ok, true);
  assert.ok(['question', 'guess'].includes(next.kind));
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
