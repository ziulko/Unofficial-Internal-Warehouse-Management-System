// Fictitious UI data only in uiwms_schema_test; never use on main database.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Client, sql } from './http-client.mjs';
if (process.argv[2] === 'cleanup') {
  sql(`BEGIN TRANSACTION;DECLARE @v TABLE(id bigint);INSERT @v SELECT id FROM workspace.calendar_events WHERE created_by IN(SELECT id FROM iam.users WHERE username IN('__ui_preview_admin','__ui_preview_worker'));
 DELETE workspace.calendar_participants WHERE event_id IN(SELECT id FROM @v);DELETE workspace.calendar_events WHERE id IN(SELECT id FROM @v);DELETE audit.events WHERE entity_type='calendar_event' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @v);COMMIT;`);
  execFileSync(
    process.execPath,
    ['database/sqlserver/tests/ui-organization-preview.mjs', 'cleanup'],
    { stdio: 'inherit' },
  );
} else {
  execFileSync(
    process.execPath,
    ['database/sqlserver/tests/ui-organization-preview.mjs', 'prepare'],
    { stdio: 'inherit' },
  );
  const c = new Client();
  assert.equal((await c.login('__ui_preview_worker', 'PreviewOnly!Warehouse2026')).status, 204);
  const ctx = (await c.request('/calendar/context')).data;
  const departmentId = ctx.departments.find((d) => d.name === 'Magazyn').id;
  const people = (await c.request('/calendar/people?departmentId=' + departmentId)).data;
  const board = people.find((p) => p.name === 'Administrator Testowy');
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());
  const day = new Date(today + 'T12:00Z');
  day.setUTCDate(day.getUTCDate() + 1);
  const date = day.toISOString().slice(0, 10);
  for (const [title, start, end, location, description] of [
    [
      'Planowanie dostaw',
      '09:00',
      '10:00',
      'Magazyn · sala odpraw',
      'Omówienie kolejności dostaw, dostępności materiałów i podziału obowiązków w zespole.',
    ],
    [
      'Przegląd wyposażenia',
      '09:30',
      '10:30',
      'Strefa narzędzi',
      'Kontrola kompletności i przygotowanie wyposażenia do kolejnych prac.',
    ],
    [
      'Odprawa zespołu',
      '13:00',
      '14:30',
      'Sala spotkań A',
      'Uzgodnienie planu na kolejny tydzień i omówienie zgłoszonych potrzeb.',
    ],
  ]) {
    const body = {
      departmentId,
      title,
      startsAt: date + 'T' + start,
      endsAt: date + 'T' + end,
      location,
      description,
      participantIds: [board.id],
    };
    const preview = await c.post('/calendar/preview', body);
    assert.equal(preview.status, 200);
    const saved = await c.post('/calendar/events', {
      ...body,
      previewToken: preview.data.token,
      acknowledgeConflicts: true,
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
  }
  console.log(
    'Three synthetic calendar preview events prepared, including overlap and a higher-level invitation.',
  );
}
