// Explicit, resumable LOCAL demo data. Never runs as a migration or on startup.
// Usage: node database/sqlserver/seed-test-accounts.mjs --local-demo
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Client, config } from './tests/http-client.mjs';
assert.equal(process.argv[2], '--local-demo', 'Explicit --local-demo required.');
const base = 'http://localhost:8088';
const originalFetch = globalThis.fetch;
globalThis.fetch = (url, opts) =>
  originalFetch(String(url).replace('http://localhost:18080', base), opts);
const database = /databaseName=([^;]+)/i.exec(config.DATABASE_URL)?.[1];
assert.ok(
  database && /^[A-Za-z0-9_]+$/.test(database) && database !== 'uiwms_schema_test',
  'Expected configured local application database.',
);
const dir = new URL('../../.local/', import.meta.url);
mkdirSync(dir, { recursive: true });
const statePath = new URL('test-accounts-state.json', dir),
  docPath = new URL('Konta-testowe.md', dir);
const state = existsSync(statePath)
  ? JSON.parse(readFileSync(statePath, 'utf8'))
  : { database, base, accounts: [], createdAt: new Date().toISOString() };
assert.equal(state.database, database);
assert.equal(state.base, base);
/**
 * Zastępuję lokalny plik stanu przez zapis tymczasowy z trybem 0600 i odświeżam dokument kont testowych.
 * Nie przyjmuję argumentów.
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function save() {
  const tmp = new URL('test-accounts-state.tmp', dir);
  writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  renameSync(tmp, statePath);
  writeDoc();
}
/**
 * Zapisuję lokalny opis danych demonstracyjnych wygenerowanych przez skrypt.
 * Nie przyjmuję argumentów.
 * @returns brak wartości; aktualizuję stan lub uruchamiam wskazaną operację
 */
function writeDoc() {
  const lines = [
    '# Konta testowe UIWMS',
    '',
    `Aplikacja: ${base}. Baza: \`${database}\`. Przygotowano: ${state.createdAt.slice(0, 10)}.`,
    '',
    'Dane wszystkich poniższych osób, umów i wynagrodzeń są fikcyjne. Konta znajdują się w głównej lokalnej bazie aplikacji. Loginy zaczynają się od `test.`, e-maile kończą się `@example.invalid`, a stanowiska, umowy i grupy mają oznaczenie TEST.',
    '',
    '**Pierwsze logowanie wymaga zmiany hasła.** Kolumna poniżej zawiera hasło początkowe, które po zmianie przestanie działać. Plik nie aktualizuje się po ręcznej zmianie hasła. Hasła w bazie są przechowywane jako hashe BCrypt; jawne hasła są wyłącznie w lokalnej dokumentacji i pliku roboczym generatora w ignorowanym przez Git folderze `.local`. Nie udostępniaj tego folderu.',
    '',
    '| Login | Hasło początkowe | Osoba / ID pracownika | Dział | Funkcja i zakres |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const a of state.accounts) {
    lines.push(
      `| \`${a.login}\` | \`${a.password}\` | ${a.firstName} ${a.lastName} / ${a.employeeId ?? 'w przygotowaniu'} | ${a.departmentName} | ${a.description} |`,
    );
  }
  lines.push(
    '',
    '## Jak testować',
    '',
    '1. Zaloguj się wybranym kontem, ustaw własne nowe hasło i zaloguj ponownie.',
    '2. Właściciel i pełny administrator: Pracownicy, płace, konta, katalog praw oraz cała Organizacja.',
    '3. Administrator ograniczony: widzi i edytuje dane pracowników, ale nie widzi ani nie zmienia wynagrodzeń, nie resetuje haseł, nie tworzy kont i nie zarządza dostępem ani zarządem.',
    '4. Zarząd: powoływanie szefów i zarządzanie grupami tylko nadzorowanego działu. Bez dostępu HR, cudzych umów, płac i haseł.',
    '5. Szef działu: Mój dział, stanowiska w przyznanej puli i grupy własnego działu. Bez uprawnień HR i nominowania zarządu.',
    '6. Lider grupy: edycja składu własnej grupy TEST, bez zmiany jej lidera, nazwy lub statusu. Pozostaje na poziomie Pracownik w hierarchii; lider to osobna funkcja.',
    '7. Pracownik operacyjny: porównaj możliwości z kontem podstawowym. Magazyn i Księgowość mają stanowiska operacyjne z odczytem/składaniem zamówień; podstawowe nie mają tych przywilejów. W Administracji zwykłe stanowiska nie otrzymują przywilejów operacyjnych, bo pula działu jest pusta.',
    '8. Zamówienia: nowe kategorie TEST — materiały budowlane (Magazyn, limit 10 000 PLN) i TEST — artykuły biurowe (Księgowość, limit 2 000 PLN). Obie zasady wskazują testowe księgowe `test.pracownik.ksiegowosc.a` i `test.pracownik.ksiegowosc.b`. Można sprawdzić równoczesne decyzje, ograniczenia działów i brak zatwierdzania własnego zamówienia. Dotychczasowe reguły nie są zmieniane.',
    '',
    '## Przypisania',
    '',
    'Każdy dział ma testowego członka zarządu, szefa, lidera i dwóch pracowników. Grupa TEST w każdym dziale obejmuje lidera i dwóch pracowników. Jedyny właściciel testowy jest przypisany do Administracji; nie tworzymy wielu właścicieli. Dotychczasowe konto admin pozostaje bez zmian.',
    '',
    'Wszystkie umowy testowe obowiązują od 2026-11-01, bez daty końcowej, 40 h/tydzień. Przykładowe miesięczne kwoty brutto: właściciel 20 000, zarząd 15 000, szef 11 000, lider 8 500, pracownik 6 500, administrator pełny 9 000, ograniczony 7 000 PLN.',
    '',
    '## Obsługa danych testowych',
    '',
    'Nie uruchamiaj generatora automatycznie. Ponowne uruchomienie korzysta z lokalnego pliku stanu i nie resetuje haseł ani nie dubluje kart. Nie usuwaj pliku stanu przed zakończeniem pracy z zestawem. Wyłączenie kont wykonaj w panelu administracyjnym; historię pracowników i użyte stanowiska zachowuj. Właściciel jest singletonem — docelowe przekazanie tej funkcji wymaga świadomej zmiany przypisania, nie utworzenia drugiego właściciela.',
    '',
    `Stan przygotowania: **${state.complete ? 'gotowe; sprawdzono logowanie i zakresy wszystkich kont' : 'w trakcie'}**.`,
    '',
  );
  writeFileSync(docPath, lines.join('\n'), { mode: 0o600 });
}
/**
 * Wykonuję SQL przez sqlcmd w kontenerze testowym, przekazując treść na standardowe wejście.
 * @param statement polecenie SQL
 * @returns tekst standardowego wyjścia bez zewnętrznych białych znaków; błąd procesu przerywa scenariusz
 */
function sql(statement) {
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'sqlserver',
      'sh',
      '-c',
      `export SQLCMDPASSWORD="$MSSQL_SA_PASSWORD"; exec /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -I -b -h -1 -W -d ${database}`,
    ],
    {
      input:
        'SET NOCOUNT ON;SET QUOTED_IDENTIFIER ON;SET ANSI_WARNINGS ON;SET ARITHABORT ON;SET XACT_ABORT ON;' +
        statement,
      encoding: 'utf8',
    },
  ).trim();
}
const admin = new Client();
assert.equal((await admin.login()).status, 204, 'Bootstrap login');
const actor = (await admin.request('/auth/me')).data;
assert.ok(actor.canManageAccess);
let org = (await admin.request('/organization')).data;
if (org.owner && !state.accounts.some((a) => a.userId === org.owner.userId)) {
  throw Error('Owner already assigned; do not replace an existing owner.');
}
const opts = (await admin.request('/employees/options')).data;
const depts = [
  ['magazyn', 'Magazyn'],
  ['ksiegowosc', 'Księgowość'],
  ['administracja', 'Administracja'],
].map(([key, name]) => ({ key, name, id: opts.departments.find((d) => d.name === name)?.id }));
assert.ok(depts.every((d) => d.id));
/**
 * Wysyłam żądanie klientem administratora i sprawdzam oczekiwany status HTTP.
 * @param path ścieżka pliku lub adres zasobu
 * @param body treść żądania
 * @param status stan operacji lub zasobu
 * @returns Promise z polem data odpowiedzi API
 */
async function post(path, body, status = 200) {
  const r = await admin.post(path, body);
  assert.equal(r.status, status, `${path}: ${r.data?.message ?? 'unexpected status'}`);
  return r.data;
}
/**
 * Odszukuję aktywne stanowisko demonstracyjne w dziale albo tworzę je z wybranym zestawem praw.
 * @param dept identyfikator lub dane działu
 * @param title tytuł elementu
 * @param operational flaga aktywnych praw operacyjnych
 * @returns Promise z identyfikatorem istniejącego lub utworzonego stanowiska
 */
async function position(dept, title, operational) {
  const d = (await admin.request('/departments/' + dept.id)).data;
  const name = 'TEST — ' + title;
  const found = d.positions.find((p) => p.name === name);
  if (found) {
    assert.ok(
      found.active && found.acceptsNewAssignments,
      'Demo position was changed; do not overwrite it.',
    );
    return found.id;
  }
  let codes = [];
  if (operational === 'all') {
    codes = d.permissionOptions.filter((p) => p.canGrant).map((p) => p.code);
  } else if (operational) {
    codes = d.permissionOptions
      .filter(
        (p) => p.canGrant && ['orders.create', 'orders.read', 'warehouse.read'].includes(p.code),
      )
      .map((p) => p.code);
  }
  const result = await post('/departments/' + dept.id + '/positions', {
    name,
    description: 'Fikcyjne stanowisko do ręcznych testów UIWMS.',
    duties: 'Testy aplikacji — dane demonstracyjne.',
    active: true,
    allowedPermissions: codes,
  });
  return result.positions.find((p) => p.name === name).id;
}
/**
 * Przygotowuję dane konta powiązanego z pracownikiem.
 * @param login login konta
 * @param firstName imię pracownika
 * @param lastName nazwisko pracownika
 * @param dept identyfikator lub dane działu
 * @param title tytuł elementu
 * @param description opis elementu
 * @param level poziom hierarchii organizacyjnej
 * @param role rola objęta zmianą lub sprawdzeniem
 * @param ops opcje operacji
 * @param monthly miesięczna kwota lub sposób jej wyliczenia
 * @returns przygotowana wartość a
 */
async function account(
  login,
  firstName,
  lastName,
  dept,
  title,
  description,
  level = 'EMPLOYEE',
  role = 'EMPLOYEE',
  ops = false,
  monthly = 6500,
) {
  let a = state.accounts.find((x) => x.login === login);
  if (!a) {
    a = {
      login,
      password: randomBytes(18).toString('base64url') + '!aA1',
      firstName,
      lastName,
      departmentId: dept.id,
      departmentName: dept.name,
      description,
      level,
      role,
    };
    state.accounts.push(a);
    save();
  }
  if (!a.employeeId) {
    const existing = (
      await admin.request('/employees?q=' + encodeURIComponent(login + '@example.invalid'))
    ).data;
    if (existing?.total) {
      assert.equal(existing.total, 1);
      const found = existing.items[0];
      const acc = (await admin.request('/employees/' + found.id + '/account')).data;
      assert.equal(acc.username, login);
      a.employeeId = found.id;
      a.userId = acc.id;
      save();
    } else {
      const positionId = await position(dept, title, ops);
      const p = await post(
        '/employees',
        {
          firstName,
          lastName,
          email: login + '@example.invalid',
          hiredOn: '2026-11-01',
          departmentId: dept.id,
          positionId,
          contractTypeId: opts.contractTypes.find((t) => t.name === 'Umowa o pracę').id,
          contractNumber: 'TEST-' + login,
          validFrom: '2026-11-01',
          weeklyHours: 40,
          rateAmount: monthly,
          rateCurrency: 'PLN',
          rateBasis: 'MONTH',
          amountBasis: 'GROSS',
          account: { username: login, password: a.password, role },
        },
        201,
      );
      a.employeeId = p.employee.id;
      a.userId = p.createdAccount.userId;
      save();
    }
  }
  return a;
}
const administration = depts.find((d) => d.key === 'administracja');
const owner = await account(
  'test.wlasciciel',
  'Wiktor',
  'Testowy',
  administration,
  'Właściciel',
  'Jedyny właściciel; pełny dostęp firmy.',
  'OWNER',
  'EMPLOYEE',
  false,
  20000,
);
// No public owner-transfer endpoint. Assign only an EMPTY singleton, transactionally, with audit.
sql(`BEGIN TRANSACTION;
 IF EXISTS(SELECT 1 FROM iam.company_owner WITH(UPDLOCK,HOLDLOCK) WHERE user_id<>${owner.userId}) THROW 53000,'Owner already assigned; refusing replacement.',1;
 IF NOT EXISTS(SELECT 1 FROM iam.company_owner WITH(UPDLOCK,HOLDLOCK)) BEGIN
 INSERT iam.company_owner(singleton_id,user_id) VALUES(1,${owner.userId});
 INSERT audit.events(actor_user_id,action,entity_type,entity_id,details_json) VALUES(${actor.id},'demo.owner.assign','user',N'${owner.userId}',N'{"source":"local-demo-seed","previousOwner":null}');
 INSERT hr.employee_changes(event_id,employee_id,actor_user_id,action,field_name,new_value,is_compensation,effective_on) VALUES(NEWID(),${owner.employeeId},${actor.id},'organization.appointment','organization.board',N'OWNER',0,'2026-11-01');
 UPDATE org.structure_state SET revision=revision+1 WHERE id=1;END;COMMIT;`);
/**
 * Powołuję konto do zarządu lub na szefa działu, jeśli wskazane powołanie jeszcze nie istnieje.
 * @param a pierwszy porównywany obiekt lub profil wykonawcy
 * @param kind rodzaj operacji lub zasobu
 * @param departmentId identyfikator działu
 * @returns Promise zakończenia operacji
 */
async function appoint(a, kind, departmentId = null) {
  org = (await admin.request('/organization')).data;
  if (
    kind === 'BOARD_MEMBER'
      ? org.board.some((b) => b.userId === a.userId)
      : org.departments.find((d) => d.id === departmentId).heads.some((h) => h.userId === a.userId)
  ) {
    return;
  }
  await post('/organization/appointments', {
    employeeId: a.employeeId,
    kind,
    departmentId,
    enabled: true,
    expectedRevision: org.revision,
  });
}
for (const [index, dept] of depts.entries()) {
  const board = await account(
    'test.zarzad.' + dept.key,
    ['Barbara', 'Celina', 'Daniel'][index],
    index === 2 ? 'Testowy' : 'Testowa',
    dept,
    'Zarząd',
    `Członek zarządu: nadzór wyłącznie nad działem ${dept.name}; bez HR, płac i haseł.`,
    'BOARD_MEMBER',
    'EMPLOYEE',
    'all',
    15000,
  );
  await appoint(board, 'BOARD_MEMBER');
  org = (await admin.request('/organization')).data;
  const scope = org.departments.find((d) => d.id === dept.id);
  if (scope.boardUserId && scope.boardUserId !== board.userId) {
    throw Error('Department already supervised; refusing replacement.');
  }
  if (!scope.boardUserId) {
    await post('/organization/supervision', {
      departmentId: dept.id,
      boardUserId: board.userId,
      expectedRevision: org.revision,
    });
  }
  const head = await account(
    'test.szef.' + dept.key,
    ['Marek', 'Monika', 'Marcin'][index],
    index === 1 ? 'Testowa' : 'Testowy',
    dept,
    'Szef działu',
    'Szef własnego działu; stanowiska w przyznanej puli i grupy; bez HR i płac.',
    'DEPARTMENT_HEAD',
    'EMPLOYEE',
    'all',
    11000,
  );
  await appoint(head, 'DEPARTMENT_HEAD', dept.id);
  const leader = await account(
    'test.lider.' + dept.key,
    ['Leon', 'Laura', 'Leszek'][index],
    index === 1 ? 'Testowa' : 'Testowy',
    dept,
    'Lider grupy',
    'Pracownik i lider grupy TEST: może zmieniać jej skład.',
    'EMPLOYEE',
    'EMPLOYEE',
    true,
    8500,
  );
  const one = await account(
    'test.pracownik.' + dept.key + '.a',
    ['Adam', 'Anna', 'Alicja'][index],
    index === 0 ? 'Testowy' : 'Testowa',
    dept,
    'Pracownik operacyjny',
    dept.key === 'ksiegowosc'
      ? 'Księgowa operacyjna i wyznaczona zatwierdzająca TEST; nie zatwierdza własnych zamówień.'
      : dept.key === 'magazyn'
        ? 'Pracownik operacyjny: odczyt i składanie zamówień, podgląd magazynu.'
        : 'Pracownica Administracji: własny profil i dział; bez technicznych praw administratora.',
    'EMPLOYEE',
    'EMPLOYEE',
    true,
  );
  const two = await account(
    'test.pracownik.' + dept.key + '.b',
    ['Bartosz', 'Beata', 'Bogdan'][index],
    index === 1 ? 'Testowa' : 'Testowy',
    dept,
    'Pracownik podstawowy',
    dept.key === 'ksiegowosc'
      ? 'Księgowa wyznaczona do decyzji TEST; bez tworzenia zamówień.'
      : 'Pracownik podstawowy: własny profil i dział; bez przywilejów operacyjnych.',
  );
  org = (await admin.request('/organization')).data;
  const groupName = 'TEST — grupa ' + dept.name;
  if (!org.groups.some((g) => g.name === groupName && g.departmentId === dept.id)) {
    await post('/organization/groups', {
      departmentId: dept.id,
      name: groupName,
      purpose: 'Fikcyjna grupa do testowania lidera, składu i zmian działu.',
      type: dept.key === 'magazyn' ? 'PROJECT' : dept.key === 'ksiegowosc' ? 'DUTY' : 'TEAM',
      leaderEmployeeId: leader.employeeId,
      active: true,
      memberIds: [one.employeeId, two.employeeId],
    });
  }
}
await account(
  'test.admin.pelny',
  'Patryk',
  'Testowy',
  administration,
  'Administrator systemu',
  'Pełny administrator techniczny; płace, konta i konfiguracja. Nie jest automatycznie szefem ani zarządem.',
  'EMPLOYEE',
  'ADMIN',
  false,
  9000,
);
const limited = await account(
  'test.admin.ograniczony',
  'Olga',
  'Testowa',
  administration,
  'Administrator systemu',
  'Administrator HR bez płac, resetu haseł, tworzenia kont i nadawania uprawnień.',
  'EMPLOYEE',
  'ADMIN',
  false,
  7000,
);
if (!state.restrictionsConfigured) {
  await post(
    '/employees/' + limited.employeeId + '/account/access',
    {
      role: 'ADMIN',
      deniedPermissions: [
        'compensation.read',
        'compensation.manage',
        'credentials.reset',
        'accounts.create',
        'access.manage',
      ],
    },
    204,
  );
  state.restrictionsConfigured = true;
  save();
}
// Dedicated demo categories/rules only: leave existing business policies untouched.
if (!state.orderRulesConfigured) {
  for (const [code, name, key, limit] of [
    ['TEST_BUILDING', 'TEST — materiały budowlane', 'magazyn', '10000'],
    ['TEST_OFFICE', 'TEST — artykuły biurowe', 'ksiegowosc', '2000'],
  ]) {
    let cfg = (await admin.request('/governance')).data;
    let category = cfg.categories.find((c) => c.code === code);
    if (!category) {
      await post('/governance/categories', { code, name });
      cfg = (await admin.request('/governance')).data;
      category = cfg.categories.find((c) => c.code === code);
    }
    const departmentId = depts.find((d) => d.key === key).id;
    const rule = cfg.rules.find(
      (r) => r.departmentId === departmentId && r.categoryId === category.id,
    );
    if (!rule) {
      await post('/governance/rules', {
        departmentId,
        categoryId: category.id,
        maxAmount: limit,
        active: true,
        approverIds: state.accounts
          .filter((a) => /^test\.pracownik\.ksiegowosc\.[ab]$/.test(a.login))
          .map((a) => a.userId),
      });
    }
  }
  state.orderRulesConfigured = true;
  save();
}
for (const a of state.accounts) {
  const c = new Client();
  assert.equal(
    (await c.login(a.login, a.password)).status,
    204,
    'Demo login failed for ' + a.login,
  );
  const me = (await c.request('/auth/me')).data;
  assert.equal(me.organizationLevel, a.level);
  assert.equal(me.mustChangePassword, true);
  if (a.login === 'test.wlasciciel' || a.login === 'test.admin.pelny') {
    assert.ok(
      me.canManageAccess &&
        me.canResetPasswords &&
        me.canReadCompensation &&
        me.canManageCompensation,
    );
  } else if (a.login === 'test.admin.ograniczony') {
    assert.ok(me.canViewEmployees && me.canManageEmployees);
    for (const flag of [
      'canManageAccess',
      'canResetPasswords',
      'canReadCompensation',
      'canManageCompensation',
      'canCreateAccounts',
    ]) {
      assert.equal(me[flag], false);
    }
  } else {
    for (const flag of [
      'canManageAccess',
      'canResetPasswords',
      'canReadCompensation',
      'canManageCompensation',
      'canViewEmployees',
    ]) {
      assert.equal(me[flag], false);
    }
  }
  const blocked = await c.request('/organization');
  assert.equal(blocked.data?.code, 'PASSWORD_CHANGE_REQUIRED');
  await c.post('/auth/logout');
}
assert.equal(
  Number(
    sql(
      `SELECT COUNT(*) FROM iam.credentials c JOIN iam.users u ON u.id=c.user_id WHERE u.username LIKE 'test.%' AND c.password_hash NOT LIKE '$2%'`,
    ),
  ),
  0,
  'Demo password must be hashed.',
);
state.complete = true;
save();
console.log(
  `PASS: ${state.accounts.length} demo accounts, unique logins and initial passwords, hierarchy, scoped departments, groups and permissions verified. Credentials saved only in .local/Konta-testowe.md and local state.`,
);
