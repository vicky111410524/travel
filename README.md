# ✈️ TripSplit — 多人旅遊分帳房間平台

> **現代軟體工程期末專案（Solo Full-Stack + AI-Assisted Engineering）**
>
> 專為多人出遊設計的即時雲端分帳 Web 應用程式。支援**免註冊快速建立／加入專屬房間（6 碼邀請 ID）**、**旅伴動態增減與隨時改名**，以及內建**智慧最少轉帳路徑演算法**。全端採用邊緣無伺服器（Edge Serverless）架構設計，完美適配相容 Cloudflare Workers 的託管平台（如 `rucloud`）。

---

## 📖 1. 專案背景與解決痛點

多人出遊結算帳務時，傳統記帳工具或人工計算常面臨以下痛點：

1. **繁瑣的帳號註冊門檻：** 旅伴只是想快速分攤幾頓飯錢，卻被迫下載 App 或註冊帳號才能查看帳單。
2. **成員變動與改名困難：** 臨時有新旅伴加入，或一開始只輸入綽號、事後想修改名字時，傳統系統常導致歷史帳目對應錯亂。
3. **網狀欠款難以結算：** $N$ 個人互相墊付多筆款項後，兩兩互轉會產生大量零碎轉帳，極易算錯或漏轉。

**TripSplit 的解法：**
* **房間 ID 輕量協作：** 只需輸入顯示名稱即可建立房間並產生 **6 碼專屬房間代碼**（如 `A8K9P2`），好友輸入代碼即可加入同一趟行程。
* **基於不可變 ID 的動態成員管理：** 底層資料結構以唯一識別碼（UUID）綁定成員與帳目，前端隨時修改任何旅伴姓名，所有歷史消費紀錄與結算建議皆會即時同步更新。
* **智慧債務簡化演算法：** 自動計算每位成員的淨收支，並透過貪婪配對演算法將複雜的多角債務化簡為**最少轉帳次數路徑**。

---

## ✨ 2. 核心功能亮點

* **🔑 現代化登入大廳與房間系統：**
  * 支援「建立新行程房間（自動生成 6 碼邀請碼）」與「輸入邀請碼加入現有房間」雙模式切換。
  * 頂部横幅提供**一鍵複製房間邀請 ID** 功能，方便透過 LINE 或通訊軟體分享給旅伴。
* **👥 動態旅伴與分擔人管理：**
  * 進入房間後可隨時新增旅伴，或點擊任何成員名字（`✎`）進行即時行內編輯（Inline Edit）。
  * 支援每筆消費自訂「誰先墊付」以及多選「分攤對象（膠囊式快速切換與一鍵全選）」。
* **💰 智慧最少轉帳路徑結算（Minimum Transfers）：**
  * 採用整數金額運算與餘數精準分配機制，徹底杜絕 JavaScript 浮點數誤差，確保總帳 $100\%$ 守恆。
  * 即時視覺化呈現「誰 $\rightarrow$ 轉帳給誰 $\rightarrow$ 金額」，大幅減少實際轉帳筆數。
* **⚡ 本機快取與雲端雙向增量同步：**
  * 結合前端 IndexedDB（Dexie.js）與後端 Cloudflare D1 資料庫，寫入操作 0ms 即時反應，並支援多人同時開啟同一房間 ID 進行背景自動同步與軟刪除（Tombstone）合併。

---

## 🏗️ 3. 系統架構與技術選型

### 系統架構圖

```mermaid
graph TD
    subgraph Client ["瀏覽器前端 (React 18 + TypeScript + Vite)"]
        UI["現代化響應式 UI (登入大廳 / 房間儀表板)"]
        Core["核心領域邏輯 (src/core/settlement.ts)"]
        IDB[("IndexedDB 本地快取層 (Dexie.js)")]

        UI <--> Core
        UI <--> IDB
    end

    subgraph Network ["增量同步層 (Delta Sync API)"]
        Sync["POST /api/rooms/:roomId/sync"]
    end

    subgraph Edge ["雲端邊緣運算平台 (rucloud / Cloudflare Workers)"]
        Worker["Hono RESTful API + 靜態資源託管"]
        D1[("Cloudflare D1 (SQLite 關聯式資料庫)")]

        Worker <--> D1
    end

    IDB <==>|JSON 狀態與異動陣列| Sync
    Sync <==>|Edge Runtime| Worker
```

### 技術棧與工程決策

| 層級 | 選用技術 | 工程決策理由 |
| :--- | :--- | :--- |
| **前端框架** | React 18 + TypeScript + Vite | 強型別介面（Interface）能有效約束資料結構，在單人全端開發時充當第一道防線，降低前後端資料格式不一致的風險。 |
| **本地狀態與快取** | Dexie.js + `dexie-react-hooks` | 封裝瀏覽器 IndexedDB，提供響應式資料查詢（`useLiveQuery`），讓畫面隨資料異動自動重新渲染。 |
| **邊緣後端框架** | Cloudflare Workers + Hono | 專為 Edge Runtime 設計的超輕量 Web 框架，啟動零冷啟動延遲，且完全相容 `wrangler` 規範與 `rucloud` 部署環境。 |
| **雲端資料庫** | Cloudflare D1 (SQLite) | Workers 原生綁定（Binding）的分散式 SQLite 資料庫，透過參數化查詢（Prepared Statements）與批次交易（`DB.batch`）確保資料一致性。 |
| **測試框架** | Vitest | 極速的 TypeScript 單元測試框架，專門驗證純函數分帳演算法與邊界條件。 |

---

## 🤖 4. 現代軟體工程實踐（AI 輔助開發與品質保證）

本專案採用「單人全端 + AI 協作」的現代軟體工程工作流，透過以下機制確保程式碼品質與可維護性：

1. **關注點分離（Separation of Concerns）：**
   * 將核心分帳演算法抽離至純 TypeScript 模組（`src/core/settlement.ts`），**完全不依賴 React、DOM 或任何資料庫 API**，使其具備高度可測試性與可重用性。
2. **AI 架構約束與邊界防護：**
   * 明確限定後端 `/src/worker` 僅能使用 Web Standard API（如 `crypto.randomUUID()`），嚴禁引入 Node.js 專屬模組（如 `fs`、`path`），確保程式碼可無縫部署至 Edge Runtime。
3. **資料庫版本控制（Schema Migrations）：**
   * 透過 `migrations/0001_init.sql` 管理 D1 資料庫結構，支援一鍵套用至本機模擬環境或雲端正式資料庫。
4. **自動化單元測試：**
   * 針對多人墊付、除不盡的餘數分配、軟刪除過濾等核心邏輯撰寫自動化測試（`tests/settlement.test.ts`），確保每次重構或擴充功能後核心算帳邏輯依然精準無誤。

---

## 📂 5. 專案目錄結構

```text
trip-splitter-pro/
├── migrations/                  # Cloudflare D1 (SQLite) 資料庫結構遷移檔
│   └── 0001_init.sql            # rooms 與 expenses 資料表定義與索引
├── src/
│   ├── client/                  # 【前端表現層與本地資料層】
│   │   ├── App.tsx              # 登入大廳、房間儀表板、成員改名與記帳介面
│   │   ├── db.ts                # Dexie.js 本地資料庫定義與雲端雙向同步引擎
│   │   ├── main.tsx             # React 應用程式進入點
│   │   └── styles.css           # 現代化漸層卡片與響應式樣式表
│   ├── core/                    # 【純領域邏輯層】無框架依賴
│   │   └── settlement.ts        # 智慧最少轉帳路徑與餘數精準分配演算法
│   └── worker/                  # 【邊緣後端 API 層】
│       └── index.ts             # Hono 路由、D1 批次同步邏輯與靜態資源回退
├── tests/                       # 【自動化測試層】
│   └── settlement.test.ts       # Vitest 核心分帳演算法單元測試
├── index.html                   # Vite 前端入口 HTML
├── package.json                 # 專案相依套件與 NPM 腳本定義
├── tsconfig.json                # TypeScript 嚴格模式編譯設定
├── vite.config.ts               # Vite 建置設定檔
├── wrangler.toml                # Cloudflare Workers / rucloud 部署與 D1 綁定設定
└── README.md                    # 專案說明文件
```

---

## 🚀 6. 本機啟動與開發指南

### 環境需求
* **Node.js** `>= 20.0.0`
* **npm** `>= 10.0.0`

### 安裝與啟動步驟

```bash
# 1. 複製專案儲存庫
git clone https://github.com/vicky111410524/travel.git
cd travel

# 2. 安裝相依套件
npm install

# 3. 執行核心分帳演算法單元測試
npm test

# 4. 初始化本機 D1 SQLite 資料庫（提示確認時請輸入 Y）
npm run db:migrate:local

# 5. 建置前端並啟動本機 Cloudflare Workers 全端伺服器
npm run build
npm run dev:worker
```

啟動成功後，請開啟瀏覽器前往 **`http://localhost:8787`** 即可開始使用。

---

## 🎭 7. 多人協作與機能測試流程

1. **建立房間：** 在首頁輸入你的顯示名稱（例如 `Vicky`）與行程名稱，點擊「建立房間並取得邀請 ID」，進入房間後點擊頂部的 **「複製邀請」** 取得 6 碼房間 ID。
2. **模擬多人加入：** 開啟另一個瀏覽器無痕視窗（或手機瀏覽器）連上同一網址，切換至 **「🔑 輸入 ID 加入」**，輸入另一位旅伴名字（例如 `小明`）與剛剛複製的 6 碼房間 ID。
3. **動態改名測試：** 在「旅伴與分擔人名單」區塊點擊任意成員名字（`✎`）進行修改，觀察下方消費明細與右側「智慧結算建議」中的名字是否即時同步更新。
4. **記帳與結算驗證：** 新增多筆不同人墊付與不同分攤對象的消費，確認右側自動產出最少轉帳次數的結算建議。

---

## ☁️ 8. 部署至 `rucloud`（Cloudflare Workers 相容平台）

本專案採用標準 `wrangler.toml` 單一專案架構，打包後會將前端靜態資源（`dist/`）與後端 Hono API 整合為單一 Worker 服務：

1. 在 `rucloud` 平台建立一個新的 Worker 專案並連結此 GitHub Repository（`https://github.com/vicky111410524/travel`）。
2. 在平台後台建立一個 **D1 資料庫**，並將其 Binding 名稱設為 `DB`（對應 `wrangler.toml` 中的 `binding = "DB"`），同時套用 `migrations/0001_init.sql` 資料表結構。
3. 執行建置指令 `npm run build` 並透過 `npx wrangler deploy`（或平台自動觸發 CI/CD 部署）即可取得公開 HTTPS 網址供多人連線使用。

---

## 📄 授權條款

本專案採用 [MIT License](LICENSE) 授權。
```

### 更新至 GitHub 的指令
把右側的內容複製覆蓋掉你資料夾裡的 `README.md` 後，在 PowerShell 執行這三行指令就能把新版說明書推上 GitHub：

```powershell
git add README.md
git commit -m "docs: 撰寫完整專案說明文件與系統架構圖"
git push
