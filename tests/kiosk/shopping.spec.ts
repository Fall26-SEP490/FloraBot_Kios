import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const id = '40000000-0000-0000-0000-000000000001';
const bouquet = '50000000-0000-0000-0000-000000000001';
const orderId = '30000000-0000-0000-0000-000000000099';
test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    (value) =>
      sessionStorage.setItem(
        'florabot-device',
        JSON.stringify({ id: value, key: 'test-device-key' }),
      ),
    id,
  );
  await page.route('**/catalog/items', (route) => {
    expect(route.request().headers()['x-kiosk-key']).toBe('test-device-key');
    return route.fulfill({
      json: [
        {
          bouquetId: bouquet,
          name: 'Bó hồng dịu dàng',
          price: 350000,
          slotCode: 'A01',
          shopName: 'Tiệm Hoa Nhỏ',
        },
      ],
    });
  });
});

test('Walk-in can add a flower from the second catalog page to the cart', async ({ page }) => {
  await page.route(/\/catalog\/items(?:\?.*)?$/, (route) => {
    const number = Number(new URL(route.request().url()).searchParams.get('page') ?? '1');
    const item = {
      bouquetId: number === 1 ? '50000000-0000-0000-0000-000000000002' : bouquet,
      name: number === 1 ? 'Bó cúc' : 'Bó hồng trang hai',
      price: 350000,
      slotCode: number === 1 ? 'A01' : 'A02',
      shopName: 'Tiệm Hoa Nhỏ',
    };
    return route.fulfill({
      json: { items: [item], page: number, pageSize: 25, hasMore: number === 1 },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Mua hoa tại chỗ', exact: true }).click();
  await expect(page.locator('.flowers li').filter({ hasText: 'Bó cúc' })).toBeVisible();
  const secondPageFlower = page.locator('.flowers li').filter({ hasText: 'Bó hồng trang hai' });
  await secondPageFlower.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Thanh toán, 1 bó' }).click();
  await expect(page.getByRole('dialog')).toContainText('Bó hồng trang hai');
});

for (const width of [390, 1024])
  test(`Guest purchase and receipt at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let orderStatus = 'AWAITING_PAYMENT';
    await page.route('**/flows/kiosk_checkout', (route) => {
      expect(route.request().postDataJSON()).toEqual({ p_bouquets: [bouquet] });
      return route.fulfill({ json: { result: 'checkout-id' } });
    });
    await page.route('**/checkouts/checkout-id', (route) =>
      route.fulfill({
        json: {
          id: 'checkout-id',
          amount: 350000,
          paymentStatus: orderStatus === 'AWAITING_PAYMENT' ? 'PENDING' : 'SUCCEEDED',
          payBefore: new Date(Date.now() + 420000).toISOString(),
          orders: [
            {
              id: orderId,
              orderCode: 'FB261007-ABC123',
              amount: 350000,
              status: orderStatus,
              trackingToken: 'ABCD2345',
            },
          ],
        },
      }),
    );
    await page.route('**/payment-link', (route) =>
      route.fulfill({
        json: {
          orderCode: 123,
          amount: 350000,
          checkoutUrl: 'https://pay.payos.vn/web/124c33293c934a85be5b7f8761a27a07',
          qrCode: '000201-signed-provider-bank-payload',
        },
      }),
    );
    if (width === 390) await page.clock.install();
    await page.goto('/');
    await page.getByRole('button', { name: 'Mua hoa tại chỗ', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Hoa đang đợi bạn' })).toBeVisible();
    const flowerCard = page.locator('.flowers li').filter({ hasText: 'Bó hồng dịu dàng' });
    await expect(flowerCard.getByText('Ô A01', { exact: true })).toBeVisible();
    await expect(flowerCard.locator('.fb-slot-label')).toHaveCSS('font-weight', '700');
    await expect(flowerCard).not.toContainText('Tiệm Hoa Nhỏ');
    await expect(flowerCard.locator('.flower-item-details')).not.toContainText('A01');
    await page.screenshot({
      path: `.impeccable/review/kiosk-catalog-${width}.png`,
      fullPage: true,
    });
    const cart = page.getByRole('button', { name: /^Thanh toán,/ });
    await expect(cart).toBeInViewport();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await cart.click();
    await expect(page.getByText('Một niềm vui đang đợi')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(cart).toBeFocused();
    await page.getByRole('checkbox').check();
    await expect(cart).toHaveAccessibleName('Thanh toán, 1 bó');
    await expect(cart).toBeInViewport();
    await expect(page.locator('#walkin-basket')).toBeHidden();
    await page.getByRole('button', { name: /^Thanh toán,/ }).click();
    await expect(page.getByRole('dialog')).toContainText('350.000');
    await expect
      .poll(() =>
        page.getByRole('dialog').evaluate((el) => Math.round(el.getBoundingClientRect().right)),
      )
      .toBe(width);
    await page.screenshot({ path: `.impeccable/review/kiosk-cart-${width}.png` });
    await page.getByRole('button', { name: 'Giữ hoa và thanh toán' }).click();
    await expect(
      page.getByRole('img', { name: 'Mã QR thanh toán payOS', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Mở liên kết thanh toán (tab mới)' })).toHaveCount(
      0,
    );
    await expect(page.getByText('ABCD2345')).toBeVisible();
    const identifiers = page.locator('.receipt-identifiers');
    await expect(identifiers).toContainText(orderId);
    await expect(identifiers).toContainText('ABCD2345');
    await expect(page.getByRole('img', { name: 'QR lưu biên nhận' })).toBeVisible();
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze()
      ).violations,
    ).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: `.impeccable/review/kiosk-payment-${width}.png`,
      fullPage: true,
    });
    if (width === 390) {
      const commandId = '60000000-0000-0000-0000-000000000001';
      let attempts = 0;
      let retries = 0;
      await page.route(
        `**/pickup/orders/${orderId}/commands/${commandId}/retry-unlock`,
        (route) => {
          retries++;
          return route.fulfill({
            json: {
              requestId: route.request().postDataJSON().requestId,
              commandId,
              state: 'PENDING',
            },
          });
        },
      );
      await page.route('**/flows/request_pickup', (route) => {
        attempts++;
        expect(route.request().postDataJSON()).toEqual({
          p_order: orderId,
          p_tracking: 'ABCD2345',
        });
        return route.fulfill({ json: { result: commandId } });
      });
      orderStatus = 'DISPENSING';
      const reopen = page.getByRole('button', { name: 'Cửa vẫn đóng? Thử mở lại' });
      await expect(reopen).toBeVisible({ timeout: 7000 });
      await page.clock.runFor(11000);
      await expect(page.getByText('ABCD2345')).toBeVisible();
      await reopen.click();
      await expect(page.getByText(/^Đã tiếp nhận yêu cầu mở ô/)).toBeVisible();
      expect(attempts).toBe(1);
      await expect(page.getByText('Quét QR để lưu biên nhận')).toBeVisible();
      await expect(reopen).toBeVisible();
      await page.clock.runFor(25000);
      await reopen.click();
      await expect(page.getByText(/^Đã tiếp nhận yêu cầu mở ô/)).toBeVisible();
      expect(attempts).toBe(1);
      expect(retries).toBe(1);
      await expect(reopen).toHaveCount(0);
    }
    orderStatus = 'COMPLETED';
    await expect(page.getByText('Đã nhận hoa', { exact: true })).toBeVisible({ timeout: 7000 });
    await expect(page.getByText(/^Tự về trang chủ sau/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Mở liên kết thanh toán (tab mới)' })).toHaveCount(
      0,
    );
    await page.getByRole('button', { name: 'Kết thúc lượt mua' }).click();
    await expect(page.getByText('ABCD2345')).toHaveCount(0);
    await page.getByRole('button', { name: 'Mua hoa tại chỗ', exact: true }).click();
    await expect(page.getByRole('checkbox')).not.toBeChecked();
  });

for (const paymentWins of [false, true]) {
  test(`End visit ${paymentWins ? 'preserves the paid checkout' : 'releases the hold before going home'}`, async ({
    page,
  }) => {
    let state = 'PENDING';
    let attempts = 0;
    await page.route('**/flows/kiosk_checkout', (route) =>
      route.fulfill({ json: { result: 'checkout-id' } }),
    );
    await page.route('**/checkouts/checkout-id', (route) =>
      route.fulfill({
        json: {
          id: 'checkout-id',
          amount: 350000,
          paymentStatus: state,
          payBefore: new Date(Date.now() + 420000).toISOString(),
          orders: [
            {
              id: orderId,
              status: state === 'SUCCEEDED' ? 'DISPENSING' : 'AWAITING_PAYMENT',
              trackingToken: 'ABCD2345',
              amount: 350000,
            },
          ],
        },
      }),
    );
    await page.route('**/checkouts/checkout-id/cancel', (route) => {
      expect(route.request().method()).toBe('POST');
      expect(route.request().headers()['x-kiosk-key']).toBe('test-device-key');
      attempts++;
      if (paymentWins) {
        state = 'SUCCEEDED';
        return route.fulfill({ status: 409 });
      }
      return attempts === 1 ? route.abort() : route.fulfill({ status: 204 });
    });
    await page.route('**/checkouts/checkout-id/payment-link', (route) =>
      route.fulfill({
        json: {
          checkoutUrl: 'https://pay.payos.vn/web/test-cancellation',
          amount: 350000,
          orderCode: 123,
          qrCode: '000201-signed-provider-bank-payload',
        },
      }),
    );
    await page.goto('/');
    const shop = page.getByRole('button', { name: 'Mua hoa tại chỗ', exact: true });
    await shop.click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: /^Thanh toán,/ }).click();
    await page.getByRole('button', { name: 'Giữ hoa và thanh toán' }).click();
    await expect(page.getByText('ABCD2345')).toBeVisible();
    const end = page.getByRole('button', { name: 'Kết thúc lượt mua' });
    await end.click();

    if (paymentWins) {
      await expect(page.getByRole('alert')).toContainText('giữ lại mã biên nhận');
      await expect(page.getByText('ABCD2345')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Tạo mã thanh toán' })).toHaveCount(0);
      expect(attempts).toBe(1);
    } else {
      await expect(page.getByRole('alert')).toContainText('Chưa xác nhận được việc hủy');
      await expect(shop).toHaveCount(0);
      await end.click();
      await expect(shop).toBeVisible();
      expect(attempts).toBe(2);
    }
  });
}

test('No automatic checkout retry after response loss and idle clears selection', async ({
  page,
}) => {
  let attempts = 0;
  await page.route('**/flows/kiosk_checkout', (route) => {
    attempts++;
    return route.abort();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Mua hoa tại chỗ', exact: true }).click();
  await page.clock.install();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: /^Thanh toán,/ }).click();
  await page.getByRole('button', { name: 'Giữ hoa và thanh toán' }).click();
  await expect(page.getByRole('alert')).toContainText('tránh tạo giỏ trùng');
  await expect(page.getByRole('button', { name: 'Giữ hoa và thanh toán' })).toBeDisabled();
  await page.getByRole('button', { name: 'Đóng giỏ hoa' }).click();
  await page.clock.fastForward(245000);
  await expect(page.getByText('Lượt mua sẽ kết thúc', { exact: false })).toBeVisible();
  await page.clock.fastForward(61000);
  await page.getByRole('button', { name: 'Mua hoa tại chỗ', exact: true }).click();
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  expect(attempts).toBe(1);
});

test('Installed offline shell does not cache checkout or enable purchase', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Mua hoa tại chỗ', exact: true }).click();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.getByRole('button', { name: 'Mua hoa tại chỗ', exact: true }).click();
  await expect(page.getByRole('checkbox')).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Mua hoa tại chỗ', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Hoa đang đợi bạn' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('mất kết nối');
  await page.getByRole('button', { name: /^Thanh toán,/ }).click();
  await expect(page.getByRole('button', { name: 'Giữ hoa và thanh toán' })).toBeDisabled();
  const cached = await page.evaluate(async () =>
    (
      await Promise.all(
        (await caches.keys()).map(async (key) =>
          (await (await caches.open(key)).keys()).map((request) => request.url),
        ),
      )
    ).flat(),
  );
  expect(cached.some((url) => new URL(url).pathname.startsWith('/api/'))).toBe(false);
});
