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

    // 時差的常見寫法要接受並換算正確；看不懂的不可當成別的時差
    await p.locator('input[name=zoneMode]').nth(1).check();
    await p.fill('#birth-time', '12:00');
    for (const [typed, utc] of [['＋08：00', '04:00'], ['UTC+8', '04:00'], ['–5', '17:00'], ['GMT-5', '17:00']]) {
      await p.fill('#birth-offset', typed);
      const text = await p.locator('#utc-preview').innerText();
      check(`${tag} 時差寫法「${typed}」：換算正確`, text.includes(`${utc} UTC`), text);
    }
    await p.fill('#birth-offset', '108:00');
    check(`${tag} 時差「108:00」：提示格式錯誤，不會當成 +08:00`, (await p.locator('#utc-preview').innerText()).includes('時差格式不正確'));
    await p.fill('#birth-offset', '+08:00');
    await p.fill('#birth-time', '');
    await p.locator('input[name=zoneMode]').nth(0).check();

    // 年份多打一位：欄位要標示錯誤，不能只在最後才擋下
    await p.evaluate(() => {
      const el = document.querySelector('#birth-date');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '19900-05-05');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    check(`${tag} 年份多打一位（19900）：日期欄標示錯誤`, (await p.locator('#birth-date-error').count()) === 1 && (await p.getAttribute('#birth-date', 'aria-invalid')) === 'true');

    // 時間欄位緊接所選的準確程度，不會看起來屬於「只知道日期」
    check(`${tag} 出生時間欄位排在「約略」選項之前`, await p.evaluate(() => {
      const radios = document.querySelectorAll('input[name=timeMode]');
      return document.querySelector('#birth-time').getBoundingClientRect().bottom <= radios[1].getBoundingClientRect().top;
    }));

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
    check(`${tag} 結果：時區顯示中文地區名`, (await p.locator('#result .conversion').innerText()).includes('・香港・UTC+08:00') && !(await p.locator('#result .conversion').innerText()).includes('Asia/Hong_Kong'));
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

    // 結果頁與報告的觀感：不外露代碼、封面可讀、問題文字留在卡片內
    const seen = await p.evaluate(() => {
      const r = document.querySelector('#result .report').cloneNode(true);
      return r.textContent;
    });
    check(`${tag} 報告：不外露內部代碼與工程用語`, !/pending_external_validation|mandala-\d|report-\d|點陣圖/.test(seen), (seen.match(/pending_external_validation|mandala-\d|report-\d|點陣圖/) || []).join());
    const coverPx = await p.evaluate(() => {
      const svg = document.querySelector('.report-cover svg');
      const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
      return Math.min(...[...svg.querySelectorAll(':scope > text')].map((t) => parseFloat(t.getAttribute('font-size')) * scale));
    });
    check(`${tag} 報告封面：文字實際大小至少 10px`, coverPx >= 10, String(coverPx));
    check(`${tag} 反思題：問題文字完整留在卡片內`, await p.evaluate(() =>
      [...document.querySelectorAll('.reflect-item')].every((f) => {
        const a = f.getBoundingClientRect();
        const l = f.querySelector('legend').getBoundingClientRect();
        return l.top > a.top && l.bottom < a.bottom && l.right <= a.right;
      })));
    const item = p.locator('.reflect-item').first();
    check(`${tag} 反思題：回應之前不顯示筆記欄`, (await p.locator('.reflect-item textarea').count()) === 0);
    await item.locator('input[type=radio]').nth(2).check();
    check(`${tag} 反思題：回應之後出現例子與反例兩欄`, (await item.locator('textarea').count()) === 2 && (await p.locator('.reflect-item textarea').count()) === 2);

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
      // 從清單點按位於圖下半部的閘門：圖先捲到頂端，之後仍要把選中的閘門帶到抽屜上方
      const hidden = [];
      for (const g of [19, 54, 38]) {
        await p.locator('.gate-group .pill', { hasText: new RegExp(`^${g}（`) }).tap();
        await p.waitForTimeout(250);
        const r = await p.evaluate(() => {
          const el = document.querySelector('#result .bodygraph .is-selected').getBoundingClientRect();
          return { what: document.querySelector('#result .sheet-current').innerText, top: el.top, bottom: el.bottom, sheetTop: document.querySelector('#result .explorer-panel').getBoundingClientRect().top };
        });
        if (!r.what.includes(`閘門 ${g}`) || r.top < 0 || r.bottom > r.sheetTop) hidden.push(r);
      }
      check(`${tag} 從清單點按圖下半部的閘門：沒有被說明抽屜蓋住`, hidden.length === 0, JSON.stringify(hidden));
      await p.locator('#result g.bg-center[aria-label^="根部中心"] .center-shape').tap();
      // 較慢的手機：另開一頁並放慢 CPU，首次點按時抽屜由收合變展開，選中的部位仍要露出
      const slow = await ctx.newPage();
      await slow.goto(BASE + '#/chart');
      await generate(slow, { tap: true });
      await slow.evaluate(() => document.querySelector('#result-graph').scrollIntoView({ behavior: 'instant' }));
      const cdp = await ctx.newCDPSession(slow);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
      await slow.locator('#result g.bg-center[aria-label^="薦骨中心"] .center-shape').tap();
      const revealed = await slow
        .waitForFunction(() => {
          const el = document.querySelector('#result .bodygraph .is-selected');
          const sheet = document.querySelector('#result .explorer-panel:not(.is-collapsed)');
          if (!el || !sheet) return false;
          const r = el.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= sheet.getBoundingClientRect().top;
        }, null, { timeout: 4000 })
        .then(() => true, () => false);
      check(`${tag} 較慢的裝置點按薦骨中心：選中的部位沒有被說明抽屜蓋住`, revealed);
      await slow.close();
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

    // 改動資料但未重新產生：提示結果已過時；改回原值或重新產生後消失
    check(`${tag} 結果與表單一致時沒有過時提示`, (await p.locator('.stale-notice').count()) === 0);
    await p.fill('#birth-date', '1985-03-15');
    check(`${tag} 改動出生日期後：結果與匯出區都提示仍是舊結果`, (await p.locator('.stale-notice').isVisible()) && (await p.locator('.export-stale').isVisible()) && (await p.locator('.export-subject').innerText()).includes('1990-05-05'));
    // 帶着未重新產生的改動離開再返回：還原的是舊結果，提示必須仍在，不可當成新資料的結果
    await p.evaluate(() => (location.hash = '#/types'));
    await p.waitForFunction(() => !document.querySelector('#birth-date'));
    await p.goBack();
    await p.waitForSelector('#report-h');
    check(`${tag} 改動後離開再返回：保留改動，並仍提示是舊結果`, (await p.inputValue('#birth-date')) === '1985-03-15' && (await p.locator('.stale-notice').isVisible()) && (await p.locator('.export-stale').isVisible()) && (await p.locator('.export-subject').innerText()).includes('1990-05-05'));
    await p.fill('#birth-date', '1990-05-05');
    check(`${tag} 改回原來的日期後：過時提示消失`, (await p.locator('.stale-notice').count()) === 0 && (await p.locator('.export-stale').count()) === 0);
    await p.fill('#birth-date', '1985-03-15');
    await p.click('#regenerate');
    await p.waitForFunction(() => document.querySelector('#result .conversion')?.textContent.includes('1985-03-15 11:20'));
    check(`${tag} 按「用新資料重新產生」後：結果更新，提示消失`, (await p.locator('.stale-notice').count()) === 0);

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
    await b.locator('.reflect-item').first().locator('input[type=radio]').nth(1).check();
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

  // 夏令時間結束、同一時刻出現兩次：選項說明清楚；改動表單後舊選項必須消失，不可畫出錯誤的圖
  for (const { tag, viewport, mobile } of VIEWPORTS) {
    const d = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
    d.on('pageerror', (e) => errors.push(`${tag} ambiguous: ${e.message}`));
    await d.goto(BASE + '#/chart');
    await d.waitForSelector('#birth-date');
    await d.selectOption('#birth-zone', 'America/New_York');
    await d.fill('#birth-date', '2000-10-29');
    await d.fill('#birth-time', '01:30');
    await d.check('#consent-terms');
    await d.click('#generate');
    await d.waitForSelector('.ambiguous');
    const labels = await d.locator('.ambiguous-options button').allInnerTexts();
    check(`${tag} 時刻出現兩次：選項寫明第一次與第二次`, labels.length === 2 && labels[0].includes('第一次') && labels[1].includes('第二次'), labels.join('|'));
    if (OUT) await d.screenshot({ path: `${OUT}/j-${mobile ? 'm' : 'd'}-ambiguous.png` });
    await d.evaluate(() => (location.hash = '#/types'));
    await d.waitForFunction(() => !document.querySelector('#birth-date'));
    await d.goBack();
    await d.waitForSelector('#birth-date');
    check(`${tag} 時刻出現兩次：未選就離開再返回，保留表單而沒有任何結果`, (await d.inputValue('#birth-time')) === '01:30' && (await d.locator('#result').count()) === 0);
    await d.click('#generate');
    await d.waitForSelector('.ambiguous');
    await d.fill('#birth-time', '15:00');
    check(`${tag} 時刻出現兩次：改動時間後舊選項消失`, (await d.locator('.ambiguous').count()) === 0);
    await d.fill('#birth-time', '01:30');
    await d.click('#generate');
    await d.locator('.ambiguous-options button').nth(1).click();
    await d.waitForSelector('#report-h');
    const facts = await d.locator('#result .conversion').innerText();
    check(`${tag} 時刻出現兩次：選第二次後以該次的時差計算`, facts.includes('2000-10-29 01:30') && facts.includes('UTC−05:00') && facts.includes('2000-10-29 06:30 UTC'), facts);
    check(`${tag} 時刻出現兩次：頁面無水平捲動`, await noHorizontalScroll(d));

    // 只知道日期：文案不提及不存在的「輸入時刻」與「時間誤差範圍」
    await d.locator('input[name=timeMode]').nth(2).check();
    await d.click('#generate');
    await d.waitForSelector('#tl-day-h');
    const day = await d.locator('#result').innerText();
    check(`${tag} 只知道日期：不提及輸入時刻或時間誤差範圍`, !day.includes('輸入時刻') && !day.includes('在時間誤差範圍內'));

    // 清除資料後，記憶體中的一份也要清空：離開再返回不可再出現出生資料或結果
    await d.getByRole('button', { name: '清除這部裝置上的資料' }).click();
    await d.evaluate(() => (location.hash = '#/types'));
    await d.waitForFunction(() => !document.querySelector('#birth-date'));
    await d.goBack();
    await d.waitForSelector('#birth-date');
    check(`${tag} 清除資料後離開再返回：沒有還原出生資料、結果或條款同意`, (await d.inputValue('#birth-date')) === '' && (await d.locator('#result').count()) === 0 && (await d.locator('#consent-terms').count()) === 1);

    // 找不到頁面：有標題與出路
    await d.goto(BASE + '#/nonexistent');
    await d.waitForSelector('main .page h1');
    check(`${tag} 找不到頁面：有標題與前往排圖的連結`, (await d.locator('main h1').innerText()).includes('找不到') && (await d.locator('main a[href="#/chart"]').count()) === 1);
    await d.close();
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
