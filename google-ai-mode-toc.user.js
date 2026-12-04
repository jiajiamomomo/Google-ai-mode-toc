// ==UserScript==
// @name         Google 搜尋 AI 模式 - 使用者提問右側跳轉列表
// @namespace    https://tampermonkey.net/
// @version      2.1.2
// @license      MIT
// @description  專為 Google 搜尋 AI 模式 (udm=50 / /aimode) 打造：自動擷取多輪使用者提問、右側半透明跳轉目錄 (支援 繁中/简中/EN 切換與透明度調整)、常駐提問泡泡高亮框線與流水號、視覺化點擊校準
// @author       Antigravity
// @match        https://www.google.com/search*
// @match        https://www.google.com.tw/search*
// @match        https://www.google.com.hk/search*
// @match        https://www.google.co.jp/search*
// @match        https://www.google.com/aimode*
// @match        https://www.google.com.tw/aimode*
// @include      /^https:\/\/(www\.)?google\.[a-z.]+\/(search|aimode).*/
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @noframes
// ==/UserScript==

/*
 * 【整體架構與設計重點】
 * 1. 嚴格遵守 Google CSP (require-trusted-types-for 'script')：
 *    全程不使用 innerHTML / outerHTML / insertAdjacentHTML，所有 UI 皆透過純 DOM API
 *    (`document.createElement` + `textContent`) 建立，避免 TrustedHTML 型別錯誤。
 * 2. 樣式完全隔離 (Shadow DOM)：
 *    將右側跳轉面板掛載於 #gai-toc-host 的 ShadowRoot 內，不受 Google 原生 CSS 覆蓋。
 * 3. 常駐提問泡泡高亮與右上角流水號：
 *    自動定位圓角提問氣泡，常駐加上藍色外框 (.gai-turn-bubble) 與 CSS ::after 流水號 (#1, #2...)，
 *    不注入額外子節點，避免觸發 MutationObserver 或干擾純文字擷取。
 * 4. 四層級使用者提問偵測機制 (由高到低)：
 *    (1) 使用者手動校準選擇器 (透過「🎯 點擊校準」或 DevTools __GAI_TOC__.calibrateFromElement($0))
 *    (2) 已知 Google AI 模式精準選擇器 (如實測確認的 span[jsname="eFVkfb"])
 *    (3) 種子自動學習 (比對 URL ?q= 與追問輸入框送出內容，自動反推並儲存氣泡選擇器)
 *    (4) 視覺氣泡與輪次標題啟發式掃描 (圓角、獨立底色、字級特徵)
 * 5. 避開隱藏舊版容器：
 *    Google AI 模式真實對話位於 [role="main"] / #aim-chrome-initial-inline-async-container，
 *    而頁面中可能殘留不含對話的 #rcnt，因此根容器偵測優先鎖定有實際高度的 [role="main"]。
 *
 * 【使用者免維護指南 (建議於 GreasyFork / OpenUserJS 說明頁附上)】
 * - 若未來 Google 改版更換 DOM 結構或 jsname (例如不再使用 span[jsname="eFVkfb"]) 導致列表空白：
 *   1. 點擊右側面板上的「🎯 點擊校準」，再直接左鍵點一下網頁上的任一「使用者提問」即可重新鎖定。
 *   2. 若想恢復自動偵測，點擊面板上的「↺ 重設」即可清除自訂快取。
 *   3. 進階使用者亦可按 F12 開啟 Chrome DevTools：點擊提問元素 ($0) 後於 Console 執行
 *      __GAI_TOC__.calibrateFromElement($0) 或執行 __GAI_TOC__.inspect() 檢視結構報告。
 * - 快捷鍵：Alt + Q 可快速收合 / 展開右側導覽面板；按住標題列可拖曳位置並自動記憶。
 */

(function () {
    'use strict';

    // 避免於廣告、登入小工具等內嵌 iframe 中重複執行腳本
    if (window.top !== window.self) return;

    // 單例防護：避免因重複安裝或 SPA 重複掛載而產生多個 UI 面板
    if (document.documentElement.dataset.gaiTocLoaded === '1' || document.getElementById('gai-toc-host')) return;
    document.documentElement.dataset.gaiTocLoaded = '1';

    // 持久化儲存鍵名 (同時寫入 Tampermonkey GM 儲存區與 localStorage 作為雙重備援)
    const STORAGE_KEYS = {
        CUSTOM_SELECTOR: 'gai_toc_custom_selector_v2',
        LEARNED_SELECTORS: 'gai_toc_learned_selectors_v2',
        COLLAPSED: 'gai_toc_collapsed_v2',
        POSITION: 'gai_toc_position_v2',
        LANG: 'gai_toc_lang_v2',
        OPACITY: 'gai_toc_opacity_v2',
    };

    // 多語系字典 (繁體中文 / 簡體中文 / English)
    const LANG_ORDER = ['zh-TW', 'zh-CN', 'en'];
    const I18N = {
        'zh-TW': {
            langLabel: '🌐 繁中',
            langTitle: '切換介面語言 (繁中 / 简中 / EN)',
            title: '💬 提問導覽',
            dragTitle: '按住可拖曳移動位置',
            collapse: '收合',
            expand: '展開',
            collapseTitle: '收合 / 展開面板 (快捷鍵 Alt+Q)',
            searchPlaceholder: '篩選提問關鍵字...',
            pickBtn: '🎯 點擊校準',
            pickCancel: '✕ 取消校準',
            pickTitle: '點擊後在網頁上點選任一「使用者提問」，自動綁定選擇器',
            pickBanner: '請將滑鼠移至網頁上的「使用者提問」並點擊左鍵 (按 Esc 取消)',
            pickSuccess: (sel) => `已鎖定選擇器：${sel}`,
            pickFail: '無法推導選擇器，請直接點擊提問文字本身',
            resetBtn: '↺ 重設',
            resetTitle: '清除自訂選擇器並恢復自動偵測',
            resetDone: '已重設選擇器，恢復自動偵測',
            opacityLabel: '透明度',
            opacityTitle: '調整面板背景透明度',
            latestBtn: '⬇ 最新',
            latestTitle: '跳至最新一輪提問',
            prevTitle: '跳至上一則提問',
            nextTitle: '跳至下一則提問',
            modeAuto: '模式：自動偵測',
            modeCustom: (sel) => `自訂：${sel}`,
            modeLearned: (sel) => `自動學習：${sel}`,
            emptyNoTurns: '尚未偵測到提問節點。若畫面已有提問，請點上方「🎯 點擊校準」點一下網頁上的提問文字！',
            emptyNoMatch: '找不到符合篩選條件的提問',
            sourceLabel: '來源',
        },
        'zh-CN': {
            langLabel: '🌐 简中',
            langTitle: '切换界面语言 (繁中 / 简中 / EN)',
            title: '💬 提问导航',
            dragTitle: '按住可拖拽移动位置',
            collapse: '收起',
            expand: '展开',
            collapseTitle: '收起 / 展开面板 (快捷键 Alt+Q)',
            searchPlaceholder: '筛选提问关键词...',
            pickBtn: '🎯 点击校准',
            pickCancel: '✕ 取消校准',
            pickTitle: '点击后在网页上点选任一「用户提问」，自动绑定选择器',
            pickBanner: '请将鼠标移至网页上的「用户提问」并点击左键 (按 Esc 取消)',
            pickSuccess: (sel) => `已锁定选择器：${sel}`,
            pickFail: '无法推导选择器，请直接点击提问文字本身',
            resetBtn: '↺ 重置',
            resetTitle: '清除自定义选择器并恢复自动检测',
            resetDone: '已重置选择器，恢复自动检测',
            opacityLabel: '透明度',
            opacityTitle: '调整面板背景透明度',
            latestBtn: '⬇ 最新',
            latestTitle: '跳至最新一轮提问',
            prevTitle: '跳至上一条提问',
            nextTitle: '跳至下一条提问',
            modeAuto: '模式：自动检测',
            modeCustom: (sel) => `自定义：${sel}`,
            modeLearned: (sel) => `自动学习：${sel}`,
            emptyNoTurns: '尚未检测到提问节点。若页面已有提问，请点上方「🎯 点击校准」点一下网页上的提问文字！',
            emptyNoMatch: '找不到符合筛选条件的提问',
            sourceLabel: '来源',
        },
        en: {
            langLabel: '🌐 EN',
            langTitle: 'Switch UI language (繁中 / 简中 / EN)',
            title: '💬 Prompts',
            dragTitle: 'Drag to move panel',
            collapse: 'Hide',
            expand: 'Show',
            collapseTitle: 'Collapse / Expand (Alt+Q)',
            searchPlaceholder: 'Filter prompts...',
            pickBtn: '🎯 Pick',
            pickCancel: '✕ Cancel',
            pickTitle: 'Click a user prompt on the page to lock its DOM selector',
            pickBanner: 'Hover over any user prompt on the page and left-click (Esc to cancel)',
            pickSuccess: (sel) => `Locked selector: ${sel}`,
            pickFail: 'Could not derive selector; click directly on the prompt text',
            resetBtn: '↺ Reset',
            resetTitle: 'Clear custom selector and restore auto-detection',
            resetDone: 'Selector reset to auto-detection',
            opacityLabel: 'Opacity',
            opacityTitle: 'Adjust panel background opacity',
            latestBtn: '⬇ Latest',
            latestTitle: 'Jump to latest prompt',
            prevTitle: 'Previous prompt',
            nextTitle: 'Next prompt',
            modeAuto: 'Mode: Auto',
            modeCustom: (sel) => `Custom: ${sel}`,
            modeLearned: (sel) => `Learned: ${sel}`,
            emptyNoTurns: 'No prompts detected yet. If prompts are visible, click "🎯 Pick" above and select a prompt!',
            emptyNoMatch: 'No matching prompts found',
            sourceLabel: 'Source',
        },
    };

    function detectDefaultLang() {
        const nav = (navigator.language || '').toLowerCase();
        if (nav.startsWith('zh-tw') || nav.startsWith('zh-hk') || nav.startsWith('zh-mo') || nav.includes('hant')) return 'zh-TW';
        if (nav.startsWith('zh')) return 'zh-CN';
        return 'en';
    }

    function t(key, ...args) {
        const dict = I18N[state.lang] || I18N['zh-TW'];
        const val = dict[key];
        return typeof val === 'function' ? val(...args) : val;
    }

    // 系統 UI 雜訊黑名單：避免將分頁標籤、相關搜尋標題或免責聲明誤判為使用者提問
    const UI_NOISE_PATTERNS = [
        /^AI\s*(模式|Mode|摘要|Overview|Overviews)$/i,
        /^(搜尋結果|Search\s*Results|全部|All|圖片|Images|影片|Videos|新聞|News|地圖|Maps|更多|More)$/i,
        /^(相關問題|相關搜尋|People\s*also\s*ask|Related\s*searches|深入探索|Explore\s*more)$/i,
        /^(參考資料|參考網站|資料來源|Sources?|Links?|顯示全部|Show\s*all|收合|Show\s*less)$/i,
        /^(登入|Sign\s*in|設定|Settings|隱私權|Privacy|服務條款|Terms)$/i,
        /AI\s*回應可能包含錯誤|AI\s*responses\s*may\s*include\s*mistakes/i,
    ];

    // 已知 Google AI 模式 (udm=50) / Wiz 架構之使用者提問節點選擇器 (依精準度排序)
    // 注意：span[jsname="eFVkfb"] 僅包覆純淨提問文字，不會混入外層無障礙前綴「以下是你所說的內容：」與時間戳記
    const KNOWN_PROMPT_SELECTORS = [
        'span[jsname="eFVkfb"]',
        'div.tbIZh.wQN2Jd.Odbbif',
        '[data-is-user-query="true"]',
        '[data-user-query]',
        '[data-query-text]',
        '[data-turn-role="user"]',
        '[data-message-author-role="user"]',
        '[data-attrid*="user_query"]',
    ];

    // =========================================================================
    // 1. 跨環境持久化儲存工具 (相容 GM_* API 與網頁 localStorage)
    // =========================================================================
    const store = {
        get(key, fallback) {
            try {
                if (typeof GM_getValue === 'function') {
                    const val = GM_getValue(key, undefined);
                    if (val !== undefined) return JSON.parse(val);
                }
                const raw = localStorage.getItem(key);
                return raw !== null ? JSON.parse(raw) : fallback;
            } catch {
                return fallback;
            }
        },
        set(key, value) {
            try {
                const serialized = JSON.stringify(value);
                if (typeof GM_setValue === 'function') GM_setValue(key, serialized);
                localStorage.setItem(key, serialized);
            } catch (err) {
                console.warn('[GAI-TOC] 儲存設定失敗:', err);
            }
        },
        remove(key) {
            try {
                if (typeof GM_setValue === 'function') GM_setValue(key, undefined);
                localStorage.removeItem(key);
            } catch { /* ignore */ }
        }
    };

    // =========================================================================
    // 2. TrustedHTML 安全 DOM 建構器 (取代 innerHTML，確保通過 Google CSP 檢查)
    // =========================================================================
    function h(tag, attrs = {}, ...children) {
        const elem = document.createElement(tag);
        for (const [k, v] of Object.entries(attrs || {})) {
            if (v === null || v === undefined || v === false) continue;
            if (k === 'className') {
                elem.className = v;
            } else if (k === 'style' && typeof v === 'object') {
                Object.assign(elem.style, v);
            } else if (k.startsWith('on') && typeof v === 'function') {
                // 例如 onClick -> 綁定 click 事件監聽器
                elem.addEventListener(k.slice(2).toLowerCase(), v);
            } else if (k === 'dataset' && typeof v === 'object') {
                for (const [dk, dv] of Object.entries(v)) elem.dataset[dk] = dv;
            } else {
                elem.setAttribute(k, String(v));
            }
        }
        for (const child of children.flat()) {
            if (child === null || child === undefined || child === false) continue;
            // 文字內容統一透過 createTextNode 插入，完全杜絕 XSS 與 TrustedHTML 錯誤
            elem.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
        }
        return elem;
    }

    // =========================================================================
    // 3. 腳本執行期全域狀態
    // =========================================================================
    const state = {
        active: false,                                                 // 目前分頁是否處於 Google AI 模式
        lang: store.get(STORAGE_KEYS.LANG, detectDefaultLang()),       // 介面語系 ('zh-TW' | 'zh-CN' | 'en')
        opacity: Math.min(1, Math.max(0.35, Number(store.get(STORAGE_KEYS.OPACITY, 0.86)) || 0.86)), // 面板半透明程度
        collapsed: true,                                               // 預設收合，滑鼠移入自動展開、離開自動收合
        dragging: false,                                               // 是否正在拖曳面板
        hoverCollapseTimer: null,                                      // 滑鼠離開後的延遲收合計時器
        customSelector: store.get(STORAGE_KEYS.CUSTOM_SELECTOR, ''),   // 手動校準鎖定的選擇器
        learnedSelectors: store.get(STORAGE_KEYS.LEARNED_SELECTORS, []), // 自動學習選擇器陣列
        seedQueries: new Set(),                                        // 已知提問文字集合 (小寫正規化)
        turns: [],                                                     // 目前擷取到的提問陣列 [{ id, index, text, el, source }]
        lastSignature: '',                                             // 用於比對提問清單是否異動，避免無意義重繪
        activeTurnIndex: -1,                                           // 目前視窗捲動位置對應的提問輪次
        filterKeyword: '',                                             // 右側搜尋框的關鍵字篩選條件
        pickingMode: false,                                            // 是否正在執行「🎯 點擊校準」拾取模式
        pickerHoverEl: null,                                           // 拾取模式中滑鼠當前懸停預覽的網頁元素
        hostEl: null,                                                  // 掛載於 document.body 的 Shadow DOM 宿主元素
        shadow: null,                                                  // ShadowRoot 參考
        refs: {},                                                      // UI 內部元件快取參考
        scanTimer: null,                                               // 防抖掃描計時器 ID
        lastScanTime: 0,                                               // 上次執行掃描的時間戳記
    };

    // =========================================================================
    // 4. AI 模式偵測與主對話容器定位
    // =========================================================================
    function isGoogleAIMode() {
        const params = new URLSearchParams(window.location.search);
        if (params.get('udm') === '50') return true;
        if (window.location.pathname.startsWith('/aimode')) return true;

        // 備援：透過導覽列目前選中分頁的文字判斷 (處理 SPA 無換頁切換分頁的情況)
        const activeTab = document.querySelector(
            '[role="navigation"] [aria-current="page"], [role="navigation"] [aria-selected="true"], div[role="tab"][aria-selected="true"]'
        );
        return !!(activeTab && /^AI\s*(模式|Mode)$/i.test((activeTab.textContent || '').trim()));
    }

    /**
     * 取得 Google AI 模式的真實對話根容器。
     * 注意：實測 Google AI 模式頁面同時存在空的/傳統搜尋用的 #rcnt，而真實 AI 對話在 [role="main"] 內，
     * 因此必須將 [role="main"] 與 #aim-chrome-initial-inline-async-container 排在最前面，且確認高度 > 0。
     */
    function getConversationRoot() {
        const candidates = [
            document.querySelector('[role="main"]'),
            document.querySelector('#aim-chrome-initial-inline-async-container'),
            document.querySelector('main'),
            document.querySelector('#main'),
            document.querySelector('#rcnt'),
            document.querySelector('#center_col'),
            document.body,
        ];
        return (
            candidates.find((el) => el && el.getBoundingClientRect().height > 0) ||
            candidates.find(Boolean) ||
            document.body
        );
    }

    /**
     * 從提問節點中提取乾淨的可見純文字，自動剔除：
     * - 內部按鈕 (button)、圖示 (svg)、樣式/腳本標籤
     * - aria-hidden="true" 與 display:none / visibility:hidden 節點
     * - 螢幕閱讀器專用的 1px 裁切隱藏文字 (clip: rect(1px, 1px, 1px, 1px))
     */
    function extractCleanText(el) {
        if (!el) return '';
        if (!el.querySelector('button, svg, style, script, [aria-hidden="true"]')) {
            return (el.textContent || '').replace(/\s+/g, ' ').trim();
        }
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
                const parent = node.parentElement;
                if (!parent) return NodeFilter.FILTER_REJECT;
                if (parent.closest('button, svg, style, script, noscript, [aria-hidden="true"], #gai-toc-host')) {
                    return NodeFilter.FILTER_REJECT;
                }
                const cs = window.getComputedStyle(parent);
                if (cs.display === 'none' || cs.visibility === 'hidden') return NodeFilter.FILTER_REJECT;
                if (cs.clip === 'rect(1px, 1px, 1px, 1px)' || cs.clipPath === 'inset(50%)') return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            }
        });
        const parts = [];
        let n;
        while ((n = walker.nextNode())) {
            const t = n.nodeValue.trim();
            if (t) parts.push(t);
        }
        return parts.join(' ').replace(/\s+/g, ' ').trim();
    }

    function normalizeText(str) {
        return (str || '').replace(/\s+/g, ' ').trim().toLowerCase();
    }

    /**
     * 嚴格過濾候選元素，確保不會誤抓搜尋框、導覽分頁、建議追問膠囊或 AI 長篇回答內容
     */
    function isValidPromptElement(el, { allowLong = false } = {}) {
        if (!el || !(el instanceof HTMLElement)) return false;
        if (el.id === 'gai-toc-host' || el.closest('#gai-toc-host')) return false;

        // 排除表單元件、可編輯輸入區、連結、按鈕與頁面頁首/導覽列/頁尾
        if (el.matches('input, textarea, select, option, button, a, script, style, nav, header, footer')) return false;
        if (el.getAttribute('contenteditable') === 'true') return false;
        if (['button', 'tab', 'link'].includes(el.getAttribute('role'))) return false;
        if (el.closest('header, nav, footer, form, [role="search"], [role="navigation"], [role="tablist"], [role="dialog"], [role="listbox"], [role="menu"], button, [role="button"], a[href]')) {
            return false;
        }

        // 排除幾何尺寸過小或 CSS 隱藏的元素
        const rect = el.getBoundingClientRect();
        if (rect.width < 16 || rect.height < 12) return false;
        const cs = window.getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
        if (cs.clip === 'rect(1px, 1px, 1px, 1px)') return false;

        // 排除橫向捲動的「建議追問膠囊列」(高度通常 < 48px 且外層有 overflow-x: auto/scroll)
        const scrollWrap = el.parentElement && el.parentElement.parentElement;
        if (scrollWrap) {
            const pcs = window.getComputedStyle(el.parentElement);
            const gpcs = window.getComputedStyle(scrollWrap);
            if ((pcs.overflowX === 'auto' || pcs.overflowX === 'scroll' || gpcs.overflowX === 'auto' || gpcs.overflowX === 'scroll') && rect.height < 48) {
                return false;
            }
        }

        // 排除包含多段 Markdown 結構 (p/ul/ol/table/pre/blockquote) 或外部超連結的 AI 回答區塊
        if (el.querySelectorAll('p, ul, ol, table, pre, blockquote').length > 1) return false;
        if (el.querySelectorAll('a[href^="http"]').length > 0) return false;

        const text = extractCleanText(el);
        if (!text || (!allowLong && text.length > 600)) return false;
        if (UI_NOISE_PATTERNS.some((re) => re.test(text))) return false;

        return true;
    }

    // =========================================================================
    // 5. 選擇器推導與驗證引擎 (供種子學習、點擊校準與 DevTools $0 共用)
    // =========================================================================
    function buildElementSelectorCandidates(targetEl) {
        const candidates = [];
        let curr = targetEl;
        const baseText = normalizeText(extractCleanText(targetEl));

        // 沿著文字完全相同的祖先鏈向上回溯最多 4 層，優先尋找穩定的 jsname 與完整 class 組合
        for (let depth = 0; depth < 4 && curr && curr !== document.body; depth++) {
            if (normalizeText(extractCleanText(curr)) !== baseText) break;
            const tag = curr.tagName.toLowerCase();

            // 優先 1：Google Wiz 模板屬性 jsname (跨版本相對穩定，例如 span[jsname="eFVkfb"])
            const jsname = curr.getAttribute('jsname');
            if (jsname && /^[A-Za-z0-9_]+$/.test(jsname)) {
                candidates.push(`${tag}[jsname="${CSS.escape(jsname)}"]`);
            }

            // 優先 2：語意標題角色 + 層級 + Class
            const role = curr.getAttribute('role');
            const ariaLevel = curr.getAttribute('aria-level');
            const classList = Array.from(curr.classList).filter(
                (c) => c && c.length >= 2 && !/^(active|focus|hover|selected|hidden|gai-)/i.test(c)
            );

            if (role === 'heading' && ariaLevel && classList.length > 0) {
                candidates.push(`${tag}[role="heading"][aria-level="${CSS.escape(ariaLevel)}"].${classList.map((c) => CSS.escape(c)).join('.')}`);
            }

            // 優先 3：元素本身的 Class 組合
            if (classList.length >= 1) {
                candidates.push(`${tag}.${classList.slice(0, 4).map((c) => CSS.escape(c)).join('.')}`);
            }

            // 優先 4：父層特徵 + 子層第一 Class 組合
            const parent = curr.parentElement;
            if (parent && parent !== document.body) {
                const pTag = parent.tagName.toLowerCase();
                const pJsname = parent.getAttribute('jsname');
                const pClasses = Array.from(parent.classList).filter((c) => c && c.length >= 2);
                if (pJsname && classList.length > 0) {
                    candidates.push(`${pTag}[jsname="${CSS.escape(pJsname)}"] > ${tag}.${CSS.escape(classList[0])}`);
                } else if (pClasses.length > 0 && classList.length > 0) {
                    candidates.push(`${pTag}.${CSS.escape(pClasses[0])} > ${tag}.${CSS.escape(classList[0])}`);
                }
            }
            curr = curr.parentElement;
        }
        return [...new Set(candidates)];
    }

    // 去除父子層同時命中且文字相同的冗餘節點
    function deduplicateNestedElements(elements) {
        const result = [];
        for (const el of elements) {
            const exists = result.some((existing) => {
                if (existing === el) return true;
                if (existing.contains(el) || el.contains(existing)) {
                    return normalizeText(extractCleanText(existing)) === normalizeText(extractCleanText(el));
                }
                return false;
            });
            if (!exists) result.push(el);
        }
        return result;
    }

    /**
     * 驗證候選選擇器是否合格：
     * 1. 至少命中 1 筆且不超過 80 筆 (避免選到全頁通用 div)
     * 2. 若有參考元素 (referenceEl)，必須包含該元素且所有命中節點的字級差距 <= 4px (確保不會混抓 AI 回答標題)
     */
    function validatePromptSelector(selector, referenceEl, root) {
        if (!selector) return null;
        let rawList;
        try {
            rawList = Array.from(root.querySelectorAll(selector));
        } catch {
            return null;
        }
        const validMatches = deduplicateNestedElements(rawList.filter((el) => isValidPromptElement(el)));
        if (validMatches.length === 0 || validMatches.length > 80) return null;

        if (referenceEl) {
            const refHit = validMatches.some(
                (m) => m === referenceEl || m.contains(referenceEl) || referenceEl.contains(m)
            );
            if (!refHit) return null;

            const refStyle = window.getComputedStyle(referenceEl);
            const inconsistent = validMatches.some((m) => {
                const ms = window.getComputedStyle(m);
                return Math.abs(parseFloat(ms.fontSize) - parseFloat(refStyle.fontSize)) > 4;
            });
            if (inconsistent) return null;
        }
        return validMatches;
    }

    // =========================================================================
    // 6. 種子學習與視覺啟發式備援偵測
    // =========================================================================
    function syncUrlSeedQuery() {
        const q = new URLSearchParams(window.location.search).get('q');
        if (q && q.trim()) state.seedQueries.add(normalizeText(q));
    }

    // 依據 URL ?q= 或追問送出的文字，在頁面反查對應氣泡並推導可推廣至全對話的選擇器
    function learnFromSeeds(root) {
        syncUrlSeedQuery();
        if (state.seedQueries.size === 0) return;

        const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
        const seedElements = [];
        let node;
        while ((node = walker.nextNode())) {
            if (!(node instanceof HTMLElement) || node.children.length > 6) continue;
            const txt = normalizeText(extractCleanText(node));
            if (txt && state.seedQueries.has(txt) && isValidPromptElement(node)) {
                seedElements.push(node);
            }
        }

        let updated = false;
        for (const seedEl of deduplicateNestedElements(seedElements)) {
            let bubbleEl = seedEl;
            // 向上停在帶 jsname 或圓角膠囊背景的氣泡節點，避免一路回溯到過於寬泛的外層列
            while (
                bubbleEl.parentElement &&
                bubbleEl.parentElement !== root &&
                normalizeText(extractCleanText(bubbleEl.parentElement)) === normalizeText(extractCleanText(seedEl)) &&
                isValidPromptElement(bubbleEl.parentElement)
            ) {
                const cs = window.getComputedStyle(bubbleEl);
                const hasPillBg =
                    parseFloat(cs.borderTopLeftRadius) >= 10 &&
                    cs.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
                    cs.backgroundColor !== 'transparent';
                if (bubbleEl.hasAttribute('jsname') || hasPillBg) break;
                bubbleEl = bubbleEl.parentElement;
            }

            for (const cand of buildElementSelectorCandidates(bubbleEl)) {
                if (validatePromptSelector(cand, bubbleEl, root)) {
                    if (!state.learnedSelectors.includes(cand)) {
                        state.learnedSelectors.unshift(cand);
                        state.learnedSelectors = state.learnedSelectors.slice(0, 4);
                        updated = true;
                        console.info('[GAI-TOC] 自動學習到目前 AI 模式提問選擇器:', cand);
                    }
                    break;
                }
            }
        }
        if (updated) store.set(STORAGE_KEYS.LEARNED_SELECTORS, state.learnedSelectors);
    }

    // 結構與視覺特徵啟發式掃描 (當尚無任何已知選擇器或種子命中時使用)
    function detectByVisualHeuristics(root) {
        const rootRect = root.getBoundingClientRect();
        const bodyBg = window.getComputedStyle(document.body).backgroundColor;
        const candidates = [];

        for (const el of root.querySelectorAll('div, h1, h2, [role="heading"]')) {
            if (!isValidPromptElement(el) || el.children.length > 4) continue;
            const rect = el.getBoundingClientRect();
            const cs = window.getComputedStyle(el);
            const radius = parseFloat(cs.borderTopLeftRadius) || 0;
            const bg = cs.backgroundColor;
            const hasDistinctBg = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' && bg !== bodyBg;

            const isBubble = radius >= 12 && hasDistinctBg && rect.width < rootRect.width * 0.88 && rect.height >= 24 && rect.height <= 260;
            const isTurnTitle =
                (el.tagName === 'H1' ||
                    (el.getAttribute('role') === 'heading' && el.getAttribute('aria-level') === '1') ||
                    ((el.tagName === 'H2' || el.getAttribute('aria-level') === '2') && parseFloat(cs.fontSize) >= 20)) &&
                !el.previousElementSibling?.matches('p, ul, ol, h2, h3');

            if (isBubble || isTurnTitle) candidates.push(el);
        }
        return deduplicateNestedElements(candidates);
    }

    // =========================================================================
    // 7. 四層級串聯擷取使用者提問，並依 DOM 文件由上而下順序排列
    // =========================================================================
    function collectUserTurns() {
        const root = getConversationRoot();
        const collected = new Map();

        // 若祖先或後代節點已被收錄，跳過以避免同一輪提問被重複計算
        const addElements = (els, sourceTag) => {
            for (const el of els) {
                if (!isValidPromptElement(el)) continue;
                let skip = false;
                for (const existing of collected.keys()) {
                    if (existing === el || existing.contains(el) || el.contains(existing)) {
                        skip = true;
                        break;
                    }
                }
                if (!skip) collected.set(el, sourceTag);
            }
        };

        // 第 1 層：使用者透過「🎯 點擊校準」或 DevTools 指定的選擇器
        if (state.customSelector) {
            try {
                const customEls = deduplicateNestedElements(
                    Array.from(root.querySelectorAll(state.customSelector)).filter((el) =>
                        isValidPromptElement(el, { allowLong: true })
                    )
                );
                addElements(customEls, 'custom');
            } catch (err) {
                console.warn('[GAI-TOC] 自訂選擇器語法錯誤:', state.customSelector, err);
            }
        }

        if (collected.size === 0) {
            // 第 2 層：已知精準屬性選擇器 (一命中即停止，避免外層容器混入重複文字)
            for (const sel of KNOWN_PROMPT_SELECTORS) {
                try {
                    const matched = Array.from(root.querySelectorAll(sel));
                    if (matched.length > 0) {
                        addElements(matched, `known(${sel})`);
                        if (collected.size > 0) break;
                    }
                } catch { /* ignore */ }
            }

            // 第 3 層：種子學習選擇器
            if (collected.size === 0) {
                learnFromSeeds(root);
                for (const sel of state.learnedSelectors) {
                    const matched = validatePromptSelector(sel, null, root);
                    if (matched && matched.length > 0) {
                        addElements(matched, `learned(${sel})`);
                        if (collected.size > 0) break;
                    }
                }
            }

            // 第 4 層：視覺氣泡與標題啟發式掃描
            if (collected.size === 0) {
                addElements(detectByVisualHeuristics(root), 'heuristic');
            }
        }

        // 使用 compareDocumentPosition 確保清單嚴格依照網頁由上往下的真實順序
        const sortedEls = Array.from(collected.keys()).sort((a, b) =>
            a === b ? 0 : a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
        );

        const finalTurns = [];
        for (const el of sortedEls) {
            const text = extractCleanText(el);
            if (!text) continue;
            const prev = finalTurns[finalTurns.length - 1];
            if (prev && normalizeText(prev.text) === normalizeText(text)) {
                if (Math.abs(el.getBoundingClientRect().top - prev.el.getBoundingClientRect().top) < 40) continue;
            }
            const index = finalTurns.length + 1;
            if (!el.dataset.gaiTocId) el.dataset.gaiTocId = `gai-turn-${index}`;
            finalTurns.push({ id: el.dataset.gaiTocId, index, text, el, source: collected.get(el) });
        }
        return finalTurns;
    }

    // =========================================================================
    // 8. 永久提問泡泡高亮框線、右上角流水號徽章 & 滾動跳轉
    // =========================================================================
    const PAGE_HIGHLIGHT_CSS = `
        /* 為所有使用者提問泡泡常駐啟用藍色高亮框線 */
        .gai-turn-bubble {
            outline: 2px solid #2979ff !important;
            outline-offset: 2px !important;
        }
        .gai-turn-bubble-rel {
            position: relative !important;
        }
        /* 右上角流水號徽章 (使用 CSS ::after 偽元素，不寫入 DOM 子節點，避免觸發 MutationObserver 或污染文字) */
        .gai-turn-bubble[data-gai-turn-label]::after {
            content: attr(data-gai-turn-label);
            position: absolute;
            top: -10px;
            right: 10px;
            z-index: 10;
            padding: 2px 7px;
            border-radius: 999px;
            background: #2979ff;
            color: #ffffff;
            font-family: "Google Sans", Roboto, Arial, sans-serif;
            font-size: 11px;
            font-weight: 700;
            line-height: 1.3;
            letter-spacing: 0.2px;
            box-shadow: 0 2px 6px rgba(0, 0, 0, 0.28);
            pointer-events: none;
        }
        /* 若提問泡泡本身設有 overflow: hidden，將流水號貼齊右上角內緣避免被裁切 */
        .gai-turn-bubble.gai-turn-bubble-clipped[data-gai-turn-label]::after {
            top: 3px;
            right: 8px;
        }
        /* 點擊右側跳轉列表後，給予目標泡泡短暫外發光聚焦效果 */
        .gai-turn-bubble.gai-turn-jump-flash {
            box-shadow: 0 0 0 5px rgba(41, 121, 255, 0.38) !important;
            transition: box-shadow 0.25s ease !important;
        }
    `;

    // 注入全頁高亮樣式表 (使用 textContent，完全相容 TrustedHTML CSP)
    function ensurePageStyles() {
        if (document.getElementById('gai-toc-page-styles')) return;
        const styleEl = document.createElement('style');
        styleEl.id = 'gai-toc-page-styles';
        styleEl.textContent = PAGE_HIGHLIGHT_CSS;
        (document.head || document.documentElement).appendChild(styleEl);
    }

    // 從純文字節點 (例如 span[jsname="eFVkfb"]) 向上尋找真正具備圓角背景的「提問泡泡」外框容器
    function getBubbleElement(el) {
        if (!el || !(el instanceof HTMLElement)) return el;
        let curr = el;
        const baseText = normalizeText(extractCleanText(el));
        let bestBubble = el;

        for (let depth = 0; depth < 5 && curr && curr !== document.body; depth++) {
            const currText = normalizeText(extractCleanText(curr));
            if (currText !== baseText) break;

            const cs = window.getComputedStyle(curr);
            const radius = parseFloat(cs.borderTopLeftRadius) || 0;
            const bg = cs.backgroundColor;
            const hasDistinctBg = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
            if (radius >= 10 && hasDistinctBg) {
                bestBubble = curr;
            }
            curr = curr.parentElement;
        }
        return bestBubble;
    }

    // 同步為頁面上所有提問泡泡加上常駐高亮框線與右上角流水號 (#1, #2...)
    function syncBubbleHighlights(turns) {
        ensurePageStyles();
        const activeBubbles = new Set();

        for (const turn of turns) {
            const bubble = getBubbleElement(turn.el);
            if (!bubble || !document.contains(bubble)) continue;
            activeBubbles.add(bubble);
            turn.bubbleEl = bubble;

            const cs = window.getComputedStyle(bubble);
            bubble.classList.add('gai-turn-bubble');
            if (cs.position === 'static') {
                bubble.classList.add('gai-turn-bubble-rel');
            }
            const isClipped = cs.overflow === 'hidden' || cs.overflowY === 'hidden' || cs.overflowX === 'hidden';
            bubble.classList.toggle('gai-turn-bubble-clipped', isClipped);
            bubble.setAttribute('data-gai-turn-label', `#${turn.index}`);
        }

        // 清除已不在列表中的舊元素標記
        document.querySelectorAll('.gai-turn-bubble').forEach((el) => {
            if (!activeBubbles.has(el)) {
                el.classList.remove('gai-turn-bubble', 'gai-turn-bubble-rel', 'gai-turn-bubble-clipped', 'gai-turn-jump-flash');
                el.removeAttribute('data-gai-turn-label');
            }
        });
    }

    function getScrollableAncestor(el) {
        let curr = el ? el.parentElement : null;
        while (curr && curr !== document.body && curr !== document.documentElement) {
            const overflowY = window.getComputedStyle(curr).overflowY;
            if ((overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') && curr.scrollHeight > curr.clientHeight + 24) {
                return curr;
            }
            curr = curr.parentElement;
        }
        return document.scrollingElement || document.documentElement;
    }

    function jumpToTurn(turn) {
        if (!turn || !turn.el || !document.contains(turn.el)) {
            scanAndRender(true);
            return;
        }
        const target = turn.bubbleEl && document.contains(turn.bubbleEl) ? turn.bubbleEl : getBubbleElement(turn.el);
        const scroller = getScrollableAncestor(target);
        const stickyHeaderOffset = 92; // 預留 Google 頂部固定搜尋列高度，避免跳轉後文字被遮擋

        if (scroller === document.scrollingElement || scroller === document.documentElement || scroller === document.body) {
            const top = target.getBoundingClientRect().top + window.scrollY - stickyHeaderOffset;
            window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
        } else {
            const top = scroller.scrollTop + (target.getBoundingClientRect().top - scroller.getBoundingClientRect().top) - stickyHeaderOffset;
            scroller.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
        }

        // 目標提問泡泡短暫顯示外發光聚焦效果 (1.6 秒後移除發光，常駐藍色框線仍維持開啟)
        target.classList.add('gai-turn-jump-flash');
        setTimeout(() => {
            target.classList.remove('gai-turn-jump-flash');
        }, 1600);

        setActiveTurn(turn.index);
        scrollTocListToActive(turn.index);
    }

    function jumpRelativeTurn(delta) {
        if (!state.turns.length) return;
        if (!state.activeTurnIndex || state.activeTurnIndex < 1 || state.activeTurnIndex > state.turns.length) {
            updateActiveTurnOnScroll();
        }
        const current = state.activeTurnIndex || 1;
        const targetIndex = Math.min(state.turns.length, Math.max(1, current + delta));
        const targetTurn = state.turns.find((t) => t.index === targetIndex) || state.turns[targetIndex - 1];
        if (targetTurn) jumpToTurn(targetTurn);
    }

    // 根據目前可視區域頂部 150px 基準線，自動將右側對應的提問項目標記為 active
    function updateActiveTurnOnScroll() {
        if (!state.active || state.turns.length === 0) return;
        let bestIdx = 1;
        for (const t of state.turns) {
            if (document.contains(t.el) && t.el.getBoundingClientRect().top <= 150) bestIdx = t.index;
        }
        setActiveTurn(bestIdx);
    }

    function setActiveTurn(index) {
        if (state.activeTurnIndex === index) return;
        state.activeTurnIndex = index;
        if (!state.refs.list) return;
        state.refs.list.querySelectorAll('.toc-item').forEach((item) => {
            item.classList.toggle('active', Number(item.dataset.index) === index);
        });
    }

    function scrollTocListToActive(index, behavior = 'smooth') {
        const listEl = state.refs.list;
        if (!listEl) return;
        const activeItem = listEl.querySelector(`.toc-item[data-index="${index}"]`);
        if (!activeItem) return;
        const listRect = listEl.getBoundingClientRect();
        const itemRect = activeItem.getBoundingClientRect();
        if (itemRect.top < listRect.top) {
            listEl.scrollTo({
                top: listEl.scrollTop + (itemRect.top - listRect.top) - 6,
                behavior,
            });
        } else if (itemRect.bottom > listRect.bottom) {
            listEl.scrollTo({
                top: listEl.scrollTop + (itemRect.bottom - listRect.bottom) + 6,
                behavior,
            });
        }
    }

    // =========================================================================
    // 9. 視覺化元素拾取器 (點擊「🎯 點擊校準」後於網頁上直接點選提問)
    // =========================================================================
    function toggleVisualPicker(forceState) {
        const next = typeof forceState === 'boolean' ? forceState : !state.pickingMode;
        state.pickingMode = next;
        if (state.refs.pickBtn) {
            state.refs.pickBtn.classList.toggle('picking', next);
            state.refs.pickBtn.textContent = next ? t('pickCancel') : t('pickBtn');
        }
        if (state.refs.statusBanner) {
            state.refs.statusBanner.textContent = next ? t('pickBanner') : '';
            state.refs.statusBanner.style.display = next ? 'block' : 'none';
        }
        const method = next ? 'addEventListener' : 'removeEventListener';
        if (!next) clearPickerHover();
        // 使用 capture 階段攔截，避免點擊提問文字時觸發網頁原生事件
        document[method]('mousemove', onPickerMouseMove, true);
        document[method]('click', onPickerClick, true);
        document[method]('keydown', onPickerKeyDown, true);
    }

    function clearPickerHover() {
        if (state.pickerHoverEl) {
            state.pickerHoverEl.style.outline = state.pickerHoverEl.dataset.gaiOrigOutline || '';
            state.pickerHoverEl.style.outlineOffset = state.pickerHoverEl.dataset.gaiOrigOffset || '';
            delete state.pickerHoverEl.dataset.gaiOrigOutline;
            delete state.pickerHoverEl.dataset.gaiOrigOffset;
            state.pickerHoverEl = null;
        }
    }

    function onPickerMouseMove(e) {
        if (!state.pickingMode) return;
        const target = e.target;
        if (!(target instanceof HTMLElement) || target.closest('#gai-toc-host')) return clearPickerHover();
        if (target === state.pickerHoverEl) return;
        clearPickerHover();
        state.pickerHoverEl = target;
        target.dataset.gaiOrigOutline = target.style.outline || '';
        target.dataset.gaiOrigOffset = target.style.outlineOffset || '';
        target.style.outline = '2px dashed #ea4335';
        target.style.outlineOffset = '3px';
    }

    function onPickerClick(e) {
        if (!state.pickingMode) return;
        const target = e.target;
        if (target instanceof HTMLElement && target.closest('#gai-toc-host')) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        clearPickerHover();
        toggleVisualPicker(false);

        if (!(target instanceof HTMLElement)) return;
        const root = getConversationRoot();
        const candidates = buildElementSelectorCandidates(target);
        const chosen = candidates.find((sel) => validatePromptSelector(sel, target, root)) || candidates[0] || '';
        if (chosen) {
            state.customSelector = chosen;
            store.set(STORAGE_KEYS.CUSTOM_SELECTOR, chosen);
            console.info('[GAI-TOC] 🎯 已鎖定選擇器:', chosen, '目標節點:', target);
            showStatusToast(t('pickSuccess', chosen));
            scanAndRender(true);
        } else {
            showStatusToast(t('pickFail'));
        }
    }

    function onPickerKeyDown(e) {
        if (e.key === 'Escape' && state.pickingMode) {
            e.preventDefault();
            toggleVisualPicker(false);
        }
    }

    function showStatusToast(msg) {
        if (!state.refs.statusBanner) return;
        state.refs.statusBanner.textContent = msg;
        state.refs.statusBanner.style.display = 'block';
        setTimeout(() => {
            if (!state.pickingMode && state.refs.statusBanner) state.refs.statusBanner.style.display = 'none';
        }, 3200);
    }

    // =========================================================================
    // 10. Shadow DOM 右側懸浮面板建構、背景色/半透明同步與多語系切換
    // =========================================================================
    // 即時讀取 Google AI 模式畫面的真實背景色 RGB，確保面板底色與網頁完全一致
    function getPageBackgroundInfo() {
        const sources = [
            document.querySelector('[role="main"]'),
            document.querySelector('#main'),
            document.body,
            document.documentElement,
        ];
        for (const el of sources) {
            if (!el) continue;
            const bg = window.getComputedStyle(el).backgroundColor;
            const m = bg && bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
            if (m) {
                const alpha = m[4] === undefined ? 1 : Number(m[4]);
                if (alpha > 0.05) {
                    const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
                    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
                    return { r, g, b, isDark: lum < 128 };
                }
            }
        }
        const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        return prefersDark ? { r: 31, g: 31, b: 31, isDark: true } : { r: 255, g: 255, b: 255, isDark: false };
    }

    const SHADOW_CSS = `
        :host { all: initial; position: fixed; top: 88px; right: 16px; z-index: 2147483640; font-family: "Google Sans", Roboto, "Noto Sans TC", "Microsoft JhengHei", Arial, sans-serif; color-scheme: light dark; }
        .panel {
            --panel-opacity: 0.86;
            --bg: rgba(255, 255, 255, var(--panel-opacity));
            --bg-subtle: rgba(248, 249, 250, var(--panel-opacity));
            --bg-hover: rgba(0, 0, 0, 0.06);
            --bg-active: rgba(26, 115, 232, 0.14);
            --text: #1f1f1f;
            --text-muted: #5f6368;
            --accent: #1a73e8;
            --border: rgba(0, 0, 0, 0.12);
            --shadow: 0 6px 24px rgba(32, 33, 36, 0.14);
            width: 288px;
            max-height: calc(100vh - 120px);
            background: var(--bg);
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            color: var(--text);
            border: 1px solid var(--border);
            border-radius: 16px;
            box-shadow: var(--shadow);
            display: flex;
            flex-direction: column;
            overflow: hidden;
            box-sizing: border-box;
        }
        .panel.dark {
            --bg-hover: rgba(255, 255, 255, 0.08);
            --bg-active: rgba(138, 180, 248, 0.22);
            --text: #e8eaed;
            --text-muted: #9aa0a6;
            --accent: #8ab4f8;
            --border: rgba(255, 255, 255, 0.14);
            --shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
        }
        .panel.collapsed { width: auto; border-radius: 999px; }
        .panel.collapsed .body-wrap, .panel.collapsed .toolbar, .panel.collapsed .status-banner, .panel.collapsed .header-actions { display: none !important; }
        .header { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 10px 12px; background: var(--bg-subtle); border-bottom: 1px solid var(--border); cursor: grab; user-select: none; }
        .panel.collapsed .header { border-bottom: none; padding: 8px 12px; }
        .title-wrap { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--text); white-space: nowrap; }
        .header-actions { display: flex; align-items: center; gap: 2px; }
        .badge { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: var(--bg-active); color: var(--accent); font-size: 11px; font-weight: 700; }
        .panel.dark .badge { color: #d2e3fc; }
        .icon-btn { border: none; background: transparent; color: var(--text-muted); border-radius: 8px; padding: 4px 6px; font-size: 11.5px; cursor: pointer; white-space: nowrap; }
        .icon-btn:hover { background: var(--bg-hover); color: var(--text); }
        .toolbar { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 1px solid var(--border); background: transparent; flex-wrap: wrap; }
        .search-input { flex: 1 1 100%; width: 100%; box-sizing: border-box; padding: 6px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg-hover); color: var(--text); font-size: 12px; outline: none; }
        .search-input:focus { border-color: var(--accent); }
        .tool-row { display: flex; align-items: center; gap: 6px; width: 100%; flex-wrap: wrap; }
        .tool-chip { border: 1px solid var(--border); background: var(--bg-hover); color: var(--text-muted); border-radius: 8px; padding: 4px 8px; font-size: 11px; cursor: pointer; white-space: nowrap; }
        .tool-chip:hover { color: var(--text); border-color: var(--accent); }
        .tool-chip.picking { background: rgba(234, 67, 53, 0.18); color: #ea4335; border-color: #ea4335; font-weight: 600; }
        .opacity-wrap { display: flex; align-items: center; gap: 5px; margin-left: auto; font-size: 11px; color: var(--text-muted); }
        .opacity-slider { width: 64px; height: 4px; accent-color: var(--accent); cursor: pointer; }
        .opacity-val { min-width: 30px; text-align: right; font-variant-numeric: tabular-nums; }
        .status-banner { display: none; padding: 6px 12px; font-size: 11px; line-height: 1.4; background: var(--bg-active); color: var(--accent); border-bottom: 1px solid var(--border); word-break: break-all; }
        .panel.dark .status-banner { color: #d2e3fc; }
        .body-wrap { display: flex; flex-direction: column; overflow: hidden; flex: 1; }
        .toc-list { list-style: none; margin: 0; padding: 6px; overflow-y: auto; max-height: calc(100vh - 260px); scrollbar-width: thin; }
        .toc-item { display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px; margin-bottom: 3px; border-radius: 10px; cursor: pointer; border-left: 3px solid transparent; }
        .toc-item:hover { background: var(--bg-hover); }
        .toc-item.active { background: var(--bg-active); border-left-color: var(--accent); }
        .turn-num { flex-shrink: 0; font-size: 11px; font-weight: 700; color: var(--accent); margin-top: 1px; min-width: 22px; }
        .panel.dark .toc-item.active .turn-num, .panel.dark .toc-item.active .turn-text { color: #ffffff; }
        .turn-text { font-size: 12.5px; line-height: 1.45; color: var(--text); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
        .empty-msg { padding: 18px 12px; text-align: center; color: var(--text-muted); font-size: 12px; line-height: 1.5; }
        .footer { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 6px 12px; border-top: 1px solid var(--border); background: var(--bg-subtle); font-size: 11px; color: var(--text-muted); }
        .footer-actions { display: flex; align-items: center; gap: 2px; flex-shrink: 0; }
        .selector-tag { max-width: 145px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    `;

    function ensureUIMounted() {
        if (state.hostEl && document.body.contains(state.hostEl)) {
            syncThemeAndPosition();
            return;
        }
        const host = h('div', { id: 'gai-toc-host' });
        const shadow = host.attachShadow({ mode: 'open' });
        const badgeEl = h('span', { className: 'badge' }, '0');
        const titleTextEl = h('span', {}, t('title'));

        const langBtn = h('button', {
            className: 'icon-btn',
            title: t('langTitle'),
            onClick: (e) => {
                e.stopPropagation();
                cycleLanguage();
            },
        }, t('langLabel'));

        const headerEl = h(
            'div',
            { className: 'header', title: t('dragTitle') },
            h('div', { className: 'title-wrap' }, titleTextEl, badgeEl),
            h('div', { className: 'header-actions' }, langBtn)
        );

        const searchInput = h('input', {
            className: 'search-input',
            type: 'search',
            placeholder: t('searchPlaceholder'),
            onInput: (e) => { state.filterKeyword = (e.target.value || '').trim().toLowerCase(); renderTurnList(); },
        });
        const pickBtn = h('button', { className: 'tool-chip', title: t('pickTitle'), onClick: () => toggleVisualPicker() }, t('pickBtn'));
        const resetBtn = h('button', {
            className: 'tool-chip',
            title: t('resetTitle'),
            onClick: () => {
                devToolsApi.resetSelector();
                showStatusToast(t('resetDone'));
            },
        }, t('resetBtn'));

        const opacityLabelEl = h('span', {}, t('opacityLabel'));
        const opacityValEl = h('span', { className: 'opacity-val' }, `${Math.round(state.opacity * 100)}%`);
        const opacitySlider = h('input', {
            className: 'opacity-slider',
            type: 'range',
            min: '0.35',
            max: '1',
            step: '0.05',
            value: String(state.opacity),
            title: t('opacityTitle'),
            onInput: (e) => {
                state.opacity = Math.min(1, Math.max(0.35, Number(e.target.value) || 0.86));
                store.set(STORAGE_KEYS.OPACITY, state.opacity);
                opacityValEl.textContent = `${Math.round(state.opacity * 100)}%`;
                syncThemeAndPosition();
            },
        });
        const opacityWrap = h('label', { className: 'opacity-wrap', title: t('opacityTitle') }, opacityLabelEl, opacitySlider, opacityValEl);

        const statusBanner = h('div', { className: 'status-banner' });
        const listEl = h('ul', { className: 'toc-list' });
        const modeLabel = h('span', { className: 'selector-tag' }, t('modeAuto'));
        const prevTurnBtn = h('button', {
            className: 'icon-btn',
            title: t('prevTitle'),
            onClick: () => jumpRelativeTurn(-1),
        }, '↑');
        const nextTurnBtn = h('button', {
            className: 'icon-btn',
            title: t('nextTitle'),
            onClick: () => jumpRelativeTurn(1),
        }, '↓');
        const jumpBottomBtn = h('button', {
            className: 'icon-btn',
            title: t('latestTitle'),
            onClick: () => state.turns.length && jumpToTurn(state.turns[state.turns.length - 1]),
        }, t('latestBtn'));

        const panelEl = h(
            'div',
            { className: `panel${state.collapsed ? ' collapsed' : ''}` },
            headerEl,
            h('div', { className: 'toolbar' }, searchInput, h('div', { className: 'tool-row' }, pickBtn, resetBtn, opacityWrap)),
            statusBanner,
            h('div', { className: 'body-wrap' }, listEl, h('div', { className: 'footer' }, modeLabel, h('div', { className: 'footer-actions' }, prevTurnBtn, nextTurnBtn, jumpBottomBtn)))
        );

        shadow.append(h('style', {}, SHADOW_CSS), panelEl);
        document.body.appendChild(host);

        state.hostEl = host;
        state.shadow = shadow;
        state.refs = {
            panel: panelEl,
            header: headerEl,
            titleText: titleTextEl,
            badge: badgeEl,
            langBtn,
            searchInput,
            pickBtn,
            resetBtn,
            opacityWrap,
            opacityLabel: opacityLabelEl,
            opacitySlider,
            opacityVal: opacityValEl,
            statusBanner,
            list: listEl,
            modeLabel,
            prevTurnBtn,
            nextTurnBtn,
            jumpBottomBtn,
        };

        enableDragging(host, headerEl);

        // 滑鼠移至介面自動展開，離開介面則短暫緩衝後自動收合 (拖曳中不收合)
        host.addEventListener('mouseenter', () => {
            clearTimeout(state.hoverCollapseTimer);
            toggleCollapsed(false);
        });
        host.addEventListener('mouseleave', () => {
            clearTimeout(state.hoverCollapseTimer);
            state.hoverCollapseTimer = setTimeout(() => {
                if (!state.dragging) toggleCollapsed(true);
            }, 220);
        });

        syncThemeAndPosition();
    }

    function cycleLanguage() {
        const idx = LANG_ORDER.indexOf(state.lang);
        state.lang = LANG_ORDER[(idx + 1) % LANG_ORDER.length];
        store.set(STORAGE_KEYS.LANG, state.lang);
        applyI18n();
        renderTurnList();
    }

    function applyI18n() {
        if (!state.refs.panel) return;
        state.refs.titleText.textContent = t('title');
        state.refs.header.title = t('dragTitle');
        state.refs.langBtn.textContent = t('langLabel');
        state.refs.langBtn.title = t('langTitle');
        state.refs.searchInput.placeholder = t('searchPlaceholder');
        state.refs.pickBtn.textContent = state.pickingMode ? t('pickCancel') : t('pickBtn');
        state.refs.pickBtn.title = t('pickTitle');
        state.refs.resetBtn.textContent = t('resetBtn');
        state.refs.resetBtn.title = t('resetTitle');
        state.refs.opacityLabel.textContent = t('opacityLabel');
        state.refs.opacityWrap.title = t('opacityTitle');
        state.refs.opacitySlider.title = t('opacityTitle');
        state.refs.prevTurnBtn.title = t('prevTitle');
        state.refs.nextTurnBtn.title = t('nextTitle');
        state.refs.jumpBottomBtn.textContent = t('latestBtn');
        state.refs.jumpBottomBtn.title = t('latestTitle');
        if (state.pickingMode && state.refs.statusBanner) {
            state.refs.statusBanner.textContent = t('pickBanner');
        }
    }

    function toggleCollapsed(force) {
        const wasCollapsed = state.collapsed;
        state.collapsed = typeof force === 'boolean' ? force : !state.collapsed;
        store.set(STORAGE_KEYS.COLLAPSED, state.collapsed);
        if (state.refs.panel) state.refs.panel.classList.toggle('collapsed', state.collapsed);
        if (wasCollapsed && !state.collapsed) {
            updateActiveTurnOnScroll();
            requestAnimationFrame(() => {
                if (state.activeTurnIndex) scrollTocListToActive(state.activeTurnIndex, 'auto');
            });
        }
    }

    function syncThemeAndPosition() {
        if (!state.hostEl || !state.refs.panel) return;
        const bgInfo = getPageBackgroundInfo();
        const panel = state.refs.panel;
        panel.classList.toggle('dark', bgInfo.isDark);
        panel.style.setProperty('--panel-opacity', String(state.opacity));
        panel.style.setProperty('--bg', `rgba(${bgInfo.r}, ${bgInfo.g}, ${bgInfo.b}, var(--panel-opacity))`);
        const delta = bgInfo.isDark ? 9 : -6;
        const sr = Math.min(255, Math.max(0, bgInfo.r + delta));
        const sg = Math.min(255, Math.max(0, bgInfo.g + delta));
        const sb = Math.min(255, Math.max(0, bgInfo.b + delta));
        panel.style.setProperty('--bg-subtle', `rgba(${sr}, ${sg}, ${sb}, var(--panel-opacity))`);

        const savedPos = store.get(STORAGE_KEYS.POSITION, null);
        if (savedPos && typeof savedPos.top === 'number' && typeof savedPos.right === 'number') {
            state.hostEl.style.top = `${Math.min(Math.max(12, savedPos.top), Math.max(12, window.innerHeight - 80))}px`;
            state.hostEl.style.right = `${Math.min(Math.max(8, savedPos.right), Math.max(8, window.innerWidth - 160))}px`;
        }
    }

    function enableDragging(hostEl, handleEl) {
        let dragging = false, startX = 0, startY = 0, origTop = 88, origRight = 16;
        handleEl.addEventListener('pointerdown', (e) => {
            if (e.target instanceof HTMLElement && e.target.closest('button')) return;
            dragging = true;
            state.dragging = true;
            startX = e.clientX;
            startY = e.clientY;
            const rect = hostEl.getBoundingClientRect();
            origTop = rect.top;
            origRight = window.innerWidth - rect.right;
            handleEl.setPointerCapture(e.pointerId);
        });
        handleEl.addEventListener('pointermove', (e) => {
            if (!dragging) return;
            hostEl.style.top = `${Math.min(Math.max(8, origTop + (e.clientY - startY)), window.innerHeight - 60)}px`;
            hostEl.style.right = `${Math.min(Math.max(8, origRight - (e.clientX - startX)), window.innerWidth - 140)}px`;
        });
        const stopDrag = (e) => {
            if (!dragging) return;
            dragging = false;
            state.dragging = false;
            try { handleEl.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
            const rect = hostEl.getBoundingClientRect();
            store.set(STORAGE_KEYS.POSITION, { top: Math.round(rect.top), right: Math.round(window.innerWidth - rect.right) });
        };
        handleEl.addEventListener('pointerup', stopDrag);
        handleEl.addEventListener('pointercancel', stopDrag);
    }

    // =========================================================================
    // 11. 列表渲染與防抖掃描排程
    // =========================================================================
    function renderTurnList() {
        if (!state.refs.list) return;
        state.refs.badge.textContent = String(state.turns.length);
        state.refs.modeLabel.textContent = state.customSelector
            ? t('modeCustom', state.customSelector)
            : state.learnedSelectors.length > 0
                ? t('modeLearned', state.learnedSelectors[0])
                : t('modeAuto');

        const filtered = state.filterKeyword
            ? state.turns.filter((t) => t.text.toLowerCase().includes(state.filterKeyword))
            : state.turns;

        if (filtered.length === 0) {
            const msg = state.turns.length === 0 ? t('emptyNoTurns') : t('emptyNoMatch');
            state.refs.list.replaceChildren(h('li', { className: 'empty-msg' }, msg));
            return;
        }

        state.refs.list.replaceChildren(
            ...filtered.map((turn) =>
                h(
                    'li',
                    {
                        className: `toc-item${turn.index === state.activeTurnIndex ? ' active' : ''}`,
                        dataset: { index: String(turn.index) },
                        title: `#${turn.index} ${turn.text}\n[${t('sourceLabel')}: ${turn.source}]`,
                        onClick: () => jumpToTurn(turn),
                    },
                    h('span', { className: 'turn-num' }, `#${turn.index}`),
                    h('span', { className: 'turn-text' }, turn.text)
                )
            )
        );
    }

    function scanAndRender(force = false) {
        state.active = isGoogleAIMode();
        if (!state.active) {
            if (state.hostEl) state.hostEl.style.display = 'none';
            return;
        }
        ensureUIMounted();
        state.hostEl.style.display = 'block';
        syncThemeAndPosition();

        const turns = collectUserTurns();
        // 永遠同步所有提問泡泡的藍色高亮框線與右上角流水號 (#1, #2...)
        syncBubbleHighlights(turns);
        const sig = turns.map((t) => `${t.index}:${t.text}`).join('||') + `@@${state.customSelector}`;
        state.turns = turns;
        if (force || sig !== state.lastSignature) {
            state.lastSignature = sig;
            renderTurnList();
            updateActiveTurnOnScroll();
        }
    }

    function scheduleScan(delay = 420) {
        clearTimeout(state.scanTimer);
        const wait = Date.now() - state.lastScanTime > 1400 ? 120 : delay;
        state.scanTimer = setTimeout(() => {
            state.lastScanTime = Date.now();
            scanAndRender(false);
        }, wait);
    }

    // =========================================================================
    // 12. 全域事件監聽 (快捷鍵 Alt+Q、追問輸入攔截、SPA 路由、DOM 變動觀察)
    // =========================================================================
    function bindGlobalListeners() {
        document.addEventListener('keydown', (e) => {
            // Alt + Q 快速切換收合/展開面板
            if (e.altKey && e.key.toLowerCase() === 'q' && state.active) {
                e.preventDefault();
                toggleCollapsed();
                return;
            }
            // 使用者在追問框按下 Enter 送出時，立即將輸入內容登錄為種子提問
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                const t = e.target;
                if (t instanceof HTMLTextAreaElement || (t instanceof HTMLElement && t.isContentEditable)) {
                    const val = normalizeText(t.value !== undefined ? t.value : t.textContent);
                    if (val) {
                        state.seedQueries.add(val);
                        setTimeout(() => scanAndRender(true), 650);
                        setTimeout(() => scanAndRender(true), 1800);
                    }
                }
            }
        }, true);

        // 點擊送出按鈕時同步攔截追問文字
        document.addEventListener('click', (e) => {
            const btn = e.target instanceof Element ? e.target.closest('button, [role="button"]') : null;
            if (!btn || btn.closest('#gai-toc-host')) return;
            const activeInput = document.querySelector('textarea:not([readonly]), div[contenteditable="true"]');
            if (activeInput) {
                const val = normalizeText(activeInput instanceof HTMLTextAreaElement ? activeInput.value : activeInput.textContent);
                if (val) {
                    state.seedQueries.add(val);
                    setTimeout(() => scanAndRender(true), 750);
                    setTimeout(() => scanAndRender(true), 2000);
                }
            }
        }, true);

        // 攔截 History API，處理從傳統搜尋無刷新切換至 AI 模式分頁
        ['pushState', 'replaceState'].forEach((method) => {
            const orig = history[method];
            history[method] = function (...args) {
                const res = orig.apply(this, args);
                syncUrlSeedQuery();
                scheduleScan(250);
                setTimeout(() => scanAndRender(true), 1000);
                return res;
            };
        });
        window.addEventListener('popstate', () => { syncUrlSeedQuery(); scheduleScan(250); });

        // 監聽頁面與內部容器滾動，透過 rAF 節流更新目前高亮輪次
        let scrollTicking = false;
        document.addEventListener('scroll', () => {
            if (scrollTicking || !state.active) return;
            scrollTicking = true;
            requestAnimationFrame(() => { updateActiveTurnOnScroll(); scrollTicking = false; });
        }, { capture: true, passive: true });

        window.addEventListener('resize', () => syncThemeAndPosition(), { passive: true });

        // 監聽網頁 DOM 變化 (略過本右側面板自身變動，避免無限迴圈)
        new MutationObserver((mutations) => {
            for (const m of mutations) {
                if (state.hostEl && (m.target === state.hostEl || state.hostEl.contains(m.target))) continue;
                scheduleScan(480);
                break;
            }
        }).observe(document.body, { childList: true, subtree: true });
    }

    // =========================================================================
    // 13. Chrome DevTools Console 專屬連動 API (window.__GAI_TOC__)
    // =========================================================================
    const devToolsApi = {
        /** 輸出目前抓到的所有提問、命中來源與建議選擇器至 Console 表格 */
        inspect() {
            const turns = collectUserTurns();
            console.group('%c[GAI-TOC] Google AI 模式 DOM 結構診斷報告', 'color:#1a73e8;font-weight:bold;font-size:13px;');
            console.log('AI 模式啟用狀態:', isGoogleAIMode(), '| 自訂選擇器:', state.customSelector || '(無)', '| 自動學習:', state.learnedSelectors);
            console.table(turns.map((t) => ({
                輪次: `#${t.index}`,
                提問內容: t.text.slice(0, 60),
                命中來源: t.source,
                jsname: t.el.getAttribute('jsname') || '',
                建議選擇器: buildElementSelectorCandidates(t.el)[0] || '',
            })));
            console.log('DOM 節點陣列 (點擊 el 可跳至 Elements 面板)：', turns);
            console.groupEnd();
            return turns;
        },
        /** 搭配 DevTools Elements 面板：選中提問節點後在 Console 執行 __GAI_TOC__.calibrateFromElement($0) */
        calibrateFromElement(el) {
            if (!(el instanceof HTMLElement)) return console.error('請傳入有效節點，例如 __GAI_TOC__.calibrateFromElement($0)');
            const root = getConversationRoot();
            const best = buildElementSelectorCandidates(el).find((s) => validatePromptSelector(s, el, root)) || buildElementSelectorCandidates(el)[0];
            if (!best) return console.warn('無法推導穩定選擇器，請改選包含提問文字的外層氣泡 div');
            this.setSelector(best);
            return best;
        },
        /** 直接指定自訂 CSS 選擇器並寫入持久化儲存 */
        setSelector(selector) {
            state.customSelector = String(selector || '').trim();
            store.set(STORAGE_KEYS.CUSTOM_SELECTOR, state.customSelector);
            scanAndRender(true);
            console.info(`[GAI-TOC] 已套用選擇器 "${state.customSelector}"，共命中 ${state.turns.length} 筆提問。`);
        },
        /** 清除自訂與自動學習的選擇器快取，恢復預設偵測 */
        resetSelector() {
            state.customSelector = '';
            state.learnedSelectors = [];
            store.remove(STORAGE_KEYS.CUSTOM_SELECTOR);
            store.remove(STORAGE_KEYS.LEARNED_SELECTORS);
            scanAndRender(true);
        },
        /** 從 Console 啟動網頁視覺化點擊校準模式 */
        pick() { ensureUIMounted(); toggleVisualPicker(true); },
        /** 強制立即重新掃描頁面並回傳提問陣列 */
        refresh() { scanAndRender(true); return state.turns; },
    };

    // 透過 unsafeWindow 暴露至頁面全域，讓 Chrome / Firefox F12 Console 可直接呼叫 __GAI_TOC__
    // (相容 Firefox XrayWrapper 安全機制：若存在 exportFunction / cloneInto 則逐一匯出方法)
    try {
        const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
        if (typeof exportFunction === 'function' && typeof cloneInto === 'function') {
            const exportedApi = cloneInto({}, pageWin);
            for (const [fnName, fn] of Object.entries(devToolsApi)) {
                exportedApi[fnName] = exportFunction(fn.bind(devToolsApi), pageWin);
            }
            pageWin.__GAI_TOC__ = exportedApi;
        } else {
            pageWin.__GAI_TOC__ = devToolsApi;
        }
    } catch {
        window.__GAI_TOC__ = devToolsApi;
    }

    // =========================================================================
    // 14. 腳本啟動入口
    // =========================================================================
    syncUrlSeedQuery();
    bindGlobalListeners();
    scanAndRender(true);
    setTimeout(() => scanAndRender(true), 1200);
})();
