import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMessageMail } from './messages-parse.ts';

const MAIL = `<td class="okmessage"><div><h1>Новое сообщение</h1>
<div style="padding:16px" class="okgreybg"><i>Ещё продаёте? <br><br>Заберу за 20&euro; &amp; сегодня</i></div>
<div><span>Пользователь</span><p style="margin:0;">Test User<br/><em>На oki<i>doki</i> с мая&nbsp;2020</em></p></div>
<a href="https://www.okidoki.ee/ru/item/example/10000001/?utm_source=m"><img src="x"></a>
<p style="margin:0;"><a href="https://www.okidoki.ee/ru/item/example/10000001/?utm_source=m"><b>Пример</b></a></p>
<p style="margin:0;"><b>20 €</b></p>
<a href="https://www.okidoki.ee/ru/my/messages/compose/abc123/?reply=100001&utm_source=m">Ответить</a></td>`;

test('parses a buyer message mail', () => {
  const m = parseMessageMail(MAIL)!;
  assert.equal(m.user, 'Test User');
  assert.equal(m.text, 'Ещё продаёте?\n\nЗаберу за 20€ & сегодня');
  assert.equal(m.itemId, '10000001');
  assert.equal(m.title, 'Пример');
  assert.equal(m.price, '20 €');
  assert.equal(m.replyUrl, 'https://www.okidoki.ee/ru/my/messages/compose/abc123/?reply=100001');
});

test('a mail without a message block is not a message', () => {
  assert.equal(parseMessageMail('<html><body>Ваше объявление истекло</body></html>'), null);
});
