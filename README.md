# Google 搜尋 AI 模式 — 使用者提問右側跳轉列表

> **Google AI Mode Prompt TOC** · 專為 Google 搜尋 AI 模式（`udm=50` / `/aimode`）打造的多輪對話導覽腳本

[![Version](https://img.shields.io/badge/version-2.1.2-blue.svg)](https://github.com/jiajiamomomo/Google-ai-mode-toc)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](https://opensource.org/licenses/MIT)
[![GreasyFork](https://img.shields.io/badge/GreasyFork-安裝腳本-red.svg)](https://greasyfork.org/zh-TW/scripts/608574-google-%E6%90%9C%E5%B0%8B-ai-%E6%A8%A1%E5%BC%8F-%E4%BD%BF%E7%94%A8%E8%80%85%E6%8F%90%E5%95%8F%E5%8F%B3%E5%81%B4%E8%B7%B3%E8%BD%89%E5%88%97%E8%A1%A8)

在 Google AI 模式進行多輪深度追問時，對話往往會拉得很長。本腳本會在頁面右側建立**極簡半透明導覽目錄**，並為頁面中的每一則使用者提問氣泡加上**常駐高亮外框與流水號**，讓你隨時一鍵跳回任何一輪提問。

![Google AI Mode Prompt TOC 效果預覽](./Google-ai-mode-toc.png)

---

## ✨ 功能特色 (Features)

### 🧭 快速導覽與氣泡標記
- **多輪提問目錄**：自動擷取目前對話中的所有使用者提問，點擊項目即可平滑捲動定位並短暫高亮提示；底部提供 `↑`、`↓`（跳至上一則 / 下一則提問）與 `⬇ 最新`（跳至最後一輪），並同步捲動右側列表。
- **提問氣泡常駐編號**：為頁面中的提問氣泡加上藍色外框與右上角流水號（`#1`, `#2`, ...），與右側列表編號同步，長對話中也能快速辨識問題位置。
- **關鍵字篩選**：展開面板後可透過搜尋框即時過濾歷史提問。

### 🎨 極簡互動與自適應外觀
- **懸停展開 / 離開收合**：平時收合為僅顯示標題的極簡膠囊（不顯示任何多餘按鈕、不遮擋閱讀視野）；滑鼠移入自動展開並捲動列表至網頁目前所在的提問項目，移出後自動收合。
- **動態背景色適應**：即時偵測 Google 頁面（淺色 / 深色模式）背景色並自動調整面板底色與文字對比。
- **半透明磨砂質感**：支援 `backdrop-filter: blur` 與 `35%`–`100%` 透明度即時滑桿調整。
- **多語系介面**：支援 **繁體中文 / 简体中文 / English** 一鍵切換，預設自動偵測瀏覽器語系並記憶設定。

### 🛡️ 高相容性與免維護設計
- **視覺化點擊校準**：若 Google 未來改版調整網頁結構，只需點擊 `🎯 點擊校準` 再點選畫面上任一則自己的提問，即可重新學習並記憶結構；隨時可按 `↺ 重設` 恢復預設偵測。
- **嚴格相容 Google CSP**：全程使用純 DOM API 建構介面（不使用 `innerHTML`），符合 `TrustedHTML` 安全規範。
- **樣式隔離與單例防護**：採用 Shadow DOM（`#gai-toc-host`）隔離樣式，並內建重複掛載防護。
- **跨瀏覽器支援**：相容 Chrome、Edge、Firefox（Tampermonkey / Violentmonkey）。

---

## 📦 安裝方式 (Installation)

1. 先於瀏覽器安裝使用者腳本管理器：[Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)。
2. 選擇以下任一方式安裝本腳本：
   - **GreasyFork 安裝（推薦）**：前往 [**GreasyFork 腳本頁面**](https://greasyfork.org/zh-TW/scripts/608574-google-%E6%90%9C%E5%B0%8B-ai-%E6%A8%A1%E5%BC%8F-%E4%BD%BF%E7%94%A8%E8%80%85%E6%8F%90%E5%95%8F%E5%8F%B3%E5%81%B4%E8%B7%B3%E8%BD%89%E5%88%97%E8%A1%A8) 點擊「安裝此腳本」。
   - **從 GitHub 直接安裝**：點擊 [**Raw 腳本連結**](https://raw.githubusercontent.com/jiajiamomomo/Google-ai-mode-toc/main/google-ai-mode-toc.user.js) 由腳本管理器自動識別安裝。
   - **本機手動安裝**：開啟腳本管理器 → 新增腳本 → 貼上 [`google-ai-mode-toc.user.js`](./google-ai-mode-toc.user.js) 內容並儲存。
3. 前往 Google 搜尋並進入 **AI 模式**（網址包含 `udm=50` 或 `/aimode`），即可在頁面右側看到導覽面板。

### 適用網域 (Supported URLs)
- `https://www.google.com/search*`（AI 模式 `udm=50`）
- `https://www.google.com.tw/search*`、`https://www.google.com.hk/search*`、`https://www.google.co.jp/search*` 及各國 Google 網域
- `https://www.google.*/aimode*`

---

## 🚀 操作說明 (Usage)

| 操作 / 控制項 | 說明 |
| :--- | :--- |
| **滑鼠移入 / 移出面板** | 移入自動展開並將列表對齊網頁當前提問項目；離開約 0.2 秒後自動收合（僅保留標題） |
| **快捷鍵 `Alt + Q`** | 手動切換展開 / 收合面板 |
| **按住標題列拖曳** | 自由調整面板位置，位置會自動記憶 |
| **點擊列表項目 / `↑` `↓` / `⬇ 最新`** | 平滑捲動跳轉至指定、上一則、下一則或最新一輪提問，並同步捲動右側列表 |
| **透明度滑桿** | 即時調整面板不透明度（`35%`–`100%`） |
| **🌐 語系按鈕** | 循環切換 繁中 / 简中 / English |
| **`🎯 點擊校準` / `↺ 重設`** | 手動點選網頁提問文字重新校準結構，或清除快取恢復預設偵測 |

---

## ❓ 常見問題 (FAQ)

- **一般使用需要開啟 Chrome DevTools（F12）嗎？**  
  不需要。所有導覽、校準與設定功能皆可直接在頁面面板完成。
- **為什麼清單暫時顯示空白？**  
  請確認目前位於 Google 搜尋 AI 模式（網址含 `udm=50` 或 `/aimode`）。若 Google 剛更新前端結構，可點擊面板中的 `🎯 點擊校準` 並點選畫面上的任一則提問文字即可立即恢復。

<details>
<summary>🛠️ 進階除錯：DevTools Console API（開發者適用）</summary>

可在瀏覽器 `F12` Console 中呼叫 `window.__GAI_TOC__`：
- `window.__GAI_TOC__.inspect()`：輸出目前偵測到的提問節點、命中來源與建議選擇器
- `window.__GAI_TOC__.calibrateFromElement($0)`：以 Elements 面板目前選取的節點（`$0`）進行選擇器校準
- `window.__GAI_TOC__.refresh()`：強制重新掃描頁面並回傳提問陣列

</details>

---

## 📝 版本紀錄 (Changelog)

- **v2.1.2**：展開面板時於底部新增 `↑` / `↓` 上下則跳轉按鈕（同步捲動右側列表）；滑鼠移入展開時自動將列表捲動至網頁當前提問項目。
- **v2.1.1**：移除「收合 / 展開」按鈕並設定收合時僅顯示標題；新增 `@noframes` 與 DOM 單例防護避免重複掛載。
- **v2.1.0**：新增多語系切換（繁中/简中/EN）、半透明磨砂面板與透明度滑桿、動態背景色偵測、滑鼠懸停自動展開/收合。

---

## 📄 授權條款 (License)

本專案採用 [MIT License](https://opensource.org/licenses/MIT) 授權。
