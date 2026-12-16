// 把 dist-artifact 的 CSS 與 JS 內嵌成單一 HTML，輸出兩個檔案：
//   dist-artifact/human-design.html：不含 doctype/head/body 的片段（舊有格式，保留給需要自行包裝的地方）。
//   dist-artifact/index.html：發布到 claude.ai 的完整文件。外框與線上第 5 版由平台加上的外框相同
//   （doctype、字元集、viewport 與安全區域的基本樣式），另加上 lang 與 claude:search 說明。
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'dist-artifact/assets';
const files = readdirSync(dir);
const css = files.filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
const jsFiles = files.filter((f) => f.endsWith('.js'));
if (jsFiles.length !== 1) throw new Error(`預期一個 JS 檔，實際為 ${jsFiles.length}`);
const js = readFileSync(join(dir, jsFiles[0]), 'utf8').replace(/<\/script/gi, '<\\/script');

const TITLE = '人類圖圖解';
const DESCRIPTION = '以互動 BodyGraph 認識人類圖的中心、通道、閘門、類型與內在權威，並可在瀏覽器內依出生資料排圖。';
// claude.ai 用來搜尋與描述這個頁面的文字：只寫頁面本身看得到的內容。
const SEARCH =
  '繁體中文的人類圖（Human Design）互動圖解網站：可點按的 BodyGraph 示意圖逐一說明九個能量中心、36 條通道、64 個閘門，以及類型、策略、內在權威與人生角色。' +
  '用戶輸入出生日期、時間與出生地時區，即可在瀏覽器內排出個人人類圖，閱讀分段報告，並下載 HTML 或複製純文字。' +
  '版面以米白底色、深青色按鈕與幾何線條圖為主，另有閘門輪、規則實驗室、詞彙表與計算驗證頁。又稱人類圖排盤、人類圖計算器、BodyGraph 圖表。';
if (/["<>&]/.test(SEARCH) || SEARCH.length >= 600) throw new Error('claude:search 說明須少於 600 字，且不含 " < > &');

const body = `<div id="root"></div>
<noscript>這個網站的圖像探索需要啟用 JavaScript。</noscript>
<script type="module">
${js}
</script>
`;

const fragment = `<title>${TITLE}</title>
<meta name="description" content="${DESCRIPTION}">
<style>
${css}
</style>
${body}`;
writeFileSync('dist-artifact/human-design.html', fragment);

// 與線上第 5 版相同的平台外框；只多了 lang="zh-Hant-HK"。
const PLATFORM_STYLE =
  ':root{color-scheme:light;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}' +
  'html{scroll-padding-top:env(safe-area-inset-top,0px)}' +
  'body{margin:0;padding:0;font:14px -apple-system,BlinkMacSystemFont,sans-serif;background:#fff;color:#000}' +
  'img{max-width:100%}[hidden]:not([hidden=until-found i]){display:none!important}';
const page = `<!doctype html><html lang="zh-Hant-HK"><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>${PLATFORM_STYLE}</style>
<title>${TITLE}</title>
<meta name="claude:search" content="${SEARCH}">
<meta name="description" content="${DESCRIPTION}">
<style>
${css}
</style>
</head><body>
${body}</body></html>`;
writeFileSync('dist-artifact/index.html', page);

console.log('wrote dist-artifact/human-design.html', (fragment.length / 1024).toFixed(0), 'KB');
console.log('wrote dist-artifact/index.html', (page.length / 1024).toFixed(0), 'KB');
