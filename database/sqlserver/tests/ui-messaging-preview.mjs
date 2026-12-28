// Temporary synthetic preview ONLY on backend 18080 / uiwms_schema_test.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { Client, sql } from './http-client.mjs';
if (process.argv[2] === 'cleanup') {
  sql(`BEGIN TRANSACTION;DECLARE @c TABLE(id bigint);INSERT @c SELECT id FROM messaging.channels WHERE created_by IN(SELECT id FROM iam.users WHERE username IN('__ui_preview_admin','__ui_preview_worker'));
 DELETE messaging.messages WHERE channel_id IN(SELECT id FROM @c);DELETE messaging.channel_members WHERE channel_id IN(SELECT id FROM @c);DELETE messaging.channels WHERE id IN(SELECT id FROM @c);DELETE audit.events WHERE entity_type='chat' AND entity_id IN(SELECT CONVERT(nvarchar(100),id) FROM @c);COMMIT;`);
  execFileSync(process.execPath, ['database/sqlserver/tests/ui-preview.mjs', 'cleanup'], {
    stdio: 'inherit',
  });
} else {
  execFileSync(process.execPath, ['database/sqlserver/tests/ui-preview.mjs', 'prepare'], {
    stdio: 'inherit',
  });
  const admin = new Client(),
    worker = new Client();
  for (const [c, name] of [
    [admin, 'admin'],
    [worker, 'worker'],
  ]) {
    assert.equal((await c.login('__ui_preview_' + name, 'PreviewOnly!Warehouse2026')).status, 204);
  }
  const aid = (await admin.request('/auth/me')).data.id,
    wid = (await worker.request('/auth/me')).data.id;
  /**
   * Wysyłam wiadomość do wskazanej rozmowy demonstracyjnej, opcjonalnie dodając przykładowy plik.
   * @param c przetwarzany wpis lub klient
   * @param id identyfikator zasobu objętego operacją scenariusza testowego
   * @param body treść żądania
   * @param attach załącznik do powiązania
   * @returns Promise z danymi zapisanej wiadomości
   */
  async function send(c, id, body, attach = false) {
    const f = new FormData();
    f.append(
      'payload',
      new Blob([JSON.stringify({ body, clientId: randomUUID() })], { type: 'application/json' }),
    );
    if (attach) {
      f.append(
        'files',
        new Blob(['Plan dostaw — dane fikcyjne.\nGodzina: 09:00\nStrefa: A']),
        'Plan-dostaw.txt',
      );
    }
    const token = (await c.request('/auth/csrf')).data;
    const r = await c.request('/chat/channels/' + id + '/messages', {
      method: 'POST',
      headers: { [token.headerName]: token.token },
      body: f,
    });
    assert.equal(r.status, 200);
    return r.data;
  }
  const dm = (await admin.post('/chat/direct', { userId: wid })).data.id;
  await send(admin, dm, 'Cześć Jan! Czy możemy potwierdzić przyjęcie porannej dostawy?');
  const saved = await send(
    worker,
    dm,
    'Cześć! Dostawa dotarła, a materiały są już w strefie A. Sprawdziłem ilości — wszystko się zgadza.',
  );
  assert.equal(
    (await admin.post('/chat/messages/' + saved.id + '/bookmark', { saved: true })).status,
    200,
  );
  await send(
    admin,
    dm,
    'Dziękuję. Przesyłam plan kolejnych dostaw. Zachowajmy potwierdzenie pod zakładką.',
    true,
  );
  const group = (
    await worker.post('/chat/groups', { name: 'Koordynacja dostaw · TEST', memberIds: [aid] })
  ).data.id;
  await send(worker, group, 'Tutaj ustalimy kolejność przyjęć i podział obowiązków w zespole.');
  const bot = (await admin.request('/chat/contacts?q=test')).data.find((x) => x.echo);
  const echo = (await admin.post('/chat/direct', { userId: bot.id })).data.id;
  await send(
    admin,
    echo,
    'Test transmisji: Zażółć gęślą jaźń 🚀\nDruga linia pozostaje bez zmian.',
    true,
  );
  console.log(
    'Synthetic DM, group, bookmark, file and administrator echo prepared on isolated test database.',
  );
}
