// Only boot against the temporary server created by authorTourSales.test.js.
const assert = require('node:assert/strict');
const express = require('express');
const path = require('path');
module.exports = async function tourBrowser({ app, base, card, call, start, end, paid }) {
  const dist = path.resolve(__dirname, '../../../frontend/dist');
  app.use(express.static(dist));
  app.get('/ru/*', (_, res) => res.sendFile(path.join(dist, 'index.html')));
  const browser = await require('playwright').chromium.launch({
    executablePath: process.env.TOUR_BROWSER_EXE,
    headless: true,
  });
  try {
    for (const actor of paid ? ['client', 'provider', 'owner'] : ['client', 'provider']) {
      const role = actor === 'owner' ? 'provider' : actor,
        uid = actor === 'owner' ? 1 : 2;
      const page = await browser.newPage({
        viewport: role === 'client' ? { width: 390, height: 840 } : { width: 1280, height: 880 },
        serviceWorkers: 'block',
      });
      page.setDefaultTimeout(7000);
      const errors = [];
      page.on('console', (e) => {
        if (e.type() === 'error' && !e.text().startsWith('Failed to load resource'))
          console.log(e.text().slice(0, 530));
      });
      page.on('pageerror', (e) => errors.push(e.message));
      const token = require('jsonwebtoken').sign({ role, id: uid }, process.env.JWT_SECRET, {
        expiresIn: '10m',
      });
      await page.addInitScript(
        ({ role, token }) => {
          localStorage.setItem(role === 'client' ? 'clientToken' : 'providerToken', token);
        },
        { role, token },
      );
      await page.route('**/*', async (route) => {
        const request = route.request(),
          u = new URL(request.url());
        if (u.pathname.startsWith('/api/')) {
          const endpoint = u.pathname.slice(4).replace('/author-tour-sales', '/sales');
          if (endpoint === '/requests/wishes') return route.fulfill({ json: { wishes: [], demand: [] } });
          if (!endpoint.startsWith('/sales/') && endpoint !== '/marketplace/search')
            return route.fulfill({ json: [] });
          const response = await fetch(base + endpoint + u.search, {
            method: request.method(),
            headers: {
              authorization: request.headers().authorization || '',
              'Content-Type': 'application/json',
              'x-test-user': String(uid),
              'x-test-role': role,
            },
            body: request.postData() || undefined,
          });
          return route.fulfill({ status: response.status, json: await response.json() });
        }
        if (u.origin === base) return route.continue();
        return route.abort();
      });
      try {
        if (paid) {
          await page.goto(
            base +
              (actor === 'client'
                ? '/ru/client/dashboard?tab=bookings'
                : '/ru/dashboard/bookings?tab=' + (actor === 'owner' ? 'incoming' : 'outgoing')),
          );
          await page.reload();
          const order = page
            .locator('article')
            .filter({ hasText: paid[actor === 'provider' ? 'a' : 'c'].id })
            .first();
          if (actor === 'owner') await page.getByText(paid.a.id, { exact: true }).first().waitFor();
          await order.getByRole('button', { name: 'Ваучер и программа' }).click();
          await page.locator('.tour-voucher article').first().waitFor();
          assert.equal(await page.locator('.tour-voucher article').count(), 5);
          assert.equal(errors.length, 0, errors.join(', '));
          console.log('Paid voucher after reload', actor);
          continue;
        }
        const listing = page.waitForResponse(
          (r) => r.url().includes('/marketplace/search') && r.request().method() === 'POST',
        );
        await page.goto(
          base +
            '/ru/marketplace?category=author_tour&adults=2&guests=2&start_date=' +
            start +
            '&return_to=' +
            end,
        );
        const link = page.locator('a[href*="/author-tours/' + card.service_id + '"]').first();
        const cards = (await (await listing).json()).items;
        assert.equal(
          Number(cards.find((it) => it.details?.matchedDeparture)?.details.matchedDeparture.unit_price),
          role === 'client' ? 1200 : 1100,
        );
        await link.click();
        await page.locator('#tour-order form').waitFor();
        await page.reload();
        const form = page.locator('#tour-order form');
        await form.waitFor();
        assert.equal(await page.locator('main article').count(), 5);
        assert.equal(
          await page.locator('body').evaluate((el) => el.scrollWidth <= window.innerWidth + 1),
          true,
        );
        const text = (await form.innerText()).replace(/\s/g, '');
        assert.ok(text.includes(role === 'client' ? '31200000' : '28600000'), text);
        const fields = form.locator('input:not([type])');
        await fields.nth(0).fill('First Test');
        await fields.nth(1).fill('Second Test');
        await form.locator('input[name=contact]').fill('test@example.org');
        await form.locator('input[name=terms]').check();
        const sent = page.waitForResponse(
          (r) => r.url().includes('/bookings') && r.request().method() === 'POST',
        );
        await form.locator('button[type=submit]').click();
        const result = await sent;
        assert.equal(result.status(), 201);
        const order = await result.json();
        await page.getByText('Заявка отправлена', { exact: true }).waitFor();
        assert.equal(order.pax, 2);
        await page.getByRole('link', { name: 'Мои бронирования', exact: true }).last().click();
        await page.waitForURL(/booking=/);
        await page.reload();
        await page.getByText(order.id, { exact: true }).first().waitFor();
        assert.equal(errors.length, 0, errors.join(', '));
        await call(1, '/sales/bookings/' + order.id + '/action', 'POST', { action: 'cancel' });
        console.log('Marketplace to booking after reload', role, page.viewportSize().width);
      } catch (e) {
        console.log(errors, page.url(), (await page.locator('body').innerText()).slice(0, 1100));
        throw e;
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
};
