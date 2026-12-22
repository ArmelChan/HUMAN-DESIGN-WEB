// 第一次使用者的試用路徑（電腦 1280×800、手機 390×844）。用法同 site.e2e.cjs：
//   npm run build && npx vite preview --port 4173 --strictPort &
//   NODE_PATH=$(npm root -g) node e2e/journey.e2e.cjs [截圖輸出目錄]
// 檢查首屏、表單錯誤提示、預設時區、結果頁快捷操作、複製純文字的後備流程、手機圖解觸控與放大。

const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:4173/';
const OUT = process.argv[2] || null;
const results = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra && !ok ? '  — ' + extra : ''}`);

const VIEWPORTS = [
  { tag: '電腦', viewport: { width: 1280, height: 800 }, mobile: false },
  { tag: '手機', viewport: { width: 390, height: 844 }, mobile: true },
];

/** 元素是否完整位於第一屏（未捲動時）。 */
const inFirstScreen = (page, selector) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
  }, selector);

const noHorizontalScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function generate(page, { tap = false } = {}) {
  await page.fill('#birth-date', '1990-05-05');
  await page.fill('#birth-time', '11:20');
  if (tap) await page.locator('#consent-terms').tap();
  else await page.check('#consent-terms');
  if (tap) await page.locator('#generate').tap();
  else await page.click('#generate');
  await page.waitForSelector('#report-h');
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];

  for (const { tag, viewport, mobile } of VIEWPORTS) {
    const ctx = await browser.newContext({
      viewport,
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: 'reduce',
      acceptDownloads: true,
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && errors.push(`${tag} console: ${m.text()}`));

    // 1. 首次進入：一眼看懂用途、步驟與私隱
    await p.goto(BASE + '#/');
    await p.waitForSelector('.hero');
    check(`${tag} 首次載入：不自動移動焦點（內嵌檢視器不容許未經點按的焦點移動）`, await p.evaluate(() => document.activeElement === document.body));
    check(`${tag} 首屏：標題與用途說明在第一屏`, (await inFirstScreen(p, '.hero h1')) && (await inFirstScreen(p, '.hero-text > p')));
    check(`${tag} 首屏：三個步驟在第一屏`, (await p.locator('.hero-steps li').count()) === 3 && (await inFirstScreen(p, '.hero-steps')));
    check(`${tag} 首屏：「開始排圖」按鈕在第一屏`, await inFirstScreen(p, '.hero-links .btn-primary'));
    check(`${tag} 首屏：私隱說明（只在瀏覽器內計算）在第一屏`, (await inFirstScreen(p, '.hero .privacy-note')) && (await p.locator('.hero .privacy-note').innerText()).includes('只在你的瀏覽器內計算'));
    check(`${tag} 首屏：主視覺說明不外露規則表版本代碼`, !/mandala-\d/.test(await p.locator('.hero-wheel figcaption').innerText()));
    check(`${tag} 首頁無水平捲動`, await noHorizontalScroll(p));
    if (OUT) await p.screenshot({ path: `${OUT}/j-${mobile ? 'm' : 'd'}-home.png` });

    // 2. 輸入出生資料
    await p.locator('.hero-links .btn-primary').click();
    await p.waitForSelector('#birth-date');
    check(`${tag} 換頁：焦點移到主內容`, await p.evaluate(() => document.activeElement && document.activeElement.id === 'main'));
    check(`${tag} 排圖頁：出生資料表單在第一屏開始`, await p.evaluate(() => document.querySelector('#chart-form').getBoundingClientRect().top < innerHeight * 0.75));
    check(`${tag} 排圖頁：預設時區為香港`, (await p.inputValue('#birth-zone')) === 'Asia/Hong_Kong');
    check(`${tag} 排圖頁：常用時區第一項為香港`, (await p.locator('#birth-zone optgroup').first().locator('option').first().getAttribute('value')) === 'Asia/Hong_Kong');

    // 空白送出：一次列出全部問題，焦點移到第一個欄位
    await p.click('#generate');
    await p.waitForTimeout(150);
    const summary = await p.locator('.form-error[role=alert]').innerText();
    check(`${tag} 空白送出：一次列出日期、時間、條款三項`, summary.includes('出生日期') && summary.includes('出生時間') && summary.includes('使用條款') && (await p.locator('.form-error li').count()) === 3, summary);
    check(`${tag} 空白送出：焦點移到出生日期`, (await p.evaluate(() => document.activeElement && document.activeElement.id)) === 'birth-date');
    check(`${tag} 空白送出：欄位標示 aria-invalid 並有欄位旁說明`, (await p.getAttribute('#birth-date', 'aria-invalid')) === 'true' && (await p.locator('#birth-date-error').isVisible()) && (await p.locator('#consent-terms-error').isVisible()));
    check(`${tag} 空白送出：沒有產生結果`, (await p.locator('#result').count()) === 0);

    // 逐項修正後錯誤即時減少
    await p.fill('#birth-date', '1990-05-05');
    check(`${tag} 修正日期後：剩 2 項`, (await p.locator('.form-error li').count()) === 2 && (await p.locator('#birth-date-error').count()) === 0);

    // 無效時差：欄位旁說明
    await p.locator('input[name=zoneMode]').nth(1).check();
    await p.fill('#birth-offset', 'abc');
    check(`${tag} 無效時差：欄位旁說明與即時換算提示`, (await p.locator('#birth-offset-error').innerText()).includes('+08:00') && (await p.locator('#utc-preview').innerText()).includes('時差格式不正確'));
    await p.fill('#birth-offset', '-05:00');
    check(`${tag} 修正時差後欄位錯誤消失`, (await p.locator('#birth-offset-error').count()) === 0);
    await p.locator('input[name=zoneMode]').nth(0).check();

    // 年份超出範圍
    await p.fill('#birth-date', '1850-01-01');
    check(`${tag} 年份超出範圍：說明支援 1900 至 2100 年`, (await p.locator('#birth-date-error').innerText()).includes('1900 至 2100'));

    // 未來日期：只提醒、不阻擋
    await p.fill('#birth-date', '2099-01-01');
    check(`${tag} 未來日期：顯示提醒`, (await p.locator('#birth-date-note').count()) === 1);

    // 3. 產生結果
    await p.goto(BASE + '#/');
    await p.goto(BASE + '#/chart');
    await p.waitForSelector('#birth-date');
    await generate(p, { tap: mobile });
    await p.waitForTimeout(200);
    check(`${tag} 結果：時區顯示中文地區名`, (await p.locator('#result .conversion').innerText()).includes('香港（Asia/Hong_Kong）'));
    const order = await p.evaluate(() => {
      const r = document.querySelector('#result');
      const pos = (sel) => [...r.querySelectorAll('*')].indexOf(r.querySelector(sel));
      return { summary: pos('.summary-grid'), facts: pos('.conversion'), actions: pos('.result-actions') };
    });
    check(`${tag} 結果：類型等結論排在換算細節之前`, order.summary < order.facts && order.actions < order.facts, JSON.stringify(order));
    check(`${tag} 結果：四張結論卡在結果標題後的第一屏內`, await p.evaluate(() => {
      const top = document.querySelector('#result-h').getBoundingClientRect().top;
      const cards = [...document.querySelectorAll('#result .summary-card')];
      return cards.length === 4 && cards.every((c) => c.getBoundingClientRect().bottom - top <= innerHeight);
    }));
    check(`${tag} 結果頁無水平捲動`, await noHorizontalScroll(p));
    if (OUT) await p.screenshot({ path: `${OUT}/j-${mobile ? 'm' : 'd'}-result.png` });

    // 3b. 你的通道與閘門：與圖一致、按鈕夠大、點按後留在結果頁
    const list = await p.evaluate(() => {
      const bothOn = [...document.querySelectorAll('#result-graph .bg-channel')].filter((g) => g.querySelectorAll('.ch-half.is-on').length === 2).length;
      const heights = [...document.querySelectorAll('.active-elements .pill, .active-channel-main')].map((b) => b.getBoundingClientRect().height);
      const box = document.querySelector('.active-elements');
      return { cards: document.querySelectorAll('.active-channel').length, bothOn, minH: Math.round(Math.min(...heights)), overflow: box.scrollWidth > box.clientWidth };
    });
    check(`${tag} 通道清單：卡片與圖上成立的通道一致`, list.cards === list.bothOn && list.cards > 0, JSON.stringify(list));
    check(`${tag} 通道清單：按鈕高度足夠點按（手機至少 44px）`, list.minH >= (mobile ? 44 : 36), JSON.stringify(list));
    check(`${tag} 通道清單：沒有超出版面`, !list.overflow && (await noHorizontalScroll(p)));
    const firstCard = p.locator('.active-channel-main').first();
    const firstId = await firstCard.locator('.active-channel-id').innerText();
    if (mobile) await firstCard.tap();
    else await firstCard.click();
    await p.waitForTimeout(300);
    const shown = await p.locator(mobile ? '#result .sheet-current' : '#result .current strong').innerText();
    check(`${tag} 通道清單：點按後留在結果頁，說明顯示該通道`, (await p.evaluate(() => location.hash)) === '#/chart' && shown.includes(`通道 ${firstId}`), `${shown} / ${firstId}`);
    if (OUT) await p.screenshot({ path: `${OUT}/j-${mobile ? 'm' : 'd'}-channel.png` });

    // 4. 圖解互動
    if (mobile) {
      await p.evaluate(() => document.querySelector('#result-graph').scrollIntoView({ behavior: 'instant' }));
      for (const name of ['薦骨中心', '根部中心']) {
        await p.locator(`#result g.bg-center[aria-label^="${name}"] .center-shape`).tap();
        await p.waitForTimeout(250);
        const r = await p.evaluate(() => {
          const el = document.querySelector('#result .bodygraph .is-selected').getBoundingClientRect();
          const sheet = document.querySelector('#result .explorer-panel').getBoundingClientRect();
          return { top: el.top, bottom: el.bottom, sheetTop: sheet.top };
        });
        check(`${tag} 點按${name}：選中的部位沒有被說明抽屜蓋住`, r.top >= 0 && r.bottom <= r.sheetTop, JSON.stringify(r));
      }
      await p.locator('#result .zoom-toggle').tap();
      await p.waitForTimeout(250);
      const z = await p.evaluate(() => {
        const s = document.querySelector('#result .graph-scroll');
        return { inner: s.scrollWidth, outer: s.clientWidth, page: document.documentElement.scrollWidth };
      });
      check(`${tag} 放大圖像：圖在自己的容器內左右捲動，頁面不水平捲動`, z.inner > z.outer * 1.5 && z.page <= 390, JSON.stringify(z));
      check(`${tag} 放大圖像：閘門數字至少 13px`, await p.evaluate(() => document.querySelector('#result .gate-num').getBoundingClientRect().height >= 13));
      const zr = await p.evaluate(() => {
        const el = document.querySelector('#result .bodygraph .is-selected').getBoundingClientRect();
        const box = document.querySelector('#result .graph-scroll').getBoundingClientRect();
        const sheet = document.querySelector('#result .explorer-panel').getBoundingClientRect();
        return { l: el.left, r: el.right, top: el.top, bottom: el.bottom, bl: box.left, br: box.right, sheetTop: sheet.top };
      });
      check(`${tag} 放大後：選中的部位仍在可見範圍`, zr.l >= zr.bl - 1 && zr.r <= zr.br + 1 && zr.top >= 0 && zr.top < zr.sheetTop, JSON.stringify(zr));
      if (OUT) await p.screenshot({ path: `${OUT}/j-m-zoom.png` });
      await p.locator('#result .zoom-toggle').tap();
    }

    // 5. 報告輸出：快捷按鈕、停用說明、複製成功
    await p.evaluate(() => scrollTo(0, 0));
    await p.click('#jump-export');
    await p.waitForTimeout(200);
    check(`${tag} 「下載或複製報告」快捷按鈕跳到匯出區`, await p.evaluate(() => {
      const t = document.querySelector('#export-h').getBoundingClientRect().top;
      return t >= 0 && t < innerHeight / 2;
    }));
    check(`${tag} 匯出：確認前顯示按鈕停用原因`, (await p.locator('#export-hint').isVisible()) && (await p.locator('#export-copy').isDisabled()));
    check(`${tag} 匯出：出生資料提示不是錯誤樣式`, (await p.locator('.export .form-error').count()) === 0 && (await p.locator('.export .export-warning').count()) === 1);
    await p.check('#export-confirm');
    check(`${tag} 匯出：勾選後停用說明消失`, (await p.locator('#export-hint').count()) === 0);
    await p.click('#export-copy');
    await p.waitForFunction(() => document.querySelector('.export-status').textContent.length > 0);
    const clip = await p.evaluate(() => navigator.clipboard.readText());
    check(`${tag} 複製純文字：剪貼簿內容是完整報告`, clip.startsWith('人類圖個人報告') && clip.includes('■ 6. 計算與解讀限制') && clip.includes('不保證事件發生'), clip.slice(0, 60));
    check(`${tag} 複製純文字：產生時間以當地時間顯示，不是 ISO 格式`, /產生時間：\d{4}-\d{2}-\d{2} \d{2}:\d{2}（裝置時間 UTC/.test(clip) && !/產生時間：\d{4}-\d{2}-\d{2}T/.test(clip), clip.split('\n')[1]);
    check(`${tag} 複製純文字：狀態訊息`, (await p.locator('.export-status').innerText()).includes('已複製'));
    await ctx.close();

    // 複製被封鎖（例如內嵌 iframe 不允許剪貼簿）：列出全文並全選，讓使用者手動複製
    const blocked = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
    await blocked.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' })) },
      });
      document.execCommand = () => false;
    });
    const b = await blocked.newPage();
    b.on('pageerror', (e) => errors.push(`${tag} blocked: ${e.message}`));
    await b.goto(BASE + '#/chart');
    await b.waitForSelector('#birth-date');
    await generate(b);
    await b.check('#export-confirm');
    await b.click('#export-copy');
    await b.waitForSelector('#export-manual');
    const manual = await b.evaluate(() => {
      const ta = document.querySelector('#export-manual');
      return { focused: document.activeElement === ta, selected: ta.selectionEnd - ta.selectionStart, len: ta.value.length, head: ta.value.slice(0, 10) };
    });
    check(`${tag} 複製被封鎖：列出報告全文並已全選`, manual.focused && manual.selected === manual.len && manual.len > 1000 && manual.head.startsWith('人類圖個人報告'), JSON.stringify(manual));
    check(`${tag} 複製被封鎖：說明如何手動複製`, (await b.locator('.export-status').innerText()).includes('手動複製') && (await b.locator('.manual-copy').innerText()).includes('長按'));
    check(`${tag} 複製被封鎖：頁面無水平捲動`, await noHorizontalScroll(b));
    if (OUT) await b.screenshot({ path: `${OUT}/j-${mobile ? 'm' : 'd'}-manual-copy.png` });

    // 手動複製框跟隨目前內容：加入或取消反思筆記、改標題、換出生資料重新產生，都不會留下上一份報告
    const manualValue = () => b.inputValue('#export-manual');
    await b.locator('.reflect-item').first().locator('textarea').nth(1).fill('上週其實很平穩');
    await b.check('#export-reflection');
    check(`${tag} 手動複製框：勾選反思筆記後全文即時包含筆記`, (await manualValue()).includes('上週其實很平穩'));
    await b.uncheck('#export-reflection');
    check(`${tag} 手動複製框：取消反思筆記後全文不再包含筆記`, !(await manualValue()).includes('上週其實很平穩'));
    await b.fill('#export-title', '給自己的報告');
    check(
      `${tag} 手動複製框：改標題後全文即時更新，焦點留在標題欄`,
      (await manualValue()).startsWith('給自己的報告') && (await b.evaluate(() => document.activeElement && document.activeElement.id)) === 'export-title',
    );
    await b.fill('#birth-date', '1985-03-15');
    await b.fill('#birth-time', '08:00');
    await b.click('#generate');
    await b.waitForFunction(() => document.querySelector('#result .conversion')?.textContent.includes('1985-03-15 08:00'));
    const regenerated = (await b.locator('#export-manual').count()) ? await manualValue() : '';
    check(
      `${tag} 手動複製框：換出生資料重新產生後不再顯示上一份報告`,
      !regenerated.includes('1990-05-05') && (regenerated === '' || regenerated.includes('1985-03-15 08:00')),
      regenerated.split('\n').find((l) => l.startsWith('出生資料')) || '(已收起)',
    );
    await blocked.close();
  }

  // 手機導覽列：目前頁面的項目自動捲入可見範圍
  const m = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await m.goto(BASE + '#/glossary');
  await m.waitForTimeout(200);
  const nav = await m.evaluate(() => {
    const n = document.querySelector('.site-header nav').getBoundingClientRect();
    const a = document.querySelector('.nav a[aria-current="page"]').getBoundingClientRect();
    return { l: a.left, r: a.right, nl: n.left, nr: n.right };
  });
  check('手機導覽列：目前頁面（詞彙）在可見範圍', nav.l >= nav.nl && nav.r <= nav.nr, JSON.stringify(nav));
  check('手機導覽列：頁面本身沒有被捲動', (await m.evaluate(() => scrollY)) === 0);

  // 頁尾連結不再重複「草稿」字眼；條款頁本身仍保留狀態說明
  await m.goto(BASE + '#/terms');
  await m.waitForTimeout(200);
  check('頁尾連結不重複「草稿」字眼', !(await m.locator('.footer-links').innerText()).includes('草稿'));
  check('條款頁仍保留草稿狀態說明', (await m.locator('main').innerText()).includes('草稿'));

  await browser.close();
  console.log(results.join('\n'));
  const fails = results.filter((r) => r.startsWith('FAIL')).length;
  console.log(`\n${results.length - fails}/${results.length} passed`);
  console.log('ERRORS', JSON.stringify(errors));
  process.exit(fails || errors.length ? 1 : 0);
})();
