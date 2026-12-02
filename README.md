# Google 搜尋 AI 模式 - 使用者提問右側跳轉列表 (Google AI Mode Prompt TOC)

專為 **Google 搜尋 AI 模式 (`udm=50` / `/aimode`)** 打造的 Tampermonkey / Violentmonkey 使用者腳本。  
在進行多輪 AI 對話時，自動擷取所有使用者提問，於頁面右側建立半透明可收合的提問目錄，並為頁面中的提問氣泡加上常駐高亮框線與流水號，協助快速回溯與跳轉。

> A Tampermonkey userscript for **Google Search AI Mode (`udm=50` / `/aimode`)** that extracts multi-turn user prompts into a floating, translucent, hover-expandable Table of Contents (TOC) on the right side, with numbered prompt bubble highlights.

![Google AI Mode Prompt TOC 效果預覽](./Google-ai-mode-toc.png)

---

## ✨ 功能特色 (Features)

- **多輪提問右側導覽目錄**  
  自動偵測 Google AI 模式中的每一輪使用者提問，點擊目錄項目即可平滑捲動並高亮定位至該次提問；另提供「⬇ 最新」一鍵跳至最後一輪提問。
- **滑鼠懸停自動展開 / 離開自動收合**  
  預設維持僅顯示標題的精簡收合狀態（不顯示按鈕、不遮擋閱讀視野），滑鼠移入面板自動展開完整目錄與控制項，移出後自動收合；支援拖曳調整面板位置。
- **提問氣泡常駐框線與流水號**  
  為頁面中所有使用者提問氣泡加上藍色外框與右上角流水號（`#1`, `#2`, ...），與右側目錄編號同步，長對話中也能一眼辨識自己問過的問題。
- **多語系介面切換 (繁中 / 简中 / EN)**  
  依瀏覽器語系自動初始化，並可隨時透過面板右上角按鈕切換 **繁體中文**、**简体中文**、**English**（設定自動記憶）。
- **半透明磨砂面板 & 透明度滑桿**  
  支援 `35%`–`100%` 透明度即時調整，搭配背景模糊（`backdrop-filter: blur`），兼顧可讀性與視覺輕盈感。
- **即時背景色偵測 (深色 / 淺色模式自動適應)**  
  動態讀取頁面計算後的背景色，自動調整面板底色與文字對比，無論 Google 使用淺色或深色主題皆能自然融入。
- **視覺化點擊校準**  
  若 Google 未來調整網頁結構導致無法自動抓到提問，可點擊面板中的「🎯 點擊校準」，直接點選頁面上的任一提問文字即可重新學習並記憶選擇器。
- **高相容性與安全性**  
  - 嚴格遵守 Google CSP (`require-trusted-types-for 'script'`)，全程使用純 DOM API 建構介面（不使用 `innerHTML`）。
  - 使用 Shadow DOM (`#gai-toc-host`) 隔離樣式，不受 Google 原生 CSS 影響。
  - 相容 Chrome、Edge、Firefox（含 Tampermonkey / Violentmonkey）。

---

## 📦 安裝方式 (Installation)

1. 在瀏覽器安裝擴充套件：[Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)。
2. 安裝本腳本（擇一方式）：
   - **從 GreasyFork 安裝（推薦）**：前往 [GreasyFork 腳本頁面](https://greasyfork.org/zh-TW/scripts/608574-google-%E6%90%9C%E5%B0%8B-ai-%E6%A8%A1%E5%BC%8F-%E4%BD%BF%E7%94%A8%E8%80%85%E6%8F%90%E5%95%8F%E5%8F%B3%E5%81%B4%E8%B7%B3%E8%BD%89%E5%88%97%E8%A1%A8) 點擊「安裝此腳本」。
   - **從本機檔案安裝**：開啟擴充套件管理面板 → 新增腳本 → 貼上 [`google-ai-mode-toc.user.js`](./google-ai-mode-toc.user.js) 內容並儲存（或將檔案拖曳至支援的安裝頁面）。
3. 前往 Google 搜尋並進入 **AI 模式**（網址包含 `udm=50` 或 `/aimode`），即可在頁面右側看到浮動導覽面板。

### 適用網域 (Supported URLs)
- `https://www.google.com/search*`（AI 模式 `udm=50`）
- `https://www.google.com.tw/search*`、`https://www.google.com.hk/search*`、`https://www.google.co.jp/search*` 及各國 Google 網域
- `https://www.google.*/aimode*`

---

## 🚀 使用說明 (Usage)

- **展開與收合**：將滑鼠移至右側面板（`💬 提問導覽` / `💬 提问导航` / `💬 Prompts`）即可自動展開；滑鼠離開約 0.2 秒後自動收合。
- **快速跳轉**：點擊列表中的任一提問項目，頁面會平滑捲動至該提問並短暫閃爍提示；點擊「`⬇ 最新`」可快速跳至最新一輪提問。
- **調整透明度與語系**：展開面板後，可拖動透明度滑桿（`35%`–`100%`），或點擊語系按鈕切換顯示語言。
- **點擊校準**：若頁面沒有出現任何提問項目，請點擊「`🎯 點擊校準`」，再點選畫面上你自己輸入的其中一段提問文字，腳本會自動分析並記憶結構。若需恢復預設偵測，點擊「`↺ 重設`」。
- **移動位置**：按住面板標題列即可自由拖曳至畫面其他位置。

---

## 🛠️ 進階除錯 (DevTools API)

一般使用者**不需要**開啟開發者工具即可完整使用所有功能。  
若開發者需要檢視偵測狀態或進行手動校準，可在瀏覽器 `F12` Console 中呼叫 `window.__GAI_TOC__`：

- `window.__GAI_TOC__.scan()`：手動觸發重新掃描並回傳偵測到的提問列表
- `window.__GAI_TOC__.calibrateFromElement($0)`：以 DevTools Elements 面板目前選取的節點（`$0`）進行選擇器校準

---

## 📄 授權條款 (License)

本專案採用 [MIT License](https://opensource.org/licenses/MIT) 授權。
