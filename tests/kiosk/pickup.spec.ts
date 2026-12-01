import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const order = '30000000-0000-0000-0000-000000000099';
const command = '50000000-0000-0000-0000-000000000099';
async function open(page: Page) {
  await page.addInitScript(() =>
    sessionStorage.setItem(
      'florabot-device',
      JSON.stringify({ id: '40000000-0000-0000-0000-000000000001', key: 'pickup-device-key' }),
    ),
  );
  await page.route('**/catalog/items', (route) => route.fulfill({ json: [] }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Mua hoa tại chỗ', exact: true }).click();
  await page.getByRole('button', { name: 'Đã thanh toán nhưng chưa nhận hoa?' }).click();
}
async function review(page: Page) {
  await page.getByLabel('ID biên nhận', { exact: true }).fill(order);
  await page.getByLabel('Mã biên nhận (8 ký tự)').fill(' abcd2345 ');
  await page.getByRole('button', { name: 'Kiểm tra thông tin' }).click();
  await expect(page.getByRole('heading', { name: 'Yêu cầu mở lại ô nhận hoa?' })).toBeFocused();
}
for (const width of [390, 1024])
  test(`Explicit pickup request, focus and accessibility ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    let posts = 0;
    await page.route('**/flows/request_pickup', (route) => {
      posts++;
      expect(route.request().headers()['x-kiosk-key']).toBe('pickup-device-key');
      expect(route.request().postDataJSON()).toEqual({ p_order: order, p_tracking: 'ABCD2345' });
      return route.fulfill({ json: { result: command } });
    });
    await open(page);
    await expect(page.getByRole('heading', { name: 'Nhận tiếp bó hoa của bạn' })).toBeFocused();
    await page.getByRole('button', { name: 'Kiểm tra thông tin' }).click();
    await expect(page.getByLabel('ID biên nhận', { exact: true })).toBeFocused();
    await review(page);
    expect(posts).toBe(0);
    await page.getByRole('button', { name: 'Sửa thông tin' }).click();
    await expect(page.getByLabel('ID biên nhận', { exact: true })).toBeFocused();
    await page.getByRole('button', { name: 'Kiểm tra thông tin' }).click();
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
    await page.screenshot({ path: `.impeccable/review/pickup-${width}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Yêu cầu mở ô nhận hoa' }).click();
    await expect(page.getByRole('status')).toContainText('Đã tiếp nhận yêu cầu mở ô');
    await expect(page.getByRole('status')).toBeFocused();
    await expect(page.getByRole('status')).toContainText('Hãy quan sát tủ và nhận hoa khi cửa mở.');
    expect(posts).toBe(1);
    await expect(page.getByRole('button', { name: 'Yêu cầu mở ô nhận hoa' })).toHaveCount(0);
    expect(
      await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
    ).not.toContain('ABCD2345');
    await page.getByRole('button', { name: 'Trở lại chọn hoa' }).click();
    await expect(
      page.getByRole('button', { name: 'Đã thanh toán nhưng chưa nhận hoa?' }),
    ).toBeFocused();
    await page.getByRole('button', { name: 'Đã thanh toán nhưng chưa nhận hoa?' }).click();
    await expect(page.getByLabel('ID biên nhận', { exact: true })).toHaveValue('');
  });

test('Retry keeps the same request ID after a lost response', async ({ page }) => {
  await page.route('**/flows/request_pickup', (route) =>
    route.fulfill({ json: { result: command } }),
  );
  const ids: string[] = [];
  await page.route(`**/pickup/orders/${order}/commands/${command}/retry-unlock`, (route) => {
    const body = route.request().postDataJSON();
    expect(route.request().headers()['x-kiosk-key']).toBe('pickup-device-key');
    expect(body.trackingToken).toBe('ABCD2345');
    ids.push(body.requestId);
    if (ids.length === 1) return route.abort();
    return route.fulfill({
      json: { requestId: body.requestId, commandId: command, state: 'PENDING' },
    });
  });
  await open(page);
  await review(page);
  await page.getByRole('button', { name: 'Yêu cầu mở ô nhận hoa' }).click();
  const retry = page.getByRole('button', { name: /Cửa vẫn đóng/ });
  await expect(retry).toBeVisible();
  expect(ids).toHaveLength(0);
  await retry.click();
  await expect(page.getByRole('alert')).toContainText('gửi lại cùng yêu cầu');
  await retry.click();
  await expect(page.getByText('Đã tiếp nhận yêu cầu thử mở lại.', { exact: false })).toBeVisible();
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBeTruthy();
  expect(ids[1]).toBe(ids[0]);
  await expect(retry).toHaveCount(0);
});

test('Null result rejects code, conflict permits correction, lost response never retries', async ({
  page,
}) => {
  let posts = 0;
  await page.route('**/flows/request_pickup', (route) => {
    posts++;
    return posts === 1
      ? route.fulfill({ json: { result: null } })
      : posts === 2
        ? route.fulfill({ status: 409, json: { detail: 'Hết thời gian giữ hàng tại tủ' } })
        : route.abort();
  });
  await open(page);
  await review(page);
  await page.getByRole('button', { name: 'Yêu cầu mở ô nhận hoa' }).click();
  await expect(page.getByRole('alert')).toContainText('Mã biên nhận chưa đúng');
  await expect(page.getByLabel('Mã biên nhận (8 ký tự)')).toBeFocused();
  await page.getByRole('button', { name: 'Kiểm tra thông tin' }).click();
  await page.getByRole('button', { name: 'Yêu cầu mở ô nhận hoa' }).click();
  await expect(page.getByRole('alert')).toContainText('Hết thời gian giữ hàng');
  await page.getByRole('button', { name: 'Kiểm tra thông tin' }).click();
  await page.getByRole('button', { name: 'Yêu cầu mở ô nhận hoa' }).click();
  await expect(page.getByRole('alert')).toContainText('Màn hình không tự gửi lại');
  await expect(page.getByRole('button', { name: 'Yêu cầu mở ô nhận hoa' })).toHaveCount(0);
  expect(posts).toBe(3);
});

test('Switching tabs keeps an in-flight pickup and never sends a duplicate request', async ({
  page,
  context,
}) => {
  let release: (() => void) | undefined;
  let posts = 0;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/flows/request_pickup', async (route) => {
    posts++;
    await gate;
    await route.fulfill({ json: { result: command } });
  });
  await open(page);
  await review(page);
  await context.setOffline(true);
  await expect(page.getByRole('button', { name: 'Yêu cầu mở ô nhận hoa' })).toBeDisabled();
  expect(posts).toBe(0);
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Yêu cầu mở ô nhận hoa' }).click();
  await expect(page.getByRole('button', { name: 'Đang gửi yêu cầu…' })).toBeDisabled();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  release?.();
  await expect(page.locator('.pickup-recovery')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Đã tiếp nhận yêu cầu mở ô');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByRole('status')).toContainText('Đã tiếp nhận yêu cầu mở ô');
  expect(posts).toBe(1);
});

test('Generic pickup rejection keeps receipt and gives support guidance without automatic retry', async ({
  page,
}) => {
  let posts = 0;
  await page.route('**/flows/request_pickup', (route) => {
    posts++;
    return route.fulfill({ status: 400, json: { detail: 'Dữ liệu không hợp lệ hoặc bị trùng.' } });
  });
  await page.clock.install();
  await open(page);
  await review(page);
  await page.getByRole('button', { name: 'Yêu cầu mở ô nhận hoa' }).click();
  await expect(page.getByRole('alert')).toContainText('liên hệ shop để kiểm tra lệnh mở cửa');
  await expect(page.getByLabel('ID biên nhận', { exact: true })).toHaveValue(order);
  await expect(page.getByLabel('Mã biên nhận (8 ký tự)')).toHaveValue('ABCD2345');
  await page.clock.fastForward(30000);
  expect(posts).toBe(1);
});

test('A new pickup request after command expiry is explicit and keeps the receipt only in memory', async ({
  page,
}) => {
  let posts = 0;
  const next = '50000000-0000-0000-0000-000000000100';
  await page.route('**/flows/request_pickup', (route) => {
    posts++;
    expect(route.request().postDataJSON()).toEqual({ p_order: order, p_tracking: 'ABCD2345' });
    return route.fulfill({ json: { result: posts === 1 ? command : next } });
  });
  await page.clock.install();
  await open(page);
  await review(page);
  await page.getByRole('button', { name: 'Yêu cầu mở ô nhận hoa', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Đã tiếp nhận yêu cầu mở ô');
  const renew = page.getByRole('button', { name: 'Vẫn chưa nhận được hoa? Yêu cầu mở lại ô' });
  await page.clock.fastForward(59000);
  await expect(renew).toHaveCount(0);
  await page.clock.fastForward(1000);
  await expect(renew).toBeVisible();
  expect(posts).toBe(1);
  await renew.click();
  await expect(page.getByRole('status')).toContainText('Đã tiếp nhận yêu cầu mở ô');
  expect(posts).toBe(2);
  await expect(renew).toHaveCount(0);
  expect(
    await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
  ).not.toContain('ABCD2345');
});
